#!/usr/bin/env node
// بکاپ دیتابیس — P0-3 (نسخهٔ PostgreSQL/Neon)
// ابزار خط فرمان است و هیچ تغییری در کد اجرایی برنامه ایجاد نمی‌کند.
//
// استفاده:
//   node scripts/db-backup.mjs [--keep 14]
// یا:
//   pnpm backup:db
//
// اتصال: متغیر محیطی DATABASE_URL؛ اگر نبود، خط DATABASE_URL از فایل .env ریشهٔ پروژه خوانده می‌شود.
// خروجی: backups/backup-<نام‌دیتابیس>-<زمان>.sql.gz — فشرده، دسترسی فایل 600، خارج از گیت.
// مقدار DATABASE_URL (از جمله رمز داخلش) هیچ‌وقت چاپ نمی‌شود؛ رمز فقط از طریق
// متغیرهای محیطی پردازهٔ pg_dump (PGPASSWORD) پاس داده می‌شود که در ps دیده نمی‌شود.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createGzip } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BACKUP_DIR = path.join(ROOT, "backups");

// fail() استثنا پرتاب می‌کند، نه process.exit؛ تا پاک‌سازی‌ها همیشه اجرا شوند.
class CliError extends Error {}

function fail(message) {
  throw new CliError(message);
}

function parseKeep(argv) {
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--keep") {
      const value = Number(argv[index + 1]);
      if (!Number.isInteger(value) || value < 1) {
        fail("مقدار --keep باید یک عدد مثبت باشد، مثل: --keep 30");
      }
      return value;
    }
    if (arg.startsWith("--keep=")) {
      const value = Number(arg.slice("--keep=".length));
      if (!Number.isInteger(value) || value < 1) {
        fail("مقدار --keep باید یک عدد مثبت باشد، مثل: --keep=30");
      }
      return value;
    }
  }
  return 14;
}

