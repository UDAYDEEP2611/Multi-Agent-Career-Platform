import { useState } from "react";
import { Alert, Button, Form, Modal } from "react-bootstrap";

import { changePin } from "../../api/accountApi";
import GoogleButton from "../Auth/GoogleButton";
import { useGoogleClientId } from "../Auth/useGoogleClientId";
import PinInput from "./PinInput";

// Changes the PIN of the locked pages: the password (or Google) and the
// current PIN first. A demo sample account has no password to give.
export default function ChangePinModal({ show, lock, onHide }) {
  const clientId = useGoogleClientId();
  const pinLength = lock?.pinLength || 4;
  const passwordStep = lock?.passwordStep !== false;
  const usePassword = passwordStep && lock?.hasPassword;
  const useGoogle = passwordStep && !usePassword && lock?.hasGoogle && Boolean(clientId);
  const [password, setPassword] = useState("");
  const [credential, setCredential] = useState("");
  const [pin, setPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const reset = () => {
    setPassword("");
    setCredential("");
    setPin("");
    setNewPin("");
    setConfirmPin("");
    setError("");
    setDone("");
  };

  const submit = async (event) => {
    event.preventDefault();
    if (newPin !== confirmPin) {
      setError("The two new PINs don't match");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const identity = usePassword ? { password } : credential ? { credential } : {};
      const { data } = await changePin({ ...identity, pin, newPin });
      setDone(data.message || "Your PIN is changed");
      setPin("");
      setNewPin("");
      setConfirmPin("");
      setPassword("");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to change the PIN");
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal show={show} onHide={onHide} onExited={reset} centered>
      <Form onSubmit={submit}>
        <Modal.Header closeButton>
          <Modal.Title className="h5">Change your PIN</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {done && <Alert variant="success" className="small">{done}</Alert>}
          {error && <Alert variant="danger" className="small">{error}</Alert>}
          {usePassword && (
            <Form.Group className="mb-3" controlId="change-pin-password">
              <Form.Label>Password</Form.Label>
              <Form.Control type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required autoFocus />
            </Form.Group>
          )}
          {useGoogle && (
            <div className="mb-3">
              {credential
                ? <Alert variant="success" className="small py-2 mb-0">Google confirmed it's you.</Alert>
                : <GoogleButton clientId={clientId} text="continue_with" onCredential={setCredential} onError={setError} />}
            </div>
          )}
          <PinInput id="change-pin-current" label="Current PIN" value={pin} onChange={setPin} length={pinLength} />
          <PinInput id="change-pin-new" label="New PIN" value={newPin} onChange={setNewPin} length={pinLength} hint="Not one digit repeated (1111) or a run (1234)." />
          <PinInput id="change-pin-confirm" label="New PIN again" value={confirmPin} onChange={setConfirmPin} length={pinLength} />
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={onHide}>Close</Button>
          <Button type="submit" disabled={busy || (useGoogle && !credential)}>{busy ? "Saving..." : "Change PIN"}</Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
