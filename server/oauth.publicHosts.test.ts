import express from "express";
import type { AddressInfo, Server } from "http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerOAuthRoutes } from "./_core/oauth";
import { isTrustedForwardedHost } from "./_core/oauth";

// قرارداد P1-2: اگر اپراتور PUBLIC_HOSTS را تنظیم کند، ساختن redirectUri
// آبشار OAuth فقط با میزبان‌های همان فهرست مجاز است؛ تنظیم‌نشده یعنی رفتار
// تاریخی (بدون تغییر).

function fakeReq(headers: Record<string, string>) {
  return { headers } as unknown as Parameters<typeof isTrustedForwardedHost>[0];
}

describe("isTrustedForwardedHost", () => {
  afterEach(() => {
    delete process.env.PUBLIC_HOSTS;
  });

  it("بدون PUBLIC_HOSTS به هر میزبانی اجازه می‌دهد (رفتار تاریخی)", () => {
    delete process.env.PUBLIC_HOSTS;
    expect(
      isTrustedForwardedHost(
        fakeReq({ "x-forwarded-host": "anything.example" })
      )
    ).toBe(true);
  });

  it("با PUBLIC_HOSTS، میزبان مجاز عبور می‌کند", () => {
    process.env.PUBLIC_HOSTS = "App.Public.example, second.example";
    expect(
      isTrustedForwardedHost(
        fakeReq({ "x-forwarded-host": "app.public.example" })
      )
    ).toBe(true);
  });

  it("با PUBLIC_HOSTS، میزبان بیگانه رد می‌شود", () => {
    process.env.PUBLIC_HOSTS = "app.public.example";
    expect(
      isTrustedForwardedHost(fakeReq({ "x-forwarded-host": "evil.example" }))
    ).toBe(false);
  });

  it("وقتی X-Forwarded-Host نیست، Host ملاک است", () => {
    process.env.PUBLIC_HOSTS = "app.public.example";
    expect(
      isTrustedForwardedHost(fakeReq({ host: "app.public.example" }))
    ).toBe(true);
    expect(isTrustedForwardedHost(fakeReq({ host: "evil.example" }))).toBe(
      false
    );
  });
});

// --- مسیر واقعی ورود آبشار: میزبان بیگانه باید قبل از هر تماس SDK رد شود ---
let httpServer: Server | undefined;
let base: string;

beforeEach(async () => {
  const app = express();
  registerOAuthRoutes(app);
  await new Promise<void>(resolve => {
    httpServer = app.listen(0, () => {
      const { port } = httpServer!.address() as AddressInfo;
      base = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

afterEach(() => {
  httpServer?.close();
  delete process.env.PUBLIC_HOSTS;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("مسیر /api/oauth/login با گارد میزبان", () => {
  it("میزبان بیگانه با PUBLIC_HOSTS تنظیم‌شده ۴۰۳ می‌گیرد", async () => {
    process.env.PUBLIC_HOSTS = "app.public.example";
    const res = await fetch(`${base}/api/oauth/start?provider=google`, {
      headers: { "x-forwarded-host": "evil.example" },
      redirect: "manual",
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("میزبان‌های مجاز");
  });

  it("بدون PUBLIC_HOSTS همان درخواست ۴۰۳ نمی‌گیرد (رفتار تاریخی)", async () => {
    delete process.env.PUBLIC_HOSTS;
    const res = await fetch(`${base}/api/oauth/start?provider=google`, {
      headers: { "x-forwarded-host": "evil.example" },
      redirect: "manual",
    });
    expect(res.status).not.toBe(403);
  });
});
