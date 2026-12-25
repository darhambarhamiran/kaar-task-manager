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
  // Forwarded headers (X-Forwarded-For / X-Forwarded-Host) are only trusted
  // when a proxy we control sets/strips them. The Manus platform always sits
  // behind such a proxy, so its presence implies trust; standalone hosting
  // must opt in explicitly with TRUST_PROXY=1, otherwise any client could
  // spoof its IP (rate-limit bypass) or host (cookie/origin confusion).
  get trustProxy() {
    const raw = process.env.TRUST_PROXY?.trim().toLowerCase();
    if (raw === "1" || raw === "true") return true;
    if (raw === "0" || raw === "false") return false;
    return Boolean(process.env.MANUS_PROJECT_ID);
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
  if (
    process.env.NODE_ENV === "production" &&
    process.env.MANUS_JWT_SECRET &&
    process.env.MANUS_JWT_SECRET.length < 32
  ) {
    problems.push(
      "MANUS_JWT_SECRET — رمز امضای نشست باید دست‌کم ۳۲ نویسه باشد (openssl rand -hex 32)"
    );
  }
  if (problems.length > 0) {
    throw new Error(
      "متغیرهای محیطی اجباری تنظیم نشده‌اند: " +
        problems.join("، ") +
        ". فایل .env.example راهنمای کامل است."
    );
  }
}
