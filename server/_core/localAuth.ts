import { COOKIE_NAME, SESSION_TTL_MS } from "@shared/const";
import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "crypto";
import { promisify } from "util";
import type { Express, Request, Response } from "express";
import { z } from "zod";
import * as db from "../db";
import { getSessionCookieOptions } from "./cookies";
import { ENV } from "./env";
import { isMailerConfigured, sendPasswordResetEmail } from "./mailer";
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

const SCRYPT_N = 1 << 15; // 32768 (params are stored per-hash, old hashes still verify)
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: string,
  keyLength: number,
  options: { N: number; r: number; p: number; maxmem: number }
) => Promise<Buffer>;

// Async on purpose: the synchronous variant blocks the event loop for the
// whole KDF on every login/register, which is a cheap CPU-DoS amplifier.
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH).toString("hex");
  const hash = (
    await scryptAsync(password, salt, KEY_LENGTH, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      maxmem: 128 * 1024 * 1024,
    })
  ).toString("hex");
  return `scrypt:${SCRYPT_N}:${SCRYPT_R}:${SCRYPT_P}:${salt}:${hash}`;
}

export async function verifyPassword(
  password: string,
  stored: string | null | undefined
): Promise<boolean> {
  if (typeof stored !== "string") return false;
  const parts = stored.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, nRaw, rRaw, pRaw, salt, expectedHex] = parts;
  const n = Number(nRaw);
  const r = Number(rRaw);
  const p = Number(pRaw);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p))
    return false;
  // Bound stored parameters: a crafted/corrupt hash row must not be able to
  // make verification allocate unbounded memory or burn unbounded CPU.
  if (n < 1 << 14 || n > 1 << 17 || (n & (n - 1)) !== 0) return false;
  if (r !== 8 || p !== 1) return false;
  if (!/^[0-9a-f]{32}$/.test(salt)) return false;
  const expected = Buffer.from(expectedHex, "hex");
  if (expected.length !== KEY_LENGTH) return false;
  try {
    const actual = await scryptAsync(password, salt, expected.length, {
      N: n,
      r,
      p,
      maxmem: 256 * 1024 * 1024,
    });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

// Verified against when the email is unknown (or has no local password), so
// login timing does not reveal whether an account exists. The plaintext was
// random and discarded; this hash can never match a real password attempt
// in practice, and its result is ignored by the caller.
const DUMMY_PASSWORD_HASH =
  "scrypt:32768:8:1:198754a68b112e51a800ac4b809515f9:df56d88497b23e09ec2dd7b2577a6a27b6e1267d173ec7a137ff8c876b8f005822d0d8e9c3191d9705d609ba4feb4439e96fa203e97ffd1900f97f72b3ba98a4";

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

export const forgotPasswordSchema = z.object({ email: emailShape });

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordShape,
});

const RESET_TOKEN_TTL_MS = 60 * 60_000; // 1 hour
const hashResetToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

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

