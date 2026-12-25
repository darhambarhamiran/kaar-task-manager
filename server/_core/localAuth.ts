import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "crypto";
import type { Express, Request, Response } from "express";
import { z } from "zod";
import * as db from "../db";
import { getSessionCookieOptions } from "./cookies";
import { classifyAuthError, sdk } from "./sdk";

/**
 * Standalone email + password sign-in.
 *
 * Exists so Kaar runs and accepts sign-ins completely outside the Manus
 * platform (personal machines, ordinary hosting). It is strictly additive:
 * every platform OAuth route, procedure and sync path keeps its original
 * behavior, and these routes only create and read rows with
 * loginMethod='local', which the OAuth flow never writes.
 *
 * Password storage: scrypt (node:crypto, no new dependency), stored as
 *   scrypt:N:r:p:salthex:hashhex
 * Hashes are never logged and never leave the server.
 */

const SCRYPT_N = 1 << 14; // 16384
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_LENGTH).toString("hex");
  const hash = scryptSync(password, salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  }).toString("hex");
  return `scrypt:${SCRYPT_N}:${SCRYPT_R}:${SCRYPT_P}:${salt}:${hash}`;
}

export function verifyPassword(
  password: string,
  stored: string | null | undefined
): boolean {
  if (typeof stored !== "string") return false;
  const parts = stored.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, nRaw, rRaw, pRaw, salt, expectedHex] = parts;
  const n = Number(nRaw);
  const r = Number(rRaw);
  const p = Number(pRaw);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p))
    return false;
  if (!/^[0-9a-f]{32}$/.test(salt)) return false;
  const expected = Buffer.from(expectedHex, "hex");
  if (expected.length === 0) return false;
  try {
    const actual = scryptSync(password, salt, expected.length, { N: n, r, p });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

// --- Input contract -------------------------------------------------------

const emailShape = z
  .string()
  .trim()
  .min(3, "ایمیل را وارد کنید.")
  .max(320)
  .refine(
    value => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value),
    "ایمیل معتبر نیست."
  );
const passwordShape = z
  .string()
  .min(8, "گذرواژه باید دست‌کم ۸ نویسه باشد.")
  .max(200, "گذرواژه بیش از حد بلند است.");
const nameShape = z.string().trim().max(100, "نام بیش از حد بلند است.");

export const registerSchema = z.object({
  email: emailShape,
  password: passwordShape,
  name: nameShape.optional(),
});

export const loginSchema = z.object({
  email: emailShape,
  password: passwordShape,
});

// The app stores one canonical form of every standalone address.
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// --- Attempt throttling (in-memory, per instance) ------------------------

const WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS_PER_IP = 30; // all auth endpoints combined
const MAX_FAILED_PER_EMAIL = 5; // failed logins for one address

const attempts = new Map<string, number[]>();
let lastPrune = 0;

function prune(now: number) {
  if (now - lastPrune < 5 * 60_000) return;
  lastPrune = now;
  for (const [key, times] of attempts) {
    const alive = times.filter(time => now - time < WINDOW_MS);
    if (alive.length === 0) attempts.delete(key);
    else attempts.set(key, alive);
  }
}

// Records one attempt under `key` (sliding window).
function record(key: string, now: number): void {
  const recent = (attempts.get(key) ?? []).filter(
    time => now - time < WINDOW_MS
  );
  recent.push(now);
  attempts.set(key, recent);
}

// True when the recorded attempts already hit `limit` (nothing is recorded).
function exceeded(key: string, now: number, limit: number): boolean {
  return (
    (attempts.get(key) ?? []).filter(time => now - time < WINDOW_MS).length >=
    limit
  );
}

export function resetLoginRateLimits(): void {
  // Test helper: clears the in-memory throttle state.
  attempts.clear();
  lastPrune = 0;
}

function clientKey(req: Request, scope: string): string {
  const forwarded = req.headers["x-forwarded-for"];
  const first =
    typeof forwarded === "string" ? forwarded.split(",")[0].trim() : undefined;
  const ip = first || req.ip || "unknown";
  return `${scope}:${ip}`;
}

