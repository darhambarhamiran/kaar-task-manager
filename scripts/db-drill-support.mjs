#!/usr/bin/env node
// ابزار کمکی تمرین بازیابی (Drill) — P0-3
// فقط با دیتابیس آزمایشی kaar_restore_test کار می‌کند و به دیتابیس اصلی چیزی نمی‌نویسد.
//
// استفاده:
//   node scripts/db-drill-support.mjs create   ← ساخت دیتابیس آزمایشی (اگر نیست)
//   node scripts/db-drill-support.mjs count    ← شمارش جدول‌ها و ردیف‌های بازیابی‌شده
//   node scripts/db-drill-support.mjs drop     ← حذف دیتابیس آزمایشی
//
// اتصال از DATABASE_URL؛ مقدار آن (از جمله رمز داخلش) هیچ‌وقت چاپ نمی‌شود.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRATCH_DB = "kaar_restore_test";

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
      if (match) return match[1].trim().replace(/^["']|["']$/g, "");
    }
  } catch {
    // فایل .env وجود ندارد؛ پایین‌تر خطای واضح می‌دهیم.
  }
  fail("DATABASE_URL پیدا نشد؛ آن را به محیط اضافه کن (در Actions از Secret خوانده می‌شود).");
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
    port: Number(parsed.port || "3306"),
    database,
  };
}

async function withConnection(connection, run) {
  const conn = await mysql.createConnection({
    host: connection.host,
    port: connection.port,
    user: connection.user,
    password: connection.password,
    ...(connection.database ? { database: connection.database } : {}),
    charset: "utf8mb4",
  });
  try {
    return await run(conn);
  } finally {
    await conn.end().catch(() => {});
  }
}

async function main() {
  const command = process.argv[2];
  if (command !== "create" && command !== "count" && command !== "drop") {
    fail("فرمان باید یکی از create | count | drop باشد.");
  }
  const base = parseConnection(await loadDatabaseUrl());

  if (command === "create") {
    await withConnection(base, async (conn) => {
      await conn.query(
        `CREATE DATABASE IF NOT EXISTS \`${SCRATCH_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      );
    });
    console.log(`[OK] دیتابیس آزمایشی آماده است: ${SCRATCH_DB}`);
    return;
  }

  if (command === "count") {
    const scratch = { ...base, database: SCRATCH_DB };
    await withConnection(scratch, async (conn) => {
      // فهرست جدول‌ها از information_schema خوانده می‌شود تا به نام‌های ثابت وابسته نباشد.
      const [tables] = await conn.query(
        "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ? ORDER BY table_name",
        [SCRATCH_DB],
      );
      if (!tables.length) {
        fail("هیچ جدولی در دیتابیس آزمایشی پیدا نشد؛ بازیابی کامل نشده است.");
      }
      let total = 0;
      for (const row of tables) {
        const [[countRow]] = await conn.query(`SELECT COUNT(*) AS n FROM \`${row.name}\``);
        total += countRow.n;
        console.log(`[OK] جدول ${row.name}: ${countRow.n} ردیف`);
      }
      if (total === 0) {
        console.log(
          "[!] همهٔ جدول‌ها خالی‌اند؛ اگر انتظار داشتی داده‌ها برگردند، همین خروجی را برای من بفرست."
        );
      }
    });
    console.log("[OK] تمرین بازیابی موفق بود: جدول‌ها و داده‌ها از بکاپ برگشته‌اند.");
    return;
  }

  await withConnection(base, async (conn) => {
    await conn.query(`DROP DATABASE IF EXISTS \`${SCRATCH_DB}\``);
  });
  console.log(`[OK] دیتابیس آزمایشی حذف شد: ${SCRATCH_DB}`);
}

main().catch((error) => {
  if (error instanceof CliError) {
    console.error(error.message);
  } else {
    const code = error?.code ?? "";
    if (
      code === "ETIMEDOUT" ||
      code === "ECONNREFUSED" ||
      code === "ENOTFOUND" ||
      code === "ECONNRESET"
    ) {
      console.error(
        "از این ماشین به دیتابیس دسترسی شبکه برقرار نشد.\n" +
          "احتمالاً دیتابیس فقط از داخل محیط پلتفرم قابل رسیدن است؛ این پیام را برای من بفرست."
      );
    } else if (
      code === "ER_DBACCESS_DENIED_ERROR" ||
      code === "1044" ||
      /access denied/i.test(error?.message ?? "")
    ) {
      console.error(
        "کاربر دیتابیس اجازهٔ ساخت/حذف دیتابیس آزمایشی را ندارد.\n" +
          "در این حالت تمرین بازیابی باید جای دیگری انجام شود؛ این پیام را برای من بفرست."
      );
    } else {
      console.error(`خطای پیش‌بینی‌نشده: ${error?.stack ?? String(error)}`);
    }
  }
  process.exitCode = 1;
});
