import { useState } from "react";
import { Link } from "react-router-dom";
import { requestPasswordReset } from "../../api/authApi";
import { publicUrl } from "../../staticSite";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState("");
  // The demo can't send email: it shows the one the server would send
  const [demoEmail, setDemoEmail] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const { data } = await requestPasswordReset(email);
      setSent(data.message);
      setDemoEmail(data.demoEmail || null);
    } catch (err) {
      setError(
        err.response?.data?.message ||
        "Unable to send the reset email. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-page">
      <div className="auth-container">
        <img src={publicUrl("logo-icon.png")} alt="UltraUnityVerse logo" width="64" height="64" className="d-block mx-auto mb-3" />
        <h1>Forgot password?</h1>

        <p className="auth-subtitle">
          Remembered it?{" "}
          <Link to="/login">Sign in</Link>
        </p>

        <div className="auth-card">
          {sent ? (
            <div className="auth-message">
              <i className="bi bi-envelope-check text-primary" aria-hidden="true" />
              <p>{sent}</p>
              <p className="text-muted small mb-4">The link expires in 60 minutes.</p>
              {demoEmail && (
                <div className="demo-inbox text-start mb-4">
                  <p className="small text-muted mb-2">
                    <i className="bi bi-inbox me-1" aria-hidden="true" />
                    Demo inbox: the demo can't send email, so here's the one that was sent.
                  </p>
                  <div className="small"><strong>To:</strong> {demoEmail.to}</div>
                  <div className="small mb-2"><strong>Subject:</strong> {demoEmail.subject}</div>
                  <p className="small mb-1">{demoEmail.greeting}</p>
                  <p className="small mb-2">{demoEmail.intro}</p>
                  <Link className="primary-button d-inline-block mb-2" to={demoEmail.path}>Reset password</Link>
                  <p className="small text-muted mb-0">{demoEmail.outro}</p>
                </div>
              )}
              <button type="button" className="text-button mx-auto" onClick={() => { setSent(""); setDemoEmail(null); }}>
                Use a different email
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit}>
              <p className="small text-muted">
                Enter the email address for your account and we'll send you a link to reset your password.
              </p>

              <label htmlFor="reset-email">Email address</label>
              <input
                id="reset-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />

              {error && (
                <p className="auth-error" role="alert">
                  {error}
                </p>
              )}

              <button
                type="submit"
                className="primary-button"
                disabled={loading}
              >
                {loading ? "Sending..." : "Send reset link"}
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
