import { useEffect, useState, type FormEvent } from "react";
import { useTheme } from "../hooks/useTheme";
import { AtsLogo } from "../components/common/AtsLogo";
import { SignInError } from "../auth/auth";

interface Props {
  onSignIn: (username: string, password: string) => Promise<void>;
}

/** Server route that starts the Frappe SSO round-trip (see server/api.mjs). */
const SSO_URL = "/api/auth/frappe/login";

/**
 * Set just before the automatic redirect to Frappe. Because it lives in
 * sessionStorage it only lasts for this tab: a fresh visit (new tab, Frappe
 * desk shortcut) signs in automatically, but after Sign out — or if Frappe
 * refused the user — this tab shows the form instead of looping straight back.
 */
const SSO_TRIED_KEY = "ats_sso_tried";

function ssoAlreadyTried(): boolean {
  try {
    return sessionStorage.getItem(SSO_TRIED_KEY) === "1";
  } catch {
    return true; // storage blocked: never auto-redirect, the button still works
  }
}

function markSsoTried() {
  try {
    sessionStorage.setItem(SSO_TRIED_KEY, "1");
  } catch {
    // ignore
  }
}

export function LoginPage({ onSignIn }: Props) {
  // Mounting the hook here keeps the stored theme applied before the shell
  // (and its toggle) exists.
  const { theme, toggleTheme } = useTheme();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // ?manual=1 always shows the password form (backup sign-in).
  const [redirecting, setRedirecting] = useState(() => {
    const manual = new URLSearchParams(window.location.search).has("manual");
    return !manual && !ssoAlreadyTried();
  });

  useEffect(() => {
    if (!redirecting) return;
    markSsoTried();
    window.location.replace(SSO_URL);
  }, [redirecting]);

  function signInWithFrappe() {
    markSsoTried();
    setRedirecting(true);
    window.location.assign(SSO_URL);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      // Resolves only on success; the shell swaps in and this form unmounts,
      // so `busy` is deliberately left on in that case.
      await onSignIn(username, password);
    } catch (err) {
      // The server decides the wording for a refused sign-in — one generic
      // message that never says which of the two fields was wrong. Anything
      // else is the request itself failing.
      setError(
        err instanceof SignInError
          ? err.message
          : "Could not reach the sign-in server. Please try again.",
      );
      setPassword("");
      setBusy(false);
    }
  }

  if (redirecting) {
    return (
      <div className="login-screen">
        <div className="login-layout load-in">
          <div className="card login-card">
            <div className="login-brand">
              <AtsLogo size={34} className="login-logo" />
              <div className="brand">
                <span className="brand-mark">ATS Synthetic</span>
                <span className="brand-sub">HRMS DASHBOARD</span>
              </div>
            </div>
            <div className="login-card-head">
              <h1 className="login-title">Signing you in…</h1>
              <p className="login-subtitle">Frappe HRMS se login check ho raha hai.</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="login-screen">
      <button
        type="button"
        className="login-theme-toggle"
        onClick={toggleTheme}
        aria-label="Toggle dark mode"
      >
        {theme === "dark" ? "Dark" : "Light"}
      </button>

      <div className="login-layout load-in">
        <form className="card login-card" onSubmit={handleSubmit} noValidate>
          <div className="login-brand">
            <AtsLogo size={34} className="login-logo" />
            <div className="brand">
              <span className="brand-mark">ATS Synthetic</span>
              <span className="brand-sub">HRMS DASHBOARD</span>
            </div>
          </div>

          <div className="login-card-head">
            <h1 className="login-title">Sign in</h1>
            <p className="login-subtitle">Sign in to continue.</p>
          </div>

          <button type="button" className="login-submit" onClick={signInWithFrappe}>
            Sign in with Frappe HRMS
          </button>

          <p
            className="login-subtitle"
            style={{ textAlign: "center", margin: "4px 0", opacity: 0.7 }}
          >
            or use a password
          </p>

          <label className="login-field">
            <span className="card-label">USERNAME</span>
            <input
              type="text"
              name="username"
              autoComplete="username"
              autoCapitalize="characters"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>

          <label className="login-field">
            <span className="card-label">PASSWORD</span>
            <span className="login-password">
              <input
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="login-reveal"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </span>
          </label>

          <p className="login-error" role="alert" aria-live="polite">
            {error}
          </p>

          <button
            type="submit"
            className="login-submit"
            disabled={busy || !username || !password}
          >
            {busy ? "Checking…" : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}