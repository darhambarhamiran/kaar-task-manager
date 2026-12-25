// Platform values are read at use time. See the Webdev service/authentication skills.
export const ENV = {
  get appId() {
    return process.env.MANUS_PROJECT_ID ?? "";
  },
  get cookieSecret() {
    return process.env.MANUS_JWT_SECRET ?? "";
  },
  get databaseUrl() {
    return process.env.DATABASE_URL ?? "";
  },
  get oAuthServerUrl() {
    return process.env.MANUS_OAUTH_API_URL ?? "";
  },
  // Preserve the legacy hint when supplied; otherwise roles remain application data.
  get ownerOpenId() {
    return process.env.OWNER_OPEN_ID ?? "";
  },
  // میزبان‌های عمومی مجاز برای ساختن redirectUri آبشار OAuth (اختیاری).
  // با کاما جدا می‌شوند؛ خالی یعنی رفتار تاریخی (اعتماد به پراکسی).
  get publicHosts() {
    return (process.env.PUBLIC_HOSTS ?? "")
      .split(",")
      .map(host => host.trim().toLowerCase())
      .filter(Boolean);
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
  get forgeApiUrl() {
    return process.env.MANUS_API_URL ?? "";
  },
  get forgeApiKey() {
    return process.env.MANUS_API_KEY ?? "";
  },
};

// --- Startup check --------------------------------------------------------
// Fails fast with one clear Persian message when required environment values
// are missing, instead of failing later with obscure errors at first use.
export function assertStartupEnv(): void {
  const problems: string[] = [];
  if (!process.env.DATABASE_URL) {
    problems.push("DATABASE_URL — رشتهٔ اتصال دیتابیس");
  }
  // بدون رمز امضا هیچ‌کس نمی‌تواند وارد شود؛ در production بهتر است همان
  // لحظه روشن شود تا بعد از استقرار کشف نشود.
  if (process.env.NODE_ENV === "production" && !process.env.MANUS_JWT_SECRET) {
    problems.push("MANUS_JWT_SECRET — رمز امضای نشست");
  }
  if (problems.length > 0) {
    throw new Error(
      "متغیرهای محیطی اجباری تنظیم نشده‌اند: " +
        problems.join("، ") +
        ". فایل .env.example راهنمای کامل است."
    );
  }
}
