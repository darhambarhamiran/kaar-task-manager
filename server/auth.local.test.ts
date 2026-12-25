import express from "express";
import { jwtVerify } from "jose";
import type { AddressInfo } from "net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COOKIE_NAME } from "../shared/const";
import { sdk } from "./_core/sdk";
import {
  hashPassword,
  loginSchema,
  normalizeEmail,
  registerLocalAuthRoutes,
  registerSchema,
  resetLoginRateLimits,
  verifyPassword,
} from "./_core/localAuth";
import * as db from "./db";

vi.mock("./db", () => ({
  createLocalUser: vi.fn(),
  getUserByEmailForLocalLogin: vi.fn(),
}));

const SECRET = "unit-test-signing-key-never-deployed";

type SetCookie = {
  name: string;
  value: string;
  options: Record<string, unknown>;
};

let origin: string;
let close: () => Promise<void>;

// Direct loopback requests: exactly what a standalone local run looks like.
// The optional x-forwarded-host header simulates the platform proxy case.
const app = (path: string, init: RequestInit = {}) =>
  fetch(origin + path, {
    redirect: "manual",
    ...init,
    headers: { "content-type": "application/json", ...init.headers },
  });

const setCookies = (response: Response): SetCookie[] =>
  response.headers.getSetCookie().map(raw => {
    const [pair, ...attrs] = raw.split("; ");
    const [name, value] = pair!.split("=");
    const options: Record<string, unknown> = {};
    for (const attr of attrs) {
      const [key, val] = attr.split("=");
      options[key!.toLowerCase()] = val === undefined ? true : val;
    }
    return { name, value, options };
  });

const localUser = async (overrides: Partial<Record<string, unknown>> = {}) => ({
  id: 1,
  openId: "local_abc123",
  name: "رویا",
  email: "rooya@example.com",
  passwordHash: await hashPassword("correct-horse-9"),
  sessionVersion: 0,
  loginMethod: "local",
  teamRole: null,
  role: "user",
  createdAt: new Date(),
  updatedAt: new Date(),
  lastSignedIn: new Date(),
  ...overrides,
});

beforeEach(() => {
  vi.stubEnv("MANUS_JWT_SECRET", SECRET);
  vi.stubEnv("MANUS_PROJECT_ID", "");
  resetLoginRateLimits();
  const server = express();
  server.use(express.json());
  registerLocalAuthRoutes(server);
  const listener = server.listen(0);
  origin = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
  close = () => new Promise(resolve => listener.close(() => resolve()));
});

afterEach(async () => {
  await close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.mocked(db.createLocalUser).mockClear();
  vi.mocked(db.getUserByEmailForLocalLogin).mockClear();
});

describe("password hashing", () => {
  it("round-trips a password and rejects wrong or malformed values", async () => {
    const stored = await hashPassword("گذرواژهٔ-امن-۱۲۳");
    expect(stored.startsWith("scrypt:32768:")).toBe(true);
    expect(stored).not.toContain("گذرواژهٔ-امن-۱۲۳");
    expect(await verifyPassword("گذرواژهٔ-امن-۱۲۳", stored)).toBe(true);
    expect(await verifyPassword("گذرواژهٔ-امن-۱۲۳ ", stored)).toBe(false);
    expect(await verifyPassword("گذرواژهٔ-امن-۱۲۴", stored)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
    expect(await verifyPassword("x", null)).toBe(false);
    expect(
      await verifyPassword(
        "x",
        "scrypt:1:1:1:deadbeefdeadbeefdeadbeefdeadbeef:zzzz"
      )
    ).toBe(false);
  });

  it("salts every hash so equal passwords never look equal", async () => {
    expect(await hashPassword("same-password-8")).not.toBe(
      await hashPassword("same-password-8")
    );
  });
});

describe("input contract", () => {
  it("normalizes email casing and surrounding spaces", () => {
    expect(normalizeEmail("  Rooya@Example.COM ")).toBe("rooya@example.com");
  });

  it("rejects malformed emails, short passwords and overlong names", () => {
    expect(
      registerSchema.safeParse({ email: "not-an-email", password: "12345678" })
        .success
    ).toBe(false);
    expect(
      registerSchema.safeParse({
        email: "rooya@example.com",
        password: "1234567",
      }).success
    ).toBe(false);
    expect(
      registerSchema.safeParse({
        email: "rooya@example.com",
        password: "12345678",
        name: "x".repeat(101),
      }).success
    ).toBe(false);
    expect(
      loginSchema.safeParse({
        email: "rooya@example.com",
        password: "12345678",
      }).success
    ).toBe(true);
  });
});

describe("register", () => {
  it("creates a local account, sets the session cookie and never stores raw input", async () => {
    vi.mocked(db.createLocalUser).mockResolvedValueOnce({ created: true });
    const response = await app("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: "Rooya@Example.com",
        password: "passw0rd-۸",
        name: "رویا",
      }),
    });
    expect(response.status).toBe(201);
    const cookies = setCookies(response);
    expect(cookies[0]?.name).toBe(COOKIE_NAME);
    // Loopback over HTTP: no Secure flag (browsers would drop it), SameSite=Lax.
    expect(cookies[0]?.options).toMatchObject({
      httponly: true,
      samesite: "Lax",
      path: "/",
    });
    expect(cookies[0]?.options.secure).toBeUndefined();

    const call = vi.mocked(db.createLocalUser).mock.calls[0]![0]!;
    expect(call.email).toBe("rooya@example.com");
    expect(call.loginMethod).toBe("local");
    expect(call.openId.startsWith("local_")).toBe(true);
    expect(call.openId.length).toBeLessThanOrEqual(64);
    expect(call.passwordHash!.startsWith("scrypt:")).toBe(true);
    expect(JSON.stringify(call)).not.toContain("passw0rd-۸");
  });

  it("refuses a duplicate email with a clear Persian message", async () => {
    vi.mocked(db.createLocalUser).mockResolvedValueOnce({ created: false });
    const response = await app("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: "rooya@example.com",
        password: "passw0rd-۸",
      }),
    });
    expect(response.status).toBe(409);
    const body = (await response.json()) as { error?: string };
    expect(body.error).toContain("قبلاً حساب شده");
  });

  it("answers validation problems with 400 and a Persian message", async () => {
    const response = await app("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email: "broken", password: "short" }),
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error?: string };
    expect(typeof body.error).toBe("string");
    expect(vi.mocked(db.createLocalUser)).not.toHaveBeenCalled();
  });
});

