import type { NextFunction, Request, Response } from "express";
import { ENV } from "./env";

/**
 * CSRF defense for state-changing requests.
 *
 * Browsers always send Origin on cross-site POSTs and never allow a page to
 * forge another origin's value, so a same-origin check is enough to block
 * forged form/fetch requests carrying the session cookie. Non-browser
 * clients (curl, tests, E2E) send no Origin and still pass — they cannot be
 * tricked into sending one, so there is nothing to defend against.
 *
 * The canonical host is X-Forwarded-Host when the proxy sets it (platform
 * preview), falling back to Host (direct hosting, loopback dev). This mirrors
 * how the OAuth flow builds its redirect URI.
 */

const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function canonicalRequestHost(req: Request): string {
  // X-Forwarded-Host is client-spoofable unless a trusted proxy overwrites
  // it; trusting it unconditionally would let a cross-site POST claim the
  // attacker's origin as the canonical host and pass the CSRF check.
  const forwarded = ENV.trustProxy
    ? firstHeader(req.headers["x-forwarded-host"])
    : undefined;
  return forwarded ?? firstHeader(req.headers.host) ?? "";
}

export function originGuard(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!STATE_CHANGING.has(req.method)) {
    next();
    return;
  }
  const origin = firstHeader(req.headers.origin);
  if (!origin) {
    // No Origin header: not a browser-driven request (curl, server-to-server).
    next();
    return;
  }
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    res.status(403).json({ error: "درخواست با مبدأ نامعتبر رد شد." });
    return;
  }
  if (originHost && originHost === canonicalRequestHost(req)) {
    next();
    return;
  }
  res
    .status(403)
    .json({ error: "درخواست از دامنهٔ دیگری فرستاده شده و رد شد." });
}
