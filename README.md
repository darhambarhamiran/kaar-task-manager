<div align="center">

<img src="client/public/kaar-mark.svg" alt="Kaar" width="72" height="72" />

# Kaar — مدیریت کارها

**یک وب‌اپ فارسی و راست‌چین برای ثبت کارها، تعیین اولویت و پیگیری وضعیت آن‌ها؛ ساده برای استفادهٔ روزانه، جدی در مهندسی و امنیت.**

[![CI](https://github.com/darhambarhamiran/kaar-task-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/darhambarhamiran/kaar-task-manager/actions/workflows/ci.yml)
[![E2E](https://github.com/darhambarhamiran/kaar-task-manager/actions/workflows/e2e.yml/badge.svg)](https://github.com/darhambarhamiran/kaar-task-manager/actions/workflows/e2e.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![License](https://img.shields.io/badge/license-MIT-green)

</div>

---

## امکانات

- ساخت، ویرایش جزئی، حذف و فیلتر کارها بر اساس وضعیت (انجام‌نشده / در حال انجام / انجام‌شده)
- اولویت کم/معمولی/زیاد، توضیح اختیاری و مهلت تقویمی فارسی بدون جابه‌جایی منطقهٔ زمانی
- **قفل خوش‌بینانه**: ویرایش هم‌زمان در دو تب یا دستگاه، به‌جای بازنویسی خاموش، خطای تعارض روشن می‌دهد
- ورود مستقل با ایمیل و گذرواژه (بدون وابستگی به پلتفرم خاص) + ورود OAuth پلتفرم Manus در پیش‌نمایش آن
- **بازیابی گذرواژه** با پیوند یک‌بارمصرف یک‌ساعته از طریق SMTP (اختیاری)
- رابط کاملاً فارسی و RTL با فونت وزیرمتن محلی

## پشتهٔ فنی

| لایه        | فناوری                                                                       |
| ----------- | ---------------------------------------------------------------------------- |
| رابط کاربری | React 19 · TypeScript · Vite · Tailwind CSS                                  |
| API         | Express · tRPC (قرارداد سرتاسری تایپ‌دار) · Zod                              |
| داده        | PostgreSQL (Neon) · Drizzle ORM · مهاجرت‌های بازبینی‌شدهٔ SQL                 |
| احراز هویت  | scrypt ناهمگام · JWT امضاشده در کوکی HttpOnly · ابطال سمت سرور               |
| کیفیت       | Vitest (سرور + کامپوننت) · ESLint · Prettier · E2E با Postgres واقعی         |
| زیرساخت     | Docker دومرحله‌ای · GitHub Actions · بکاپ رمزنگاری‌شدهٔ هفتگی + تمرین بازیابی |

## معماری

```mermaid
flowchart LR
    UI["React RTL UI<br/>features/auth · features/tasks"] -->|tRPC + Zod| API["Express API<br/>origin guard · rate limit"]
    API --> AUTH["احراز هویت<br/>scrypt · JWT · sessionVersion"]
    API --> SVC["سرویس کارها<br/>مالکیت + قفل خوش‌بینانه"]
    AUTH --> DB[("PostgreSQL / Neon<br/>Drizzle ORM")]
    SVC --> DB
    CI["GitHub Actions<br/>CI · E2E · بکاپ GPG"] -.-> DB
```

منطق مالکیت در سمت سرور اجرا می‌شود: هر پرس‌وجوی کار با شناسهٔ کاربر احرازشده محدود است و کلاینت نمی‌تواند مالک را تعیین کند.

## امنیت در یک نگاه

- گذرواژه‌ها با scrypt (N=32768) و نمک یکتا ذخیره می‌شوند؛ بررسی برای ایمیل ناشناخته هم انجام می‌شود تا زمان پاسخ، وجود حساب را لو ندهد.
- نشست‌ها ۳۰ روزه‌اند و خروج از حساب یا بازیابی گذرواژه، همهٔ توکن‌های قبلی را سمت سرور باطل می‌کند.
- توکن بازیابی گذرواژه فقط به‌شکل هش SHA-256 در دیتابیس می‌نشیند؛ پاسخ درخواست بازیابی همیشه یک پیام عمومی یکسان است.
- دفاع CSRF با کنترل مبدأ، محدودیت تلاش ورود، هدرهای CSP/HSTS و اعتماد مشروط به هدرهای forwarded پشت پراکسی معتمد (`TRUST_PROXY`).
- بکاپ خودکار فقط رمزنگاری‌شده با GPG نگهداری می‌شود و هر هفته بازیابی‌اش روی دیتابیس آزمایشی تمرین می‌شود.
- پاسخ `auth.me` هرگز هش گذرواژه یا فیلدهای داخلی نشست را برنمی‌گرداند.

## ساختار پروژه

```text
client/src/
  features/auth/     فرم ورود/ثبت‌نام/بازیابی + صفحهٔ ورود
  features/tasks/    فرم و ردیف کار + تایپ‌ها و برچسب‌ها
  pages/Home.tsx     هماهنگی صفحهٔ اصلی
server/
  routers.ts         قراردادهای tRPC
  tasks.ts           سرویس کارها (مالکیت، صفحه‌بندی، قفل خوش‌بینانه)
  taskSchemas.ts     اعتبارسنجی ورودی با Zod
  _core/             احراز هویت، کوکی، گارد مبدأ، ایمیل، OAuth پلتفرم
drizzle/             اسکیما و مهاجرت‌های SQL
docs/                بکاپ، بازیابی و E2E
```

## اجرا

پیش‌نیاز: Node 22 و pnpm 10 (`corepack enable`)

```sh
pnpm install
cp .env.example .env   # DATABASE_URL و MANUS_JWT_SECRET را پر کن
pnpm db:migrate        # اعمال مهاجرت‌ها (idempotent)
pnpm dev               # http://localhost:3000
```

در صفحهٔ ورود از بخش «یا با ایمیل» حساب بساز یا وارد شو. برای فعال‌شدن بازیابی گذرواژه، متغیرهای `SMTP_*` و `APP_ORIGIN` را هم در `.env` تنظیم کن (راهنما در `.env.example`).

| فرمان                       | کار                                                             |
| --------------------------- | --------------------------------------------------------------- |
| `pnpm check`                | بررسی TypeScript                                                |
| `pnpm lint`                 | ESLint                                                          |
| `pnpm test`                 | تست‌های سرور و کامپوننت (Vitest)                                |
| `pnpm e2e`                  | تست انتها‌به‌انتها روی دادهٔ آزمونی (سرور باید در حال اجرا باشد) |
| `pnpm build` / `pnpm start` | ساخت و اجرای production                                         |
| `pnpm db:migrate`           | اعمال مهاجرت‌های بازبینی‌شده                                    |

## استقرار و مهاجرت

ترتیب مهم است: **اول مهاجرت، بعد کد تازه** — به‌ویژه مهاجرت‌های `0002` (ابطال نشست) و `0003` (نسخهٔ کار و توکن بازیابی) که کد جدید به ستون‌هایشان نیاز دارد. برای تغییر schema: مهاجرت بساز و بازبینی کن (`pnpm exec drizzle-kit generate`)، روی دیتابیس آزمایشی امتحانش کن، سپس با `pnpm db:migrate` یا workflow دستی گیت‌هاب اعمالش کن. جزئیات بکاپ و بازیابی در [`docs/backup-automation.md`](docs/backup-automation.md) و [`docs/backup-restore.md`](docs/backup-restore.md) است.

## محدودیت‌های شناخته‌شده

- همکاری تیمی، اشتراک‌گذاری، یادآوری و همگام‌سازی آفلاین در نسخهٔ فعلی نیست.
- محدودیت تلاش ورود در حافظهٔ هر نمونه است؛ برای چند نمونهٔ هم‌زمان باید به ذخیرهٔ مشترک منتقل شود.
- این پیاده‌سازی جای بازبینی مستقل امنیتی پیش از انتشار عمومی گسترده را نمی‌گیرد.

اسناد تکمیلی: [`architecture.md`](architecture.md) · [`requirements.md`](requirements.md) · [`CHANGELOG.md`](CHANGELOG.md)

## مجوز

MIT
