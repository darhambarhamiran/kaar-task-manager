import { afterEach, describe, expect, it } from "vitest";
import { assertStartupEnv } from "./_core/env";

// قرارداد محیط: مقادیر اجباری باید در استارتاپ با پیام روشن چک شوند، نه
// در اولین استفاده با خطای مبهم.
describe("assertStartupEnv", () => {
  afterEach(() => {
    delete process.env.NODE_ENV;
    delete process.env.DATABASE_URL;
    delete process.env.MANUS_JWT_SECRET;
  });

  it("با همهٔ مقادیر اجباری بدون خطا رد می‌شود", () => {
    process.env.DATABASE_URL = "postgresql://x";
    process.env.MANUS_JWT_SECRET = "secret";
    expect(() => assertStartupEnv()).not.toThrow();
  });

  it("نبود DATABASE_URL با پیام فارسی روشن خطا می‌دهد", () => {
    delete process.env.DATABASE_URL;
    expect(() => assertStartupEnv()).toThrow(/DATABASE_URL/);
  });

  it("در production نبود MANUS_JWT_SECRET خطا می‌دهد", () => {
    process.env.NODE_ENV = "production";
    process.env.DATABASE_URL = "postgresql://x";
    delete process.env.MANUS_JWT_SECRET;
    expect(() => assertStartupEnv()).toThrow(/MANUS_JWT_SECRET/);
  });

  it("در حالت توسعه نبود MANUS_JWT_SECRET بوت را نمی‌شکند", () => {
    process.env.NODE_ENV = "development";
    process.env.DATABASE_URL = "postgresql://x";
    delete process.env.MANUS_JWT_SECRET;
    expect(() => assertStartupEnv()).not.toThrow();
  });
});
