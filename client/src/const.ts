import { OAUTH_STATE_COOKIE, encodeOAuthState } from "@shared/const";

export { COOKIE_NAME, SESSION_TTL_MS } from "@shared/const";

// Start the Manus OAuth login. Call this from an event handler or effect at the
// moment you want to navigate, e.g. `onClick={() => startLogin()}`.
//
// It has SIDE EFFECTS — it mints a one-time nonce, writes the __Host- state
// cookie, and navigates immediately — so the cookie nonce always matches the
// `state` it sends. Do NOT call it during render (no `href={startLogin()}` /
// `loginUrl={...}`): each call overwrites the cookie, so a stray render-phase
// call would desync it from an in-flight login and the callback would reject
// it. It returns void by design, so there is no URL to stash across renders.
//
// Without `provider` the platform sign-in page lists the enabled providers.
// From the app's own buttons pass the provider. google, microsoft and github go
// through the app's server straight to that provider, with no platform page in
// between; manus opens the platform page for Manus sign-in. A failed or
// cancelled sign-in returns to `/?login_error=<reason>`: access_denied,
// provider_disabled, server_error or open_in_new_tab.
//
// The reason a sign-in just failed with, from the URL it returned to. While it
// is set, App shows it and nothing restarts the sign-in on its own.
// open_in_new_tab holds only inside a frame: the tab opened from the Preview
// keeps the reason in its URL, and there the sign-in works.
export const loginError = () => {
  const reason = new URLSearchParams(window.location.search).get("login_error");
  return reason === "open_in_new_tab" && window.self === window.top
    ? null
    : reason;
};

const LOGIN_ERROR_MESSAGES: Record<string, string> = {
  access_denied: "ورود لغو شد.",
  provider_disabled: "این روش ورود در این برنامه فعال نیست.",
  server_error: "ورود انجام نشد. دوباره تلاش کن.",
  open_in_new_tab:
    "این ورود داخل پیش‌نمایش باز نمی‌شود. پیش‌نمایش را در تب جدید باز کن و آن‌جا وارد شو.",
};

// What to tell the visitor about that reason, or null when no sign-in failed.
// Use it wherever the application shows the failure itself.
export const loginErrorMessage = () => {
  const reason = loginError();
  return reason
    ? LOGIN_ERROR_MESSAGES[
        Object.hasOwn(LOGIN_ERROR_MESSAGES, reason) ? reason : "server_error"
      ]
    : null;
};

// Persian text for a failed API call: known error codes get a clear sentence,
// unexpected ones keep the server's own (already user-safe) message.
export const apiErrorMessage = (error: unknown, fallback: string): string => {
  const candidate = error as
    { message?: unknown; data?: { code?: unknown } } | null | undefined;
  const code =
    typeof candidate?.data?.code === "string" ? candidate.data.code : undefined;
  if (code === "UNAUTHORIZED") return "ابتدا وارد حساب شو.";
  if (code === "SERVICE_UNAVAILABLE")
    return "سرویس فعلاً در دسترس نیست. کمی بعد دوباره تلاش کن.";
  if (code === "INTERNAL_SERVER_ERROR")
    return "یک خطای غیرمنتظره پیش آمد. دوباره تلاش کن.";
  const message =
    typeof candidate?.message === "string" ? candidate.message : undefined;
  return message && message.trim().length > 0 ? message : fallback;
};

// Google, Microsoft and GitHub refuse to show their sign-in page inside a
// frame, which is what the embedded Preview is, and a tab opened from that
// frame cannot reach the Preview either. So in a frame these sign-ins do not
// start: the page returns with open_in_new_tab, which asks for a new tab.
export const startLogin = (
  provider?: "manus" | "google" | "microsoft" | "github"
) => {
  if (
    provider === "google" ||
    provider === "microsoft" ||
    provider === "github"
  ) {
    window.location.href =
      window.self === window.top
        ? `/api/oauth/start?provider=${provider}`
        : "/?login_error=open_in_new_tab";
    return;
  }
  const oauthPortalUrl = window.__MANUS_CONFIG__?.oauthPortalUrl;
  const appId = window.__MANUS_CONFIG__?.projectId;
  if (!oauthPortalUrl || !appId)
    throw new Error("Manus login is not configured");
  const redirectUri = `${window.location.origin}/api/oauth/callback`;

  const nonce = crypto.randomUUID();
  document.cookie = `${OAUTH_STATE_COOKIE}=${nonce}; Path=/; Max-Age=1800; SameSite=None; Secure`;
  const state = encodeOAuthState({ redirectUri, nonce });

  const url = new URL(`${oauthPortalUrl}/app-auth`);
  url.searchParams.set("appId", appId);
  url.searchParams.set("redirectUri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("responseType", "code");
  if (provider) url.searchParams.set("provider", provider);

  window.location.href = url.toString();
};
