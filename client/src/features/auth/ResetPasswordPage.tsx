import { Check, CircleAlert, LoaderCircle } from "lucide-react";
import { FormEvent, useState } from "react";

export function ResetPasswordPage() {
  const token = new URLSearchParams(window.location.search).get("token") ?? "";
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    token ? null : "پیوند بازیابی ناقص است؛ از صفحهٔ ورود دوباره درخواست بده."
  );
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !token) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setError(
          typeof data.error === "string"
            ? data.error
            : "بازیابی انجام نشد. دوباره تلاش کن."
        );
        return;
      }
      setDone(true);
    } catch {
      setError("ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page" dir="rtl">
      <section className="login-content">
        <div className="login-copy">
          <h1>گذرواژهٔ تازه</h1>
          {done ? (
            <>
              <p className="login-lede">
                گذرواژه عوض شد و همهٔ نشست‌های قبلی باطل شدند.
              </p>
              <a className="primary-button login-button" href="/">
                برگشت به ورود
              </a>
            </>
          ) : (
            <form className="local-auth-form" onSubmit={submit}>
              <label className="field-label" htmlFor="reset-password">
                گذرواژهٔ تازه
              </label>
              <input
                id="reset-password"
                className="form-control"
                type="password"
                dir="ltr"
                required
                minLength={8}
                maxLength={200}
                autoComplete="new-password"
                value={password}
                onChange={event => setPassword(event.target.value)}
                placeholder="دست‌کم ۸ نویسه"
              />
              {error && (
                <div className="login-error" role="alert">
                  <CircleAlert size={16} />
                  <span>{error}</span>
                </div>
              )}
              <button
                type="submit"
                className="primary-button local-auth-submit"
                disabled={busy || !token || password.length < 8}
              >
                {busy ? (
                  <LoaderCircle className="spin" size={16} />
                ) : (
                  <Check size={16} />
                )}
                <span>ثبت گذرواژهٔ تازه</span>
              </button>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
