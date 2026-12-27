import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { loginUser } from "../api/authApi";
import { publicUrl } from "../staticSite";
import accounts from "./demoAccounts.json";
import { startDemo } from "./demoMode";
import { browserUsers } from "./demoStore";

// The full app, when it's hosted (VITE_FULL_APP_URL in the demo build)
const FULL_APP_URL = import.meta.env.VITE_FULL_APP_URL || "";

const NOTICES = {
  registered: "Account created. Sign in to continue.",
  passwordReset: "Your password has been reset. Sign in with your new password.",
  guestEnded: "Your guest account has ended, and its data was deleted."
};

// The public demo's sign-in: your own accounts, made in this browser, with a
// password; or a made-up sample person, or a guest account, without one
export default function DemoLogin() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const guest = accounts.find((account) => account.guest);
  const people = accounts.filter((account) => !account.guest);
  const [mine, setMine] = useState(browserUsers);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const notice = Object.keys(NOTICES).find((key) => state?.[key]);

  const open = (account) => {
    startDemo(account.id);
    navigate(account.role === "admin" ? "/dashboard/admin" : "/dashboard");
  };

  const signIn = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await loginUser({ identifier, password });
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || "Unable to sign in");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (user) => {
    if (!window.confirm(`Delete ${user.username} and everything in it from this browser? This can't be undone.`)) return;
    // Written out so normal builds leave the demo's accounts out
    const users = import.meta.env.VITE_STATIC_SITE === "true" ? await import("./demoUsers") : null;
    users?.removeBrowserAccount(user.id);
    setMine(browserUsers());
  };

  return (
    <main className="auth-page">
      <div className="auth-container">
        <img src={publicUrl("logo-icon.png")} alt="UltraUnityVerse logo" width="64" height="64" className="d-block mx-auto mb-3" />
        <h1>Try the demo</h1>
        {notice && <p className="auth-success" role="status">{NOTICES[notice]}</p>}
        <p className="auth-subtitle">
          Make your own account and build your portfolio, or look around as one of the sample people. Everything stays in this browser.
        </p>

        <div className="auth-card mb-3">
          <form onSubmit={signIn}>
            <label htmlFor="demo-identifier">Username or email</label>
            <input id="demo-identifier" value={identifier} onChange={(event) => setIdentifier(event.target.value)} autoComplete="username" required />
            <label htmlFor="demo-password">Password</label>
            <input id="demo-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required />
            <Link className="forgot-link" to="/forgot-password">Forgot your password?</Link>
            {error && <p className="auth-error" role="alert">{error}</p>}
            <button type="submit" className="primary-button" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
          </form>
          <p className="text-center small mt-3 mb-0">
            New here? <Link to="/signup">Create an account</Link>
          </p>
          {mine.length > 0 && (
            <div className="mt-3">
              <div className="small text-muted mb-1">Accounts in this browser</div>
              <ul className="list-unstyled small mb-0">
                {mine.map((user) => (
                  <li key={user.id} className="d-flex align-items-center justify-content-between gap-2 py-1">
                    <button type="button" className="text-button text-start" onClick={() => setIdentifier(user.username)}>
                      <i className="bi bi-person-circle me-1" aria-hidden="true" />{user.username} <span className="text-muted">({user.email})</span>
                    </button>
                    <button type="button" className="btn btn-sm btn-link text-danger p-0" onClick={() => remove(user)} aria-label={`Delete ${user.username}`}>
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="auth-divider">Or look around as a sample person</div>
        <div className="d-grid gap-2">
          {people.map((account) => (
            <button key={account.id} type="button" className="btn btn-outline-primary text-start d-flex align-items-center gap-3" onClick={() => open(account)}>
              <i className={`bi ${account.icon} fs-4`} aria-hidden="true" />
              <span>
                <strong className="d-block">{account.name}</strong>
                <small>{account.title}</small>
              </span>
            </button>
          ))}
        </div>
        <p className="guest-note">
          Made-up people with sample data, no password needed. To try password reset, use one's email, such as thessaly.varnhouse@example.com.
        </p>

        {guest && (
          <>
            <div className="auth-divider">Or try it without signing up</div>
            <button type="button" className="btn btn-primary w-100 text-start d-flex align-items-center gap-3" onClick={() => open(guest)}>
              <i className={`bi ${guest.icon} fs-4`} aria-hidden="true" />
              <span>
                <strong className="d-block">Continue as a guest</strong>
                <small>An empty account for a day; keep it any time</small>
              </span>
            </button>
          </>
        )}

        {FULL_APP_URL && (
          <p className="guest-note mt-4">
            <i className="bi bi-cloud-check me-1" aria-hidden="true" />
            Want an account on a real server, with uploads and emails? <a href={FULL_APP_URL}>Open the live app</a>.
          </p>
        )}
      </div>
    </main>
  );
}
