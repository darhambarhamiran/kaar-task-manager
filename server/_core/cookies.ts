import type { CookieOptions, Request } from "express";
import { ENV } from "./env";

// A direct loopback request: the browser talks to the app over plain HTTP on
// the developer's own machine (standalone sign-in without the platform proxy).
function isLoopback(req: Request): boolean {
  const forwarded = ENV.trustProxy
    ? req.headers["x-forwarded-host"]
    : undefined;
  const host = String(forwarded ?? req.headers.host ?? "")
    .split(",")[0]
    .trim();
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
}

export function getSessionCookieOptions(req: Request): CookieOptions {
  if (isLoopback(req)) {
    // Browsers refuse Secure/SameSite=None cookies on plain HTTP, so a local
    // run would silently lose its session after every request. Loopback only.
    return { httpOnly: true, path: "/", sameSite: "lax" };
  }
  // Preview is public HTTPS in a cross-site frame even when the upstream request is HTTP.
  return { httpOnly: true, path: "/", sameSite: "none", secure: true };
}
