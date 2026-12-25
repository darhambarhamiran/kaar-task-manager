#!/usr/bin/env node
// بازیابی دیتابیس از فایل بکاپ — P0-3 (نسخهٔ PostgreSQL/Neon)
// ابزار خط فرمان است و هیچ تغییری در کد اجرایی برنامه ایجاد نمی‌کند.
//
// استفاده:
//   node scripts/db-restore.mjs backups/backup-....sql.gz [--yes]
// یا:
//   pnpm restore:db -- backups/backup-....sql.gz
//
// هشدار: محتوای دیتابیس مقصد کامل با فایل بکاپ جایگزین می‌شود (بکاپ با
// --clean ساخته شده و جدول‌های فعلی را می‌اندازد و از نو می‌سازد).
// برای تایید، نام دقیق دیتابیس مقصد را در پرسش تایپ می‌کنی؛ --yes این مرحله را رد می‌کند
// (فقط وقتی مطمئنی، مثلاً در تمرین بازیابی روی دیتابیس آزمایشی).
// مقدار DATABASE_URL (از جمله رمز داخلش) هیچ‌وقت چاپ نمی‌شود؛ رمز فقط از طریق
// متغیرهای محیطی پردازهٔ psql (PGPASSWORD) پاس داده می‌شود که در ps دیده نمی‌شود.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { createReadStream } from "node:fs";
import { access, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createGunzip } from "node:zlib";
import readline from "node:readline/promises";
import { pipeline } from "node:stream/promises";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// fail() استثنا پرتاب می‌کند، نه process.exit؛ تا پاک‌سازی‌ها همیشه اجرا شوند.
class CliError extends Error {}

function fail(message) {
  throw new CliError(message);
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

// اعتبارنامه فقط داخل محیط پردازهٔ فرزند می‌رود (در ps قابل دیدن نیست).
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

async function main() {
  const argv = process.argv.slice(2);
  const yes = argv.includes("--yes");
  const fileArg = argv.find(arg => !arg.startsWith("--"));
  if (!fileArg) {
    fail(
      "مسیر فایل بکاپ را بده، مثلاً:\n  node scripts/db-restore.mjs backups/backup-....sql.gz"
    );
  }
  const dumpFile = path.isAbsolute(fileArg)
    ? fileArg
    : path.join(ROOT, fileArg);
  if (!/\.(sql|sql\.gz)$/.test(dumpFile)) {
    fail("فایل بکاپ باید با .sql یا .sql.gz تمام شود.");
  }
  await access(dumpFile).catch(() => fail(`فایل بکاپ پیدا نشد: ${dumpFile}`));
  const { size } = await stat(dumpFile);
  if (size === 0) {
    fail("فایل بکاپ خالی است؛ بازیابی با آن معنا ندارد.");
  }

  const connection = parseConnection(await loadDatabaseUrl());

  console.log("مقصد بازیابی:");
  console.log(`  host: ${connection.host}:${connection.port}`);
  console.log(`  database: ${connection.database}`);
  console.log(`  user: ${connection.user}`);
  console.log(
    `  فایل بکاپ: ${dumpFile} (${(size / 1024 / 1024).toFixed(2)} MB)`
  );
  console.log("");
  console.log(
    "هشدار: همهٔ داده‌های فعلی این دیتابیس با محتوای فایل بکاپ جایگزین می‌شود."
  );

  if (!yes) {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    const typed = (
      await rl.question(
        `برای تایید، نام دقیق دیتابیس مقصد را تایپ کن («${connection.database}»): `
      )
    ).trim();
    rl.close();
    if (typed !== connection.database) {
      fail(
        "نام تایپ‌شده با دیتابیس مقصد یکی نیست؛ بازیابی لغو شد و چیزی تغییر نکرد."
      );
    }
  }

  const psql = spawn(
    "psql",
    [
      "--no-psqlrc",
      "--set",
      "ON_ERROR_STOP=1",
      "--set",
      "CLIENT_ENCODING=UTF8",
    ],
    { stdio: ["pipe", "inherit", "inherit"], env: childEnvFor(connection) }
  );

  let spawnError = null;
  psql.on("error", error => {
    spawnError = error;
  });

  const source = createReadStream(dumpFile);
  const closePromise = once(psql, "close").catch(error => ({
    spawnFailure: error,
  }));
  const pipePromise = pipeline(
    source,
    ...(dumpFile.endsWith(".gz") ? [createGunzip()] : []),
    psql.stdin
  );

  const closeResult = await closePromise;
  let pipeError = null;
  try {
    await pipePromise;
  } catch (error) {
    pipeError = error;
  }

  const spawnFailure = spawnError ?? closeResult?.spawnFailure ?? null;
  if (spawnFailure) {
    if (spawnFailure.code === "ENOENT") {
      fail(
        "برنامهٔ psql پیدا نشد.\n" +
          "اول postgresql-client را نصب کن (مثلاً: sudo apt install postgresql-client) و دوباره اجرا کن.\n" +
          "اجرا باید از ماشینی باشد که به دیتابیس دسترسی شبکه دارد."
      );
    }
    fail(`اجرای psql شکست خورد: ${spawnFailure.message}`);
  }
  if (psql.exitCode !== 0) {
    fail("بازیابی کامل نشد؛ پیام خطای psql در بالا آمده است.");
  }
  if (pipeError) {
    fail(`خواندن فایل بکاپ شکست خورد: ${pipeError.message}`);
  }
  console.log(`[OK] بازیابی به «${connection.database}» کامل شد.`);
  console.log("حالا برنامه را باز کن و داده‌ها (فهرست کارها) را چک کن.");
}

main().catch(error => {
  if (error instanceof CliError) {
    console.error(error.message);
  } else {
    console.error(`خطای پیش‌بینی‌نشده: ${error?.stack ?? String(error)}`);
  }
  process.exitCode = 1;
});
