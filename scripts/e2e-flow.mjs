#!/usr/bin/env node
/**
 * تست انتها-به-انتهای Kaar — چرخهٔ کامل کاربر روی دادهٔ آزمونی.
 *
 * اجرا: بعد از بوت سرور production (pnpm build && pnpm start یا هم‌ارز آن):
 *   E2E_BASE_URL=http://127.0.0.1:3210 DATABASE_URL=... pnpm e2e
 *
 * چرخه: پیش‌پاکسازی → ثبت‌نام → ورود → رد گذرواژهٔ غلط → ساخت کار از مسیر
 * محافظت‌شدهٔ tRPC با کوکی نشست → راستی‌آزمایی ردیف‌ها در دیتابیس → پاکسازی.
 *
 * قانون دادهٔ آزمونی: فقط حساب ساختگی e2e-kaar@example.com ساخته و حذف می‌شود؛
 * هیچ دادهٔ واقعی خوانده یا تغییر نمی‌کند. در CI روی کانتینر Postgres ایزوله
 * اجرا می‌شود و به دیتابیس واقعی Neon دست نمی‌زند.
 */

const BASE = process.env.E2E_BASE_URL || "http://127.0.0.1:3210";
const DATABASE_URL = process.env.DATABASE_URL;
const EMAIL = "e2e-kaar@example.com";
const PASSWORD = "e2e-pass-12345";
const COOKIE_NAME = "webdev_app_session";

if (!DATABASE_URL) {
  console.error("DATABASE_URL لازم است.");
  process.exit(1);
}

const { Client } = await import("pg");

function fail(step, message) {
  console.error(`[FAIL] گام ${step}: ${message}`);
  process.exit(1);
}

function ok(step, message) {
  console.log(`[OK] گام ${step}: ${message}`);
}

// First cookie pair from Set-Cookie, dropping attributes (Path, Secure, ...).
function extractSessionCookie(res) {
  const raw =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [res.headers.get("set-cookie")].filter(Boolean);
  for (const line of raw) {
    const pair = line.split(";")[0];
    if (
      pair.startsWith(`${COOKIE_NAME}=`) &&
      pair.slice(COOKIE_NAME.length + 1)
    )
      return pair;
  }
  return null;
}

async function post(path, body, cookie) {
  return fetch(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function dbClient() {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  return client;
}

// --- گام ۰: پیش‌پاکسازی بقایای اجراهای قبلی -------------------------------
const client = await dbClient();
try {
  // userId در tasks با onDelete: cascade تعریف شده؛ حذف کاربر کافی است.
  await client.query("delete from users where email = $1", [EMAIL]);
  const leftover = await client.query(
    "select count(*)::int as n from users where email = $1",
    [EMAIL]
  );
  if (leftover.rows[0].n !== 0) fail("۰", "پیش‌پاکسازی ناکام ماند.");
  ok("۰", "دادهٔ آزمونی اجراهای قبلی پاک شد.");
} finally {
  await client.end();
}

// --- گام ۱: ثبت‌نام حساب ایمیلی -------------------------------------------
const register = await post("/api/auth/register", {
  email: EMAIL,
  password: PASSWORD,
  name: "تست E2E",
});
if (register.status !== 201) fail("۱", `انتظار ۲۰۱ بود؛ شد ${register.status}`);
const registerBody = await register.json();
if (registerBody.ok !== true || registerBody.email !== EMAIL)
  fail("۱", "بدنهٔ ثبت‌نام نادرست است.");
const registerCookie = extractSessionCookie(register);
if (!registerCookie) fail("۱", "کوکی نشست پس از ثبت‌نام صادر نشد.");
ok("۱", "ثبت‌نام ۲۰۱ و کوکی نشست صادر شد.");

// --- گام ۲: ورود با همان ایمیل --------------------------------------------
const login = await post("/api/auth/login", {
  email: EMAIL,
  password: PASSWORD,
});
if (login.status !== 200) fail("۲", `انتظار ۲۰۰ بود؛ شد ${login.status}`);
const loginBody = await login.json();
if (loginBody.ok !== true) fail("۲", "بدنهٔ ورود نادرست است.");
const sessionCookie = extractSessionCookie(login);
if (!sessionCookie) fail("۲", "کوکی نشست پس از ورود صادر نشد.");
ok("۲", "ورود ۲۰۰ و کوکی نشست تازه صادر شد.");

// --- گام ۳: گذرواژهٔ غلط باید ۴۰۱ بدهد ------------------------------------
const wrong = await post("/api/auth/login", {
  email: EMAIL,
  password: "wrong-pass-9999",
});
if (wrong.status !== 401) fail("۳", `انتظار ۴۰۱ بود؛ شد ${wrong.status}`);
ok("۳", "گذرواژهٔ غلط با ۴۰۱ رد شد.");

// --- گام ۴: ساخت اولین کار از مسیر محافظت‌شدهٔ tRPC ------------------------
const trpc = await fetch(`${BASE}/api/trpc/tasks.create?batch=1`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: sessionCookie },
  body: JSON.stringify({
    0: {
      json: {
        title: "کار آزمایشی E2E",
        description: null,
        dueDate: null,
        priority: "high",
        status: "todo",
      },
    },
  }),
});
if (trpc.status !== 200) fail("۴", `انتظار ۲۰۰ بود؛ شد ${trpc.status}`);
const trpcBody = await trpc.json();
const taskId = trpcBody?.[0]?.result?.data?.json?.id;
if (!(typeof taskId === "number" && taskId > 0))
  fail("۴", "شناسهٔ کار برگشتی معتبر نیست.");
