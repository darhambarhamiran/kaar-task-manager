import nodemailer from "nodemailer";

/**
 * Optional SMTP mailer, used only for password-reset links.
 *
 * Kaar runs fine without it (standalone/local use): when SMTP is not
 * configured, password recovery simply cannot send mail and the forgot
 * endpoint still answers generically. Configure SMTP_HOST, SMTP_PORT,
 * SMTP_USER, SMTP_PASS, SMTP_FROM and APP_ORIGIN to enable it.
 * Reset links/tokens are never logged.
 */
export function isMailerConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST && process.env.SMTP_FROM && process.env.APP_ORIGIN
  );
}

export async function sendPasswordResetEmail(
  to: string,
  resetUrl: string
): Promise<boolean> {
  if (!isMailerConfigured()) return false;
  const port = Number(process.env.SMTP_PORT || "587");
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth:
      process.env.SMTP_USER && process.env.SMTP_PASS
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
  });
  await transport.sendMail({
    from: process.env.SMTP_FROM,
    to,
    subject: "بازیابی گذرواژهٔ Kaar",
    text: [
      "برای ساخت گذرواژهٔ تازه روی پیوند زیر بزن. این پیوند یک ساعت اعتبار دارد و فقط یک بار کار می‌کند:",
      "",
      resetUrl,
      "",
      "اگر تو درخواست بازیابی نداده‌ای، این ایمیل را نادیده بگیر؛ گذرواژه‌ات عوض نشده است.",
    ].join("\n"),
  });
  return true;
}
