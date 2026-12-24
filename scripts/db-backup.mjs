#!/usr/bin/env node
// بکاپ دیتابیس — P0-3
// ابزار خط فرمان است و هیچ تغییری در کد اجرایی برنامه ایجاد نمی‌کند.
//
// استفاده:
//   node scripts/db-backup.mjs [--keep 14]
// یا:
//   pnpm backup:db
//
// اتصال: متغیر محیطی DATABASE_URL؛ اگر نبود، خط DATABASE_URL از فایل .env ریشهٔ پروژه خوانده می‌شود.
// خروجی: backups/backup-<نام‌دیتابیس>-<زمان>.sql.gz — فشرده، دسترسی فایل 600، خارج از گیت.
// مقدار DATABASE_URL (از جمله رمز داخلش) هیچ‌وقت چاپ نمی‌شود.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createGzip } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BACKUP_DIR = path.join(ROOT, "backups");

// fail() استثنا پرتاب می‌کند، نه process.exit؛ تا بلاک finally (پاک‌کردن فایل موقت
// حاوی رمز) همیشه اجرا شود و چیزی در /tmp جا نماند.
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
    fail("شکل DATABASE_URL درست نیست؛ باید چیزی مثل mysql://user:pass@host:3306/dbname باشد.");
  }
  const scheme = parsed.protocol.replace(":", "").toLowerCase();
  if (scheme !== "mysql" && scheme !== "mariadb") {
    fail(`DATABASE_URL باید از نوع mysql باشد؛ الان «${scheme}» است.`);
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, "")).split("?")[0];
  if (!database) {
    fail("نام دیتابیس در انتهای DATABASE_URL پیدا نشد (بخش بعد از آخرین /).");
  }
  return {
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    host: parsed.hostname,
    port: parsed.port || "3306",
    database,
  };
}

// رمز داخل یک فایل موقت با دسترسی 600 نوشته می‌شود تا در فهرست پردازه‌ها (ps) دیده نشود؛
// در پایان هم پاک می‌شود.
async function writeDefaultsFile(connection) {
  const escape = (value) => value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const file = path.join(os.tmpdir(), `kaar-mysql-client-${process.pid}-${Date.now()}.cnf`);
  const contents = [
    "[client]",
    `host=${connection.host}`,
    `port=${connection.port}`,
    `user="${escape(connection.user)}"`,
    `password="${escape(connection.password)}"`,
    "",
  ].join("\n");
  await writeFile(file, contents, { mode: 0o600 });
  return file;
}

function timestamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

async function main() {
  const keep = parseKeep(process.argv.slice(2));
  const connection = parseConnection(await loadDatabaseUrl());
  const defaultsFile = await writeDefaultsFile(connection);

  try {
    console.log(`دیتابیس: ${connection.database} روی ${connection.host}:${connection.port}`);
    await mkdir(BACKUP_DIR, { recursive: true });
    const safeName = connection.database.replace(/[^a-zA-Z0-9_-]+/g, "-");
    const outFile = path.join(BACKUP_DIR, `backup-${safeName}-${timestamp()}.sql.gz`);

    // --single-transaction: تصویر سازگار از داده‌ها بدون قفل‌کردن جدول‌ها (InnoDB)
    // --no-tablespaces: روی دیتابیس‌های مدیریت‌شده دسترسی PROCESS معمولاً داده نمی‌شود
    // --hex-blob: داده‌های باینری امن جابه‌جا می‌شوند
    const dump = spawn(
      "mysqldump",
      [
        `--defaults-extra-file=${defaultsFile}`,
        "--single-transaction",
        "--no-tablespaces",
        "--routines",
        "--triggers",
        "--events",
        "--hex-blob",
        "--default-character-set=utf8mb4",
        "--set-gtid-purged=OFF",
        connection.database,
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );

    const out = createWriteStream(outFile, { mode: 0o600 });
    let outError = null;
    let resolveFinished;
    const finished = new Promise((resolve) => {
      resolveFinished = resolve;
    });
    out.on("finish", resolveFinished);
    out.on("error", (error) => {
      outError = error;
      resolveFinished();
    });

    dump.stdout.pipe(createGzip({ level: 9 })).pipe(out);

    let spawnError = null;
    dump.on("error", (error) => {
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
          "برنامهٔ mysqldump پیدا نشد.\n" +
            "اول mysql-client را نصب کن (مثلاً: sudo apt install mysql-client) و دوباره اجرا کن.\n" +
            "اجرا باید از ماشینی باشد که به دیتابیس دسترسی شبکه دارد."
        );
      }
      fail(`اجرای mysqldump شکست خورد: ${spawnError.message}`);
    }

    if (exitCode !== 0) {
      out.destroy();
      await unlink(outFile).catch(() => {});
      fail(
        `mysqldump با خطا تمام شد (کد خروج ${exitCode}). پیام خطای اصلی در بالا آمده است؛\n` +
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
      fail("فایل بکاپ خالی از آب درآمد؛ پیام‌های mysqldump در بالا را بررسی کن.");
    }

    // نگهداشت: از قدیمی‌ترین نسخه‌ها حذف می‌شود تا تعداد نسخه‌ها از حد نگه‌داشت نگذرد.
    const files = (await readdir(BACKUP_DIR))
      .filter((name) => name.startsWith(`backup-${safeName}-`) && name.endsWith(".sql.gz"))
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
    console.log(`[OK] نسخه‌های نگه‌داشته‌شده: ${Math.min(files.length, keep)} | حذف‌شده: ${removed}`);
    console.log(
      "یادت باشد: یک نسخهٔ دوم از بکاپ را هر چند وقت یک‌بار روی جای دیگری (هارد خارجی یا ابر شخصی) کپی کن."
    );
  } finally {
    await unlink(defaultsFile).catch(() => {});
  }
}

main().catch((error) => {
  if (error instanceof CliError) {
    console.error(error.message);
  } else {
    console.error(`خطای پیش‌بینی‌نشده: ${error?.stack ?? String(error)}`);
  }
  process.exitCode = 1;
});
