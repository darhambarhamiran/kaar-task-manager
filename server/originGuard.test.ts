import express from "express";
import type { AddressInfo, Server } from "http";
import type { NextFunction, Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canonicalRequestHost, originGuard } from "./_core/originGuard";

// قرارداد دفاع CSRF: درخواست تغییردهندهٔ state با Origin متفاوت از میزبان
// باید ۴۰۳ بگیرد؛ بدون Origin (کلاینت غیرمرورگری مثل curl و E2E) و
// هم‌مبدأ باید عبور کند.

// --- تست واحد منطق گارد با اشیاء ساختگی -----------------------------------
function runGuard(headers: Record<string, string>, method = "POST") {
  const req = { method, headers } as unknown as Request;
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  originGuard(req, res, next);
  return {
    nextCalled: vi.mocked(next).mock.calls.length > 0,
    status: vi.mocked(res.status).mock.calls[0]?.[0],
  };
}

describe("منطق originGuard", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("درخواست هم‌مبدأ با Host عبور می‌کند", () => {
    const r = runGuard({
      host: "app.local:3000",
      origin: "http://app.local:3000",
    });
    expect(r.nextCalled).toBe(true);
    expect(r.status).toBeUndefined();
  });

  it("درخواست بدون Origin (کلاینت غیرمرورگری مثل curl و E2E) عبور می‌کند", () => {
    const r = runGuard({ host: "app.local:3000" });
    expect(r.nextCalled).toBe(true);
  });

  it("درخواست GET بدون بررسی مبدأ عبور می‌کند", () => {
    const r = runGuard(
      { host: "app.local:3000", origin: "https://evil.example" },
      "GET"
    );
    expect(r.nextCalled).toBe(true);
  });

  it("درخواست بین‌مبدایی ۴۰۳ می‌گیرد", () => {
    const r = runGuard({
      host: "app.local:3000",
      origin: "https://evil.example",
    });
    expect(r.nextCalled).toBe(false);
    expect(r.status).toBe(403);
  });

  it("مبدأ بدشکل ۴۰۳ می‌گیرد", () => {
    const r = runGuard({ host: "app.local:3000", origin: "not-a-url" });
    expect(r.nextCalled).toBe(false);
    expect(r.status).toBe(403);
  });

  it("میزبان کانونی از X-Forwarded-Host خوانده می‌شود (پیش‌نمایش پشت پراکسی)", () => {
    vi.stubEnv("TRUST_PROXY", "1");
    const r = runGuard({
      host: "internal.local:3210",
      "x-forwarded-host": "app.public.example",
      origin: "https://app.public.example",
    });
    expect(r.nextCalled).toBe(true);
  });

  it("X-Forwarded-Host چندمقداری: مقدار اول ملاک است", () => {
    vi.stubEnv("TRUST_PROXY", "1");
    expect(
      canonicalRequestHost({
        headers: { "x-forwarded-host": ["a.example", "b.example"] },
      } as Request)
    ).toBe("a.example");
  });

  it("بدون پراکسی معتمد، X-Forwarded-Host جعلی نادیده گرفته می‌شود", () => {
    vi.stubEnv("TRUST_PROXY", "0");
    vi.stubEnv("MANUS_PROJECT_ID", "");
    const r = runGuard({
      host: "app.local:3000",
      "x-forwarded-host": "evil.example",
      origin: "https://evil.example",
    });
    expect(r.nextCalled).toBe(false);
    expect(r.status).toBe(403);
  });

  it("نبود هر دو هدر میزبان، مبدأ را رد می‌کند", () => {
    const r = runGuard({ origin: "https://evil.example" });
    expect(r.nextCalled).toBe(false);
    expect(r.status).toBe(403);
  });
});

// --- تست انتگراسیون روی اپلیکیشن واقعی ------------------------------------
let app: express.Express;
let httpServer: Server | undefined;
let base: string;
let reached: boolean;

beforeEach(() => {
  reached = false;
  app = express();
  app.use(originGuard);
  app.post("/api/echo", (_req, res) => {
    reached = true;
    res.json({ ok: true });
  });
  app.get("/api/echo", (_req, res) => {
    reached = true;
    res.json({ ok: true });
  });
});

afterEach(() => {
  httpServer?.close();
  vi.unstubAllEnvs();
});

describe("originGuard روی اپلیکیشن واقعی", () => {
  beforeEach(async () => {
    await new Promise<void>(resolve => {
      httpServer = app.listen(0, () => {
        const { port } = httpServer!.address() as AddressInfo;
        base = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  it("درخواست هم‌مبدأ فچ مرورگرمانند عبور می‌کند و به روتینگ می‌رسد", async () => {
    const res = await fetch(`${base}/api/echo`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: base },
      body: "{}",
    });
    expect(res.status).toBe(200);
    expect(reached).toBe(true);
  });

  it("درخواست POST با Origin بیگانه ۴۰۳ می‌گیرد و به روتینگ نمی‌رسد", async () => {
    const res = await fetch(`${base}/api/echo`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example",
      },
      body: "{}",
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("دامنهٔ دیگری");
    expect(reached).toBe(false);
  });
});
