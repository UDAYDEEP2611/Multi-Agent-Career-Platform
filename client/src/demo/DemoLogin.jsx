import { Link, useLocation, useNavigate } from "react-router-dom";

import { publicUrl } from "../staticSite";
import accounts from "./demoAccounts.json";
import { startDemo } from "./demoMode";

// The public demo's sign-in: pick a made-up account, no password
export default function DemoLogin() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const guest = accounts.find((account) => account.guest);
  const people = accounts.filter((account) => !account.guest);

  const open = (account) => {
    startDemo(account.id);
    navigate(account.role === "admin" ? "/dashboard/admin" : "/dashboard");
  };

  return (
    <main className="auth-page">
      <div className="auth-container">
        <img src={publicUrl("logo-icon.png")} alt="UltraUnityVerse logo" width="64" height="64" className="d-block mx-auto mb-3" />
        <h1>Try the demo</h1>
        {state?.guestEnded && (
          <p className="auth-success" role="status">Your guest account has ended, and its data was deleted.</p>
        )}
        {state?.passwordReset && (
          <p className="auth-success" role="status">Your password has been reset. Demo accounts open without one: choose yours below.</p>
        )}
        <p className="auth-subtitle">
          Choose an account to look around. These are made-up people with sample data. You can edit anything, and your changes stay in this browser only.
        </p>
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
        <p className="text-center small mt-3 mb-0">
          <Link to="/forgot-password">Forgot password?</Link>{" "}
          <span className="text-muted">Try the reset flow with a demo account's email, such as thessaly.varnhouse@example.com.</span>
        </p>
        {guest && (
          <>
            <div className="auth-divider">Or start from scratch</div>
            <button type="button" className="btn btn-primary w-100 text-start d-flex align-items-center gap-3" onClick={() => open(guest)}>
              <i className={`bi ${guest.icon} fs-4`} aria-hidden="true" />
              <span>
                <strong className="d-block">Continue as a guest</strong>
                <small>An empty account for your own details</small>
              </span>
            </button>
            <p className="guest-note">
              It stays in this browser only, and it's deleted with everything in it after a day, or when you exit the demo.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