ok("۴", "نشست معتبر شناخته شد و کار با شناسهٔ " + taskId + " ذخیره شد.");

// --- گام ۵: راستی‌آزمایی ردیف‌ها در دیتابیس -------------------------------
const verify = new Client({ connectionString: DATABASE_URL });
await verify.connect();
try {
  const userRow = await verify.query(
    'select "loginMethod", left("passwordHash", 7) as hash from users where email = $1',
    [EMAIL]
  );
  const u = userRow.rows[0];
  if (!u) fail("۵", "ردیف کاربر در دیتابیس نیست.");
  if (u.loginMethod !== "local")
    fail("۵", `loginMethod انتظار local بود؛ شد ${u.loginMethod}`);
  if (u.hash !== "scrypt:") fail("۵", "گذرواژه با scrypt ذخیره نشده است.");
  const taskRow = await verify.query(
    "select title, priority, status from tasks where id = $1",
    [taskId]
  );
  const t = taskRow.rows[0];
  if (!t) fail("۵", "ردیف کار در دیتابیس نیست.");
  if (
    t.title !== "کار آزمایشی E2E" ||
    t.priority !== "high" ||
    t.status !== "todo"
  )
    fail("۵", "محتوای ردیف کار با درخواست نمی‌خواند.");
  ok("۵", "حساب local با گذرواژهٔ scrypt-شده و ردیف کار در دیتابیس تثبیت شد.");
} finally {
  await verify.end();
}

// --- گام ۶: پاکسازی کامل --------------------------------------------------
const cleanup = new Client({ connectionString: DATABASE_URL });
await cleanup.connect();
try {
  await cleanup.query("delete from users where email = $1", [EMAIL]);
  const afterUser = await cleanup.query(
    "select count(*)::int as n from users where email = $1",
    [EMAIL]
  );
  const afterTask = await cleanup.query(
    "select count(*)::int as n from tasks where id = $1",
    [taskId]
  );
  if (afterUser.rows[0].n !== 0) fail("۶", "حساب آزمونی پاک نشد.");
  if (afterTask.rows[0].n !== 0)
    fail("۶", "کار آزمونی پاک نشد (cascade ناکار بود).");
  ok("۶", "دیتابیس به حالت اولیهٔ بدون دادهٔ آزمونی برگشت.");
} finally {
  await cleanup.end();
}

console.log(
  "\nنتیجهٔ نهایی: چرخهٔ کامل ثبت‌نام/ورود/ساخت کار روی دادهٔ آزمونی موفق بود."
);
