import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { originGuard } from "./originGuard";
import { registerOAuthRoutes } from "./oauth";
import { registerLocalAuthRoutes } from "./localAuth";
import { publicPlatformScript } from "./publicConfig";
import { appRouter } from "../routers";
import { closeDb } from "../db";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import { assertStartupEnv } from "./env";

// Failsafe: if closing in-flight requests or pool connections hangs,
// the process still leaves so the platform restarts it promptly.
const SHUTDOWN_GRACE_MS = 10_000;

async function startServer() {
  assertStartupEnv();
  const app = express();
  const server = createServer(app);
  // The app exchanges only small JSON payloads (a task is at most ~10 KB);
  // a tight limit bounds request cost instead of accepting 50 MB bodies.
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ limit: "1mb", extended: true }));
  // CSRF defense: state-changing requests must be same-origin (Origin header
  // against X-Forwarded-Host/Host). Non-browser clients send no Origin and pass.
  app.use(originGuard);
  // Minimal safe headers. The Preview runs inside a cross-site iframe, so
  // framing headers (X-Frame-Options / frame-ancestors) must stay permissive.
  app.use((_req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "strict-origin-when-cross-origin");
    res.set(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), payment=()"
    );
    if (process.env.NODE_ENV === "production") {
      // HSTS + CSP only in production: Vite dev/HMR needs inline/eval and ws.
      // frame-ancestors is intentionally omitted so the platform Preview can
      // still embed the app in its cross-site iframe.
      res.set(
        "Strict-Transport-Security",
        "max-age=31536000; includeSubDomains"
      );
      res.set(
        "Content-Security-Policy",
        [
          "default-src 'self'",
          "script-src 'self'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data:",
          "font-src 'self' data:",
          "connect-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join("; ")
      );
    }
    next();
  });
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/api/platform/config.js", (_req, res) => {
    res
      .set("Cache-Control", "no-store")
      .type("application/javascript")
      .send(publicPlatformScript());
  });
  registerOAuthRoutes(app);
  // Standalone email sign-in — additive; the platform OAuth flow is untouched.
  registerLocalAuthRoutes(app);
  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
      onError: ({ error, path }) => {
        // Expected failures carry their own code. Raw messages can embed SQL
        // params or upstream bodies, so only the stack of unexpected errors
        // (no message, no input) is written to the log.
        const detail =
          error.code === "INTERNAL_SERVER_ERROR" ? error.stack : undefined;
        console.error(
          `[tRPC] ${path ?? "unknown"} ${error.code}${detail ? `\n${detail}` : ""}`
        );
      },
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = Number(process.env.PORT || "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid PORT");
  server.on("error", error => {
    console.error("Server failed:", error.message);
    process.exit(1);
  });
  server.listen(port, "0.0.0.0", () =>
    console.log(`Server listening on port ${port}`)
  );

  // Graceful shutdown: stop accepting new requests, drain in-flight ones,
  // then close the database pool so a restart leaves no half-open sockets.
  const shutdown = (signal: string) => {
    console.log(`[Server] ${signal} received; shutting down…`);
    const forceExit = setTimeout(() => process.exit(1), SHUTDOWN_GRACE_MS);
    void (async () => {
      try {
        await new Promise<void>(resolve => server.close(() => resolve()));
        server.closeAllConnections();
        await closeDb();
        clearTimeout(forceExit);
        process.exit(0);
      } catch (error) {
        console.error("[Server] Shutdown failed:", error);
        process.exit(1);
      }
    })();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

startServer().catch(error => {
  console.error(error);
  process.exit(1);
});
