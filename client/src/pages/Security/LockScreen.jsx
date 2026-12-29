import { useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Button, Card, Form } from "react-bootstrap";

import { unlockPages } from "../../api/accountApi";
import GoogleButton from "../Auth/GoogleButton";
import { useGoogleClientId } from "../Auth/useGoogleClientId";
import PinInput from "./PinInput";
import "./security.css";

// The lock screen of a locked page (Activity Log, Agent Memory, Knowledge
// Docs, MCP Access): the account password (or the connected Google account),
// then the 4-digit PIN. The first time, the PIN is created here. A demo
// sample account has no password, so it asks for the PIN alone.
// lock: GET /api/account/lock's reply. onUnlocked(unlockedUntil)
export default function LockScreen({ lock, title, description, onUnlocked }) {
  const clientId = useGoogleClientId();
  const pinLength = lock.pinLength || 4;
  const passwordStep = lock.passwordStep !== false;
  const [hasPin, setHasPin] = useState(Boolean(lock.hasPin));
  const [password, setPassword] = useState("");
  const [credential, setCredential] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const showGoogle = passwordStep && lock.hasGoogle && Boolean(clientId);
  const showPassword = passwordStep && lock.hasPassword;
  const blocked = lock.pinLockedMinutes > 0;
  const cannotConfirm = passwordStep && !lock.hasPassword && !showGoogle;

  const send = async (googleCredential = credential) => {
    if (pin.length !== pinLength) {
      setError(`Enter ${hasPin ? "your" : "a"} ${pinLength}-digit PIN`);
      return;
    }
    if (!hasPin && pin !== confirmPin) {
      setError("The two PINs don't match");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const identity = googleCredential ? { credential: googleCredential } : showPassword ? { password } : {};
      const { data } = await unlockPages({ ...identity, ...(hasPin ? { pin } : { newPin: pin }) });
      onUnlocked(data.unlockedUntil);
    } catch (err) {
      const reply = err.response?.data || {};
      // The server has no PIN for this account yet: create one
      if (reply.needsPin && hasPin) {
        setHasPin(false);
        setPin("");
      }
      setError(reply.message || "Unable to unlock");
      setPin("");
      setConfirmPin("");
      // A Google confirmation is only good for a few minutes; a wrong PIN asks for it again
      if (err.response?.status !== 400) setCredential("");
      if (err.response?.status === 401 && reply.message === "Incorrect password") setPassword("");
    } finally {
      setBusy(false);
    }
  };

  const submit = (event) => {
    event.preventDefault();
    send();
  };

  // Google confirms who it is; the PIN finishes it
  const confirmWithGoogle = (googleCredential) => {
    setCredential(googleCredential);
    setError("");
    if (pin.length === pinLength && (hasPin || pin === confirmPin)) send(googleCredential);
  };

  const step1Done = Boolean(credential) || (showPassword && password.length > 0) || !passwordStep;

  return (
    <Card className="border-0 shadow-sm mx-auto" style={{ maxWidth: 460 }}>
      <Card.Body className="p-4 p-md-5">
        <div className="text-center">
          <div className="rounded-circle bg-primary-subtle text-primary d-inline-flex align-items-center justify-content-center mb-3" style={{ width: 72, height: 72 }}>
            <i className="bi bi-shield-lock-fill fs-2" aria-hidden="true" />
          </div>
          <h5 className="fw-semibold mb-2">{title} is locked</h5>
          <p className="text-secondary small mb-3">
            {description} {passwordStep ? "Confirm it's you with your password and PIN" : "Enter your PIN"} to open your locked pages for {lock.unlockMinutes || 10} minutes.
          </p>
          {passwordStep && (
            <div className="uuv-secure-steps" aria-hidden="true">
              <span className={step1Done ? "done" : ""}>1 · {showPassword ? "Password" : "Google"}</span>
              <span>2 · {hasPin ? "PIN" : "Create a PIN"}</span>
            </div>
          )}
        </div>

        {error && <Alert variant="danger" className="small">{error}</Alert>}
        {blocked && (
          <Alert variant="warning" className="small">
            Too many wrong PINs. Try again in {lock.pinLockedMinutes} minute{lock.pinLockedMinutes === 1 ? "" : "s"}{passwordStep ? ", or reset your password by email to set a new PIN" : ""}.
          </Alert>
        )}
        {cannotConfirm && (
          <Alert variant="warning" className="small mb-0">
            Google sign-in isn't available right now. Set a password from your account menu to open your locked pages.
          </Alert>
        )}

        {!cannotConfirm && (
          <Form onSubmit={submit}>
            {showGoogle && (
              <div className="mb-3">
                {credential
                  ? <Alert variant="success" className="small py-2 mb-0"><i className="bi bi-check-circle me-1" aria-hidden="true" />Google confirmed it's you. Now enter your PIN.</Alert>
                  : <GoogleButton clientId={clientId} text="continue_with" onCredential={confirmWithGoogle} onError={setError} />}
                {showPassword && !credential && <div className="text-center small text-secondary my-2">or</div>}
              </div>
            )}

            {showPassword && !credential && (
              <Form.Group className="mb-3" controlId="unlock-password">
                <Form.Label>Password</Form.Label>
                <Form.Control type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required autoFocus />
              </Form.Group>
            )}

            {hasPin ? (
              <PinInput id="unlock-pin" label={`${pinLength}-digit PIN`} value={pin} onChange={setPin} length={pinLength} autoFocus={!showPassword} />
            ) : (
              <>
                <PinInput id="unlock-new-pin" label={`Create a ${pinLength}-digit PIN`} value={pin} onChange={setPin} length={pinLength} autoFocus={!showPassword}
                  hint="You'll enter it after your password each time. Not one digit repeated (1111) or a run (1234)." />
                <PinInput id="unlock-confirm-pin" label="Enter it again" value={confirmPin} onChange={setConfirmPin} length={pinLength} />
              </>
            )}

            <Button type="submit" className="w-100" disabled={busy || blocked || (showGoogle && !showPassword && !credential)}>
              <i className="bi bi-unlock me-2" aria-hidden="true" />
              {busy ? "Checking..." : hasPin ? "Unlock" : "Create PIN and unlock"}
            </Button>

            {hasPin && (
              <p className="small text-secondary text-center mt-3 mb-0">
                Forgot your PIN?{" "}
                {passwordStep
                  ? <><Link to="/forgot-password">Reset your password by email</Link>; you'll set a new PIN after.</>
                  : "Reset the demo from the banner above to start again."}
              </p>
            )}
          </Form>
        )}
      </Card.Body>
    </Card>
  );
}
