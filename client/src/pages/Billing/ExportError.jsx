import { Alert } from "react-bootstrap";

// A PDF export's error, floating over the document's corner
export default function ExportError({ message, onClose }) {
  if (!message) return null;
  return (
    <Alert variant="danger" dismissible onClose={onClose} className="uuv-export-error shadow d-print-none" role="alert">
      <i className="bi bi-exclamation-triangle me-2" aria-hidden="true" />{message}
    </Alert>
  );
}