describe("login", () => {
  it("signs in the matching local account and issues the same session cookie", async () => {
    vi.mocked(db.getUserByEmailForLocalLogin).mockResolvedValueOnce(
      (await localUser()) as never
    );
    const response = await app("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "rooya@example.com",
        password: "correct-horse-9",
      }),
    });
    expect(response.status).toBe(200);
    const cookies = setCookies(response);
    const token = cookies[0]?.value ?? "";
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode(SECRET),
      { algorithms: ["HS256"] }
    );
    expect(payload.openId).toBe("local_abc123");
    // An empty MANUS_PROJECT_ID matches, so standalone runs need no Manus env.
    expect(payload.appId).toBe("");
    expect(vi.mocked(db.getUserByEmailForLocalLogin)).toHaveBeenCalledWith(
      "rooya@example.com"
    );

    // Full-chain regression (the live E2E once caught this): the minted cookie
    // must pass verifySession even with no MANUS_PROJECT_ID configured.
    const identity = await sdk.verifySession(token);
    expect(identity).toMatchObject({
      openId: "local_abc123",
      appId: "",
      name: "رویا",
    });
    // The same token must NOT verify against a deployment with a project id.
    vi.stubEnv("MANUS_PROJECT_ID", "project-42");
    expect(await sdk.verifySession(token)).toBeNull();
  });

  it("answers the same 401 for unknown address and wrong password", async () => {
    vi.mocked(db.getUserByEmailForLocalLogin).mockResolvedValueOnce(undefined);
    const unknown = await app("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "nobody@example.com",
        password: "correct-horse-9",
      }),
    });
    expect(unknown.status).toBe(401);

    vi.mocked(db.getUserByEmailForLocalLogin).mockResolvedValueOnce(
      (await localUser()) as never
    );
    const wrong = await app("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "rooya@example.com",
        password: "wrong-horse-1",
      }),
    });
    expect(wrong.status).toBe(401);
    expect((await unknown.json()).error).toBe((await wrong.json()).error);
  });

  it("locks the address after repeated failures, not after successes", async () => {
    vi.mocked(db.getUserByEmailForLocalLogin).mockResolvedValue(undefined);
    for (let attempt = 0; attempt < 5; attempt++) {
      const response = await app("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: "rooya@example.com",
          password: "wrong-horse-1",
        }),
      });
      expect(response.status).toBe(401);
    }
    const sixth = await app("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "rooya@example.com",
        password: "correct-horse-9",
      }),
    });
    expect(sixth.status).toBe(429);
  });

  it("keeps proxy (non-loopback) cookies Secure and cross-site, like the OAuth flow", async () => {
    vi.stubEnv("TRUST_PROXY", "1");
    vi.mocked(db.getUserByEmailForLocalLogin).mockResolvedValueOnce(
      (await localUser()) as never
    );
    const response = await app("/api/auth/login", {
      method: "POST",
      headers: { "x-forwarded-host": "app.example" },
      body: JSON.stringify({
        email: "rooya@example.com",
        password: "correct-horse-9",
      }),
    });
    const cookies = setCookies(response);
    expect(cookies[0]?.options).toMatchObject({
      secure: true,
      samesite: "None",
      httponly: true,
    });
  });
});