function clientKey(req: Request): string {
  // One shared IP budget across register+login (separate scopes would double
  // it), and X-Forwarded-For is only believed behind a trusted proxy —
  // otherwise an attacker rotates the header to reset the limit at will.
  const forwarded = ENV.trustProxy ? req.headers["x-forwarded-for"] : undefined;
  const first =
    typeof forwarded === "string" ? forwarded.split(",")[0].trim() : undefined;
  const ip = first || req.ip || req.socket?.remoteAddress || "unknown";
  return `auth-ip:${ip}`;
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
    const ipKey = clientKey(req);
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
          passwordHash: await hashPassword(parsed.data.password),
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
      const token = await sdk.createSessionToken(openId, {
        name: name ?? "",
        sessionVersion: 0,
      });
      res.cookie(COOKIE_NAME, token, {
        ...getSessionCookieOptions(req),
        maxAge: SESSION_TTL_MS,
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
    const ipKey = clientKey(req);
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

    const passwordOk = await verifyPassword(
      parsed.data.password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH
    );
    if (!user?.passwordHash || !passwordOk) {
      // Same message for unknown address and wrong password: never reveal
      // which one failed. The failure counts against the address only.
      record(emailKey, now);
      res.status(401).json({ error: "ایمیل یا گذرواژه درست نیست." });
      return;
    }

    try {
      const token = await sdk.createSessionToken(user.openId, {
        name: user.name ?? "",
        sessionVersion: user.sessionVersion ?? 0,
      });
      res.cookie(COOKIE_NAME, token, {
        ...getSessionCookieOptions(req),
        maxAge: SESSION_TTL_MS,
      });
      res.status(200).json({ ok: true, email, name: user.name });
    } catch (error) {
      console.error(
        `[Auth] Session issuance failed (${classifyAuthError(error)})`
      );
      res.status(500).json({ error: "ورود انجام نشد. دوباره تلاش کن." });
    }
  });

  // Password recovery. The response is always the same generic message,
  // whether or not the account exists or mail is configured, so this
  // endpoint cannot be used to enumerate registered emails.
  app.post("/api/auth/forgot-password", async (req: Request, res: Response) => {
    const now = Date.now();
    prune(now);
    const ipKey = clientKey(req);
    if (exceeded(ipKey, now, MAX_ATTEMPTS_PER_IP)) {
      tooManyAttempts(res);
      return;
    }
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: firstIssue(parsed.error) });
      return;
    }
    record(ipKey, now);
    const email = normalizeEmail(parsed.data.email);
    const emailKey = `reset:${email}`;
    const generic = {
      ok: true,
      message: "اگر حسابی با این ایمیل باشد، پیوند بازیابی برایش فرستاده شد.",
    };
    if (exceeded(emailKey, now, 3)) {
      res.status(200).json(generic);
      return;
    }
    record(emailKey, now);
    try {
      const user = await db.getUserByEmailForLocalLogin(email);
      if (user?.passwordHash && isMailerConfigured()) {
        const token = randomBytes(32).toString("base64url");
        await db.createPasswordResetToken(
          user.id,
          hashResetToken(token),
          new Date(now + RESET_TOKEN_TTL_MS)
        );
        const origin = (process.env.APP_ORIGIN ?? "").replace(/\/$/, "");
        await sendPasswordResetEmail(
          email,
          `${origin}/reset-password?token=${encodeURIComponent(token)}`
        );
      }
    } catch (error) {
      // Still generic: mail/DB failure must not reveal account existence.
      console.error(
        `[Auth] Password reset request failed (${classifyAuthError(error)})`
      );
    }
    res.status(200).json(generic);
  });

  app.post("/api/auth/reset-password", async (req: Request, res: Response) => {
    const now = Date.now();
    prune(now);
    const ipKey = clientKey(req);
    if (exceeded(ipKey, now, MAX_ATTEMPTS_PER_IP)) {
      tooManyAttempts(res);
      return;
    }
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: firstIssue(parsed.error) });
      return;
    }
    record(ipKey, now);
    const invalid = () =>
      res.status(400).json({
        error: "پیوند بازیابی معتبر نیست یا منقضی شده است؛ دوباره درخواست بده.",
      });
    try {
      const recordRow = await db.getPasswordResetToken(
        hashResetToken(parsed.data.token)
      );
      if (
        !recordRow ||
        recordRow.usedAt ||
        recordRow.expiresAt.getTime() < now
      ) {
        invalid();
        return;
      }
      const done = await db.completePasswordReset(
        recordRow.id,
        recordRow.userId,
        await hashPassword(parsed.data.password)
      );
      if (!done) {
        invalid();
        return;
      }
      res.status(200).json({ ok: true });
    } catch (error) {
      console.error(
        `[Auth] Password reset failed (${classifyAuthError(error)})`
      );
      res.status(500).json({ error: "بازیابی انجام نشد. دوباره تلاش کن." });
    }
  });
}