// فقط وجود متغیر بررسی می‌شود؛ محتوای آن هرگز در خروجی نمی‌آید.
async function loadDatabaseUrl() {
  const direct = process.env.DATABASE_URL?.trim();
  if (direct) return direct;
  try {
    const envFile = await readFile(path.join(ROOT, ".env"), "utf8");
    for (const line of envFile.split(/\r?\n/)) {
      const match = line.match(/^\s*DATABASE_URL\s*=\s*(.+)\s*$/);
      if (match) {
        return match[1].trim().replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    // فایل .env وجود ندارد؛ پایین‌تر خطای واضح می‌دهیم.
  }
  fail(
    "DATABASE_URL پیدا نشد.\n" +
      "یا آن را به محیط اضافه کن، یا خط DATABASE_URL را در فایل .env ریشهٔ پروژه بگذار\n" +
      "(همان چیزی که برنامه با آن به دیتابیس وصل می‌شود)."
  );
}

function parseConnection(uri) {
  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    // شکل یونیکس‌ساکت (postgresql:///db?host=/path) در WHATWG URL درست پارس نمی‌شود؛
    // host مصنوعی می‌گذاریم — پارامتر host کوئری در پایین‌تر بردارنده می‌شود.
    try {
      parsed = new URL(
        uri.replace(/^(postgres(ql)?:\/\/)([^@/]*@)?\//, "$1$3localhost/")
      );
    } catch {
      fail(
        "شکل DATABASE_URL درست نیست؛ باید چیزی مثل postgres://user:pass@host:5432/dbname باشد."
      );
    }
  }
  const scheme = parsed.protocol.replace(":", "").toLowerCase();
  if (scheme !== "postgres" && scheme !== "postgresql") {
    fail(`DATABASE_URL باید از نوع postgres باشد؛ الان «${scheme}» است.`);
  }
  const database = decodeURIComponent(
    parsed.pathname.replace(/^\/+/, "")
  ).split("?")[0];
  if (!database) {
    fail("نام دیتابیس در انتهای DATABASE_URL پیدا نشد (بخش بعد از آخرین /).");
  }
  return {
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    // ?host= از پارامترهای کوئری اولویت دارد (پشتیبانی از اتصال یونیکس‌ساکت).
    host: parsed.searchParams.get("host") || parsed.hostname,
    port: parsed.port || "5432",
    database,
    sslmode: parsed.searchParams.get("sslmode") || undefined,
  };
}

// اعتبارنامه فقط داخل محیط پردازهٔ فرزند می‌رود (در ps قابل دیدن نیست) و در پایان
// با پایان همان پردازه از بین می‌رود؛ روی دیسک چیزی نوشته نمی‌شود.
function childEnvFor(connection) {
  return {
    ...process.env,
    PGHOST: connection.host,
    PGPORT: connection.port,
    PGUSER: connection.user,
    PGPASSWORD: connection.password,
    PGDATABASE: connection.database,
    ...(connection.sslmode ? { PGSSLMODE: connection.sslmode } : {}),
  };
}

function timestamp() {
  const now = new Date();
  const pad = value => String(value).padStart(2, "0");
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

async function main() {
  const keep = parseKeep(process.argv.slice(2));
  const connection = parseConnection(await loadDatabaseUrl());
  const childEnv = childEnvFor(connection);

  console.log(
    `دیتابیس: ${connection.database} روی ${connection.host}:${connection.port}`
  );
  await mkdir(BACKUP_DIR, { recursive: true });
  const safeName = connection.database.replace(/[^a-zA-Z0-9_-]+/g, "-");
  const outFile = path.join(
    BACKUP_DIR,
    `backup-${safeName}-${timestamp()}.sql.gz`
  );

  // pg_dump همیشه یک تصویر سازگار (MVCC snapshot) می‌گیرد؛ بدون قفل مانع‌ساز.
  // --clean --if-exists: بازیابی، محتوای مقصد را کامل با بکاپ جایگزین می‌کند
  // (همان رفتار mysqldump قبلی) و روی دیتابیس خالی هم بی‌خطر است.
  // --no-owner --no-privileges: نقش‌ها/دسترسی‌های سرور مبدأ به مقصد کپی نمی‌شوند.
  const dump = spawn(
    "pg_dump",
    [
      "--no-owner",
      "--no-privileges",
      "--clean",
      "--if-exists",
      "--encoding=UTF8",
    ],
    { stdio: ["ignore", "pipe", "inherit"], env: childEnv }
  );

  const out = createWriteStream(outFile, { mode: 0o600 });
  let outError = null;
  let resolveFinished;
  const finished = new Promise(resolve => {
    resolveFinished = resolve;
  });
  out.on("finish", resolveFinished);
  out.on("error", error => {
    outError = error;
    resolveFinished();
  });

  dump.stdout.pipe(createGzip({ level: 9 })).pipe(out);

  let spawnError = null;
  dump.on("error", error => {
    spawnError = error;
  });

  let exitCode = null;
  try {
    const [code] = await once(dump, "close");
    exitCode = code;
  } catch (error) {
    spawnError = spawnError ?? error;
  }

  if (spawnError) {
    out.destroy();
    await unlink(outFile).catch(() => {});
    if (spawnError.code === "ENOENT") {
      fail(
        "برنامهٔ pg_dump پیدا نشد.\n" +
          "اول postgresql-client را نصب کن (مثلاً: sudo apt install postgresql-client) و دوباره اجرا کن.\n" +
          "نسخهٔ pg_dump باید از نسخهٔ اصلی سرور کوچک‌تر نباشد.\n" +
          "اجرا باید از ماشینی باشد که به دیتابیس دسترسی شبکه دارد."
      );
    }
    fail(`اجرای pg_dump شکست خورد: ${spawnError.message}`);
  }

  if (exitCode !== 0) {
    out.destroy();
    await unlink(outFile).catch(() => {});
    fail(
      `pg_dump با خطا تمام شد (کد خروج ${exitCode}). پیام خطای اصلی در بالا آمده است؛\n` +
        "فایل ناقص حذف شد. اگر دلیلش روشن نیست، همان پیام را برای من بفرست."
    );
  }

  await finished;
  if (outError) {
    await unlink(outFile).catch(() => {});
    fail(`نوشتن فایل بکاپ شکست خورد: ${outError.message}`);
  }

  const { size } = await stat(outFile);
  if (size === 0) {
    await unlink(outFile);
    fail("فایل بکاپ خالی از آب درآمد؛ پیام‌های pg_dump در بالا را بررسی کن.");
  }

  // نگهداشت: از قدیمی‌ترین نسخه‌ها حذف می‌شود تا تعداد نسخه‌ها از حد نگه‌داشت نگذرد.
  const files = (await readdir(BACKUP_DIR))
    .filter(
      name => name.startsWith(`backup-${safeName}-`) && name.endsWith(".sql.gz")
    )
    .sort()
    .reverse();
  let removed = 0;
  for (const name of files.slice(keep)) {
    await unlink(path.join(BACKUP_DIR, name));
    removed++;
  }

  console.log(
    `[OK] بکاپ ساخته شد: ${path.relative(ROOT, outFile)} (${(size / 1024 / 1024).toFixed(2)} MB)`
  );
  console.log(
    `[OK] نسخه‌های نگه‌داشته‌شده: ${Math.min(files.length, keep)} | حذف‌شده: ${removed}`
  );
  console.log(
    "یادت باشد: یک نسخهٔ دوم از بکاپ را هر چند وقت یک‌بار روی جای دیگری (هارد خارجی یا ابر شخصی) کپی کن."
  );
}

main().catch(error => {
  if (error instanceof CliError) {
    console.error(error.message);
  } else {
    console.error(`خطای پیش‌بینی‌نشده: ${error?.stack ?? String(error)}`);
  }
  process.exitCode = 1;
});
