import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { startGuest } from "../../api/authApi";

// "Continue as a guest" on the sign-in and sign-up pages: a temporary account
// with no password, deleted with everything in it after 6 hours or on sign-out
export default function GuestSignIn() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const start = async () => {
    setBusy(true);
    setError("");
    try {
      await startGuest();
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || "Unable to start a guest account. Please try again.");
      setBusy(false);
    }
  };

  return (
    <>
      <div className="auth-divider">Or try it first</div>
      <button type="button" className="secondary-button" onClick={start} disabled={busy}>
        <i className="bi bi-person-badge me-2" aria-hidden="true" />
        {busy ? "Starting..." : "Continue as a guest"}
      </button>
      <p className="guest-note">
        No sign-up needed. A guest account and everything in it is deleted after 6 hours, or when you sign out. You can keep it any time.
      </p>
      {error && <p className="auth-error text-center mt-2" role="alert">{error}</p>}
    </>
  );
}
