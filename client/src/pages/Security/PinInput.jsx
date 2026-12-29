import { Form } from "react-bootstrap";

// A 4-digit PIN box: digits only, hidden as they're typed
export default function PinInput({ id, label, value, onChange, length = 4, autoFocus = false, hint }) {
  return (
    <Form.Group className="mb-3" controlId={id}>
      <Form.Label>{label}</Form.Label>
      <Form.Control
        type="password"
        inputMode="numeric"
        autoComplete="off"
        pattern={`\\d{${length}}`}
        maxLength={length}
        value={value}
        placeholder={"•".repeat(length)}
        className="uuv-pin-input"
        autoFocus={autoFocus}
        required
        onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, length))}
      />
      {hint && <Form.Text>{hint}</Form.Text>}
    </Form.Group>
  );
}
