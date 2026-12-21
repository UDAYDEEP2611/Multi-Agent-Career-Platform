import { useEffect, useState } from "react";
import { Alert, Button, Form, Modal, Spinner } from "react-bootstrap";
import { useNavigate } from "react-router-dom";

import { keepGuest } from "../../api/authApi";
import { STATIC_SITE } from "../../staticSite";

const EMPTY = { username: "", email: "", password: "", confirmPassword: "" };

const timeLeft = (ms) => {
  const minutes = Math.max(0, Math.ceil(ms / 60000));
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  return `${hours} hour${hours === 1 ? "" : "s"} ${minutes % 60} min`;
};

// Turns the guest account into a regular one, keeping everything in it
function KeepAccountModal({ onKept, onClose }) {
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const field = (name) => ({
    value: form[name],
    onChange: (event) => setForm({ ...form, [name]: event.target.value })
  });

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const { data } = await keepGuest(form);
      onKept(data.user);
    } catch (err) {
      setError(err.response?.data?.message || "Your account couldn't be saved. Please try again.");
      setSaving(false);
    }
  };

  return (
    <Modal show onHide={onClose} centered aria-labelledby="keep-account-title">
      <Form onSubmit={save}>
        <Modal.Header closeButton>
          <Modal.Title id="keep-account-title" as="h2" className="h5">
            <i className="bi bi-person-check me-2" aria-hidden="true" />Keep this account
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="small text-muted">
            Everything you've added stays. From then on, sign in with your username or email and this password.
          </p>
          {error && <Alert variant="danger" className="py-2 small">{error}</Alert>}
          <Form.Group className="mb-3" controlId="keep-username">
            <Form.Label className="small fw-semibold">Username</Form.Label>
            <Form.Control {...field("username")} autoComplete="username" required />
            <Form.Text>3-30 letters, numbers or underscores</Form.Text>
          </Form.Group>
          <Form.Group className="mb-3" controlId="keep-email">
            <Form.Label className="small fw-semibold">Email address</Form.Label>
            <Form.Control type="email" {...field("email")} autoComplete="email" required />
          </Form.Group>
          <Form.Group className="mb-3" controlId="keep-password">
            <Form.Label className="small fw-semibold">Password</Form.Label>
            <Form.Control type="password" {...field("password")} autoComplete="new-password" minLength={12} maxLength={72} required />
            <Form.Text>12-72 characters</Form.Text>
          </Form.Group>
          <Form.Group controlId="keep-confirm">
            <Form.Label className="small fw-semibold">Confirm password</Form.Label>
            <Form.Control type="password" {...field("confirmPassword")} autoComplete="new-password" required />
          </Form.Group>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" disabled={saving}>
            {saving ? <Spinner size="sm" className="me-1" /> : <i className="bi bi-check2 me-1" aria-hidden="true" />}Keep my account
          </Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}

// Shown across the dashboard while signed in as a guest: how long is left,
// and a way to keep the account. When the time is up, back to sign-in.
export default function GuestBanner({ user }) {
  const navigate = useNavigate();
  const [now, setNow] = useState(() => Date.now());
  const [keeping, setKeeping] = useState(false);
  const [kept, setKept] = useState(null);
  const ends = new Date(user.expiresAt).getTime();
  const left = ends - now;

  useEffect(() => {
    if (kept) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [kept]);

  useEffect(() => {
    if (!kept && left <= 0) navigate("/login", { replace: true, state: { guestEnded: true } });
  }, [kept, left, navigate]);

  if (kept) {
    return (
      <Alert variant="success" dismissible onClose={() => setKept(false)} className="mb-3">
        <i className="bi bi-check-circle me-2" aria-hidden="true" />
        Your account is saved as <strong>{kept.username}</strong>. Sign in with it or <strong>{kept.email}</strong> from now on.
      </Alert>
    );
  }
  // The demo's own banner already says it, with Start over and Exit
  if (kept === false || STATIC_SITE) return null;

  return (
    <>
      <Alert variant="warning" className="mb-3 d-flex flex-wrap align-items-center justify-content-between gap-2 py-2">
        <span>
          <i className="bi bi-hourglass-split me-2" aria-hidden="true" />
          <strong>Guest account.</strong> It's deleted with everything in it in{" "}
          <strong>{timeLeft(left)}</strong>, or when you sign out.
        </span>
        <Button size="sm" variant="primary" onClick={() => setKeeping(true)}>
          <i className="bi bi-person-check me-1" aria-hidden="true" />Keep this account
        </Button>
      </Alert>
      {keeping && (
        <KeepAccountModal
          onClose={() => setKeeping(false)}
          onKept={(saved) => {
            setKeeping(false);
            setKept(saved);
          }}
        />
      )}
    </>
  );
}
