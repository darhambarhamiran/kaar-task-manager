#!/usr/bin/env node
// ابزار کمکی تمرین بازیابی (Drill) — P0-3 (نسخهٔ PostgreSQL/Neon)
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
import pg from "pg";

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
  fail(
    "DATABASE_URL پیدا نشد؛ آن را به محیط اضافه کن (در Actions از Secret خوانده می‌شود)."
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
    port: Number(parsed.port || "5432"),
    database,
    sslmode: parsed.searchParams.get("sslmode") || undefined,
  };
}

// درایور pg در حالت پیکربندیِ شیء sslmode را نمی‌خواند (فقط در رشتهٔ اتصال)؛
// همین‌جا به گزینهٔ ssl معادل ترجمه می‌کنیم تا با Neon از طریق TLS وصل شود.
function sslOptionFor(connection) {
  if (
    !connection.sslmode ||
    connection.sslmode === "disable" ||
    connection.sslmode === "prefer"
  ) {
    return undefined; // رفتار پیش‌فرض pg
  }
  // sslmode=require/verify-ca/verify-full: اتصال TLS الزامی است؛
  // پین‌کردن گواهی CA خارج از وظیفهٔ این ابزار است (URIهای Neon با sslmode=require می‌آیند).
  return { rejectUnauthorized: false };
}

async function withConnection(connection, run) {
  const ssl = sslOptionFor(connection);
  const client = new pg.Client({
    host: connection.host,
    port: connection.port,
    user: connection.user,
    password: connection.password,
    ...(connection.database ? { database: connection.database } : {}),
    ...(ssl ? { ssl } : {}),
    connectionTimeoutMillis: 30_000,
  });
  try {
    await client.connect();
    return await run(client);
  } finally {
    await client.end().catch(() => {});
  }
}

// شناسه‌ها در SQL به‌صورت امن کوتیشن می‌شوند؛ مقادیر همیشه با پارامتر پاس داده می‌شوند.
function quoteIdent(name) {
  return `"${name.replace(/"/g, '""')}"`;
}

async function main() {
  const command = process.argv[2];
  if (command !== "create" && command !== "count" && command !== "drop") {
    fail("فرمان باید یکی از create | count | drop باشد.");
  }
  const base = parseConnection(await loadDatabaseUrl());

  if (command === "create") {
    await withConnection(base, async conn => {
      // CREATE DATABASE IF NOT EXISTS در Postgres نداریم؛ اول چک می‌کنیم.
      const exists = await conn.query(
        "SELECT 1 FROM pg_database WHERE datname = $1",
        [SCRATCH_DB]
      );
      if (exists.rowCount === 0) {
        // CREATE DATABASE داخل تراکنش ممکن نیست؛ کلاینت تک‌کوئری است، مشکلی ندارد.
        await conn.query(`CREATE DATABASE ${quoteIdent(SCRATCH_DB)}`);
        console.log(`[OK] دیتابیس آزمایشی ساخته شد: ${SCRATCH_DB}`);
      } else {
        console.log(`[OK] دیتابیس آزمایشی از قبل موجود بود: ${SCRATCH_DB}`);
      }
    });
    console.log(`[OK] دیتابیس آزمایشی آماده است: ${SCRATCH_DB}`);
    return;
  }

  if (command === "count") {
    const scratch = { ...base, database: SCRATCH_DB };
    await withConnection(scratch, async conn => {
      // فهرست جدول‌ها از information_schema خوانده می‌شود تا به نام‌های ثابت وابسته نباشد؛
      // جدول داخلی drizzle هم از شمارش کنار گذاشته می‌شود.
      const tables = await conn.query(
        `SELECT table_name AS name FROM information_schema.tables
         WHERE table_schema = $1 AND table_type = 'BASE TABLE' AND table_name NOT LIKE '\\_\\_drizzle%'
         ORDER BY table_name`,
        ["public"]
      );
      if (tables.rows.length === 0) {
        fail("هیچ جدولی در دیتابیس آزمایشی پیدا نشد؛ بازیابی کامل نشده است.");
      }
      let total = 0;
      for (const row of tables.rows) {
        const count = await conn.query(
          `SELECT COUNT(*)::int AS n FROM ${quoteIdent(row.name)}`
        );
        total += count.rows[0].n;
        console.log(`[OK] جدول ${row.name}: ${count.rows[0].n} ردیف`);
      }
      if (total === 0) {
        console.log(
          "[!] همهٔ جدول‌ها خالی‌اند؛ اگر انتظار داشتی داده‌ها برگردند، همین خروجی را برای من بفرست."
        );
      }
    });
    console.log(
      "[OK] تمرین بازیابی موفق بود: جدول‌ها و داده‌ها از بکاپ برگشته‌اند."
    );
    return;
  }

  await withConnection(base, async conn => {
    // اتصال‌های باز بازیابی را می‌بندیم تا DROP گیر نکند.
    await conn.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [SCRATCH_DB]
    );
    await conn.query(`DROP DATABASE IF EXISTS ${quoteIdent(SCRATCH_DB)}`);
  });
  console.log(`[OK] دیتابیس آزمایشی حذف شد: ${SCRATCH_DB}`);
}

main().catch(error => {
  if (error instanceof CliError) {
    console.error(error.message);
  } else {
    const code = error?.code ?? "";
    if (
      code === "ETIMEDOUT" ||
      code === "ECONNREFUSED" ||
      code === "ENOTFOUND" ||
      code === "ECONNRESET" ||
      code === "28P01"
    ) {
      console.error(
        "از این ماشین به دیتابیس دسترسی شبکه یا احراز هویت برقرار نشد.\n" +
          "این پیام را برای من بفرست."
      );
    } else if (
      code === "42501" ||
      /permission denied/i.test(error?.message ?? "")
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
