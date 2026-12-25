import { startLogin } from "@/const";
import { todayDate } from "@/features/tasks/taskTypes";
import { Check, ChevronDown, CircleAlert, Sparkles } from "lucide-react";
import { useState } from "react";
import { LocalAuthForm } from "./LocalAuthForm";

export function LoginPage({
  onRetry,
  authError,
}: {
  onRetry?: () => void;
  authError?: boolean;
}) {
  const [manusHint, setManusHint] = useState(false);
  return (
    <main className="login-page" dir="rtl">
      <header className="site-header login-header">
        <a className="brand-lockup" href="/" aria-label="Kaar، صفحهٔ اصلی">
          <img src="/kaar-mark.svg" alt="" width="38" height="38" />
          <span>Kaar</span>
        </a>
        <span className="header-note">دفتر سادهٔ کارهای روزانه</span>
      </header>
      <section className="login-content">
        <div className="login-copy">
          <span className="eyebrow">
            <Sparkles size={15} /> کمی نظم، کمی آرامش
          </span>
          <h1>
            کارها را از ذهنت بیرون بیاور؛
            <br />
            <em>جایشان اینجاست.</em>
          </h1>
          <p className="login-lede">
            یک جای خلوت برای نوشتن کارها، تعیین اولویت و دیدن قدم بعدی. کارهایت
            به حساب خودت وصل می‌مانند و از دستگاه‌های مختلف در دسترس‌اند.
          </p>
          {authError ? (
            <div className="login-error" role="alert">
              <CircleAlert size={18} />
              <span>اتصال به حساب برقرار نشد. دوباره تلاش کن.</span>
              <button className="text-button" onClick={onRetry}>
                تلاش دوباره
              </button>
            </div>
          ) : (
            <>
              <button
                className="primary-button login-button"
                onClick={() => {
                  // startLogin throws when Manus login is not configured here
                  // (standalone runs); the email form below always works.
                  try {
                    startLogin("manus");
                  } catch {
                    setManusHint(true);
                  }
                }}
              >
                <span>ورود با حساب Manus</span>
                <ChevronDown size={17} className="login-arrow" />
              </button>
              {manusHint && (
                <p className="login-footnote">
                  ورود با Manus در این محیط تنظیم نشده است؛ با ایمیل و گذرواژه
                  وارد شو.
                </p>
              )}
            </>
          )}
          <div className="local-auth">
            <div className="local-divider">
              <span>یا با ایمیل</span>
            </div>
            <LocalAuthForm />
          </div>
          <p className="login-footnote">
            با ورود ایمیلی، گذرواژه‌ات به‌شکل رمزنگاری‌شده ذخیره می‌شود و فقط
            برای همین ورود استفاده می‌شود.
          </p>
        </div>
        <div className="login-note" aria-hidden="true">
          <div className="note-tape" />
          <div className="note-topline">
            <span>Kaar / دفتر امروز</span>
            <span className="note-date">{todayDate.format(new Date())}</span>
          </div>
          <div className="note-rule">
            <span className="note-check">
              <Check size={14} />
            </span>
            <span className="note-line strong-line" />
          </div>
          <div className="note-rule">
            <span className="note-check empty-check" />
            <span className="note-line medium-line" />
          </div>
          <div className="note-rule">
            <span className="note-check empty-check" />
            <span className="note-line short-line" />
          </div>
          <div className="note-footer">
            <span className="note-dot" /> یک قدم در هر بار
          </div>
        </div>
      </section>
      <footer className="login-footer">
        ساخته شده برای کارهای روزمره؛ نه شلوغ‌کردن روز.
      </footer>
    </main>
  );
}