function tooManyAttempts(res: Response): void {
  res
    .status(429)
    .json({ error: "تلاش‌ها زیاد بوده؛ کمی بعد دوباره امتحان کن." });
}

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "ورودی معتبر نیست.";
}

// --- Routes ---------------------------------------------------------------

export function registerLocalAuthRoutes(app: Express): void {
  app.post("/api/auth/register", async (req: Request, res: Response) => {
    const now = Date.now();
    prune(now);
    const ipKey = clientKey(req, "register");
    if (exceeded(ipKey, now, MAX_ATTEMPTS_PER_IP)) {
      tooManyAttempts(res);
      return;
    }

    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: firstIssue(parsed.error) });
      return;
    }
    record(ipKey, now);

    const email = normalizeEmail(parsed.data.email);
    const name = parsed.data.name?.length ? parsed.data.name : null;
    const openId = `local_${randomUUID().replace(/-/g, "")}`;

    let created: boolean;
    try {
      created = (
        await db.createLocalUser({
          openId,
          name,
          email,
          passwordHash: hashPassword(parsed.data.password),
          loginMethod: "local",
          teamRole: null,
          lastSignedIn: new Date(),
        })
      ).created;
    } catch (error) {
      console.error(`[Auth] Register failed (${classifyAuthError(error)})`);
      res.status(500).json({ error: "ساخت حساب انجام نشد. دوباره تلاش کن." });
      return;
    }
    if (!created) {
      res.status(409).json({
        error: "این ایمیل قبلاً حساب شده است؛ وارد شو یا ایمیل دیگری بگذار.",
      });
      return;
    }

    try {
      // Same session cookie and one-year TTL the OAuth flow issues.
      const token = await sdk.createSessionToken(openId, { name: name ?? "" });
      res.cookie(COOKIE_NAME, token, {
        ...getSessionCookieOptions(req),
        maxAge: ONE_YEAR_MS,
      });
      res.status(201).json({ ok: true, email, name });
    } catch (error) {
      console.error(
        `[Auth] Session issuance failed (${classifyAuthError(error)})`
      );
      res.status(500).json({ error: "ورود انجام نشد. دوباره تلاش کن." });
    }
  });

  app.post("/api/auth/login", async (req: Request, res: Response) => {
    const now = Date.now();
    prune(now);
    const ipKey = clientKey(req, "login");
    if (exceeded(ipKey, now, MAX_ATTEMPTS_PER_IP)) {
      tooManyAttempts(res);
      return;
    }

    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: firstIssue(parsed.error) });
      return;
    }
    record(ipKey, now);

    const email = normalizeEmail(parsed.data.email);
    const emailKey = `email:${email}`;
    // Failure throttle counts failed logins only; successful sign-ins never
    // consume the budget.
    if (exceeded(emailKey, now, MAX_FAILED_PER_EMAIL)) {
      tooManyAttempts(res);
      return;
    }

    let user: Awaited<ReturnType<typeof db.getUserByEmailForLocalLogin>>;
    try {
      user = await db.getUserByEmailForLocalLogin(email);
    } catch (error) {
      console.error(`[Auth] Login lookup failed (${classifyAuthError(error)})`);
      res.status(500).json({ error: "ورود انجام نشد. دوباره تلاش کن." });
      return;
    }

    if (
      !user?.passwordHash ||
      !verifyPassword(parsed.data.password, user.passwordHash)
    ) {
      // Same message for unknown address and wrong password: never reveal
      // which one failed. The failure counts against the address only.
      record(emailKey, now);
      res.status(401).json({ error: "ایمیل یا گذرواژه درست نیست." });
      return;
    }

    try {
      const token = await sdk.createSessionToken(user.openId, {
        name: user.name ?? "",
      });
      res.cookie(COOKIE_NAME, token, {
        ...getSessionCookieOptions(req),
        maxAge: ONE_YEAR_MS,
      });
      res.status(200).json({ ok: true, email, name: user.name });
    } catch (error) {
      console.error(
        `[Auth] Session issuance failed (${classifyAuthError(error)})`
      );
      res.status(500).json({ error: "ورود انجام نشد. دوباره تلاش کن." });
    }
  });
}
