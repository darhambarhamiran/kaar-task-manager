import { Check, CircleAlert, LoaderCircle } from "lucide-react";
import { FormEvent, useState } from "react";

export function LocalAuthForm() {
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const endpoint =
        mode === "register"
          ? "/api/auth/register"
          : mode === "forgot"
            ? "/api/auth/forgot-password"
            : "/api/auth/login";
      const body =
        mode === "register"
          ? { email, password, name: name.trim() || undefined }
          : mode === "forgot"
            ? { email }
            : { email, password };
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (!response.ok) {
        setError(
          typeof data.error === "string"
            ? data.error
            : "انجام نشد. دوباره تلاش کن."
        );
        return;
      }
      if (mode === "forgot") {
        setNotice(
          typeof data.message === "string"
            ? data.message
            : "اگر حسابی با این ایمیل باشد، پیوند بازیابی برایش فرستاده شد."
        );
        return;
      }
      // Session cookie is set; a full reload rebuilds the app around it.
      window.location.href = "/";
    } catch {
      setError("ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="local-auth-form" onSubmit={submit}>
      {mode === "register" && (
        <>
          <label className="field-label" htmlFor="local-name">
            نام <small>اختیاری</small>
          </label>
          <input
            id="local-name"
            className="form-control"
            autoComplete="name"
            maxLength={100}
            value={name}
            onChange={event => setName(event.target.value)}
            placeholder="مثلاً: رویا"
          />
        </>
      )}
      <label className="field-label" htmlFor="local-email">
        ایمیل
      </label>
      <input
        id="local-email"
        className="form-control"
        type="email"
        dir="ltr"
        required
        autoComplete="email"
        maxLength={320}
        value={email}
        onChange={event => setEmail(event.target.value)}
        placeholder="you@example.com"
      />
      {mode !== "forgot" && (
        <>
          <label className="field-label" htmlFor="local-password">
            گذرواژه
          </label>
          <input
            id="local-password"
            className="form-control"
            type="password"
            dir="ltr"
            required
            minLength={8}
            maxLength={200}
            autoComplete={
              mode === "register" ? "new-password" : "current-password"
            }
            value={password}
            onChange={event => setPassword(event.target.value)}
            placeholder="دست‌کم ۸ نویسه"
          />
        </>
      )}
      {notice && (
        <div className="login-error" role="status">
          <Check size={16} />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="login-error" role="alert">
          <CircleAlert size={16} />
          <span>{error}</span>
        </div>
      )}
      <button
        type="submit"
        className="primary-button local-auth-submit"
        disabled={
          busy || !email.trim() || (mode !== "forgot" && password.length < 8)
        }
      >
        {busy ? (
          <LoaderCircle className="spin" size={16} />
        ) : (
          <Check size={16} />
        )}
        <span>
          {mode === "register"
            ? "ساخت حساب و ورود"
            : mode === "forgot"
              ? "فرستادن پیوند بازیابی"
              : "ورود"}
        </span>
      </button>
      {mode === "login" && (
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setMode("forgot");
            setError(null);
            setNotice(null);
          }}
        >
          گذرواژه‌ام را فراموش کرده‌ام
        </button>
      )}
      <button
        type="button"
        className="text-button"
        onClick={() => {
          setMode(mode === "login" ? "register" : "login");
          setError(null);
          setNotice(null);
        }}
      >
        {mode === "login"
          ? "حساب ندارم؛ ساخت حساب تازه"
          : "حساب دارم؛ برگرد به ورود"}
      </button>
    </form>
  );
}
