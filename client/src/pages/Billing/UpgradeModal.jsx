import { useState } from "react";
import { Alert, Button, Modal } from "react-bootstrap";
import { PRO_PRICE, setRemoveWatermark, upgradeToPro } from "./planStore";
import { featureCopy } from "./proFeatures";
import "./billing.css";

// Shown when a Free plan user reaches for a Pro feature: what it gives, and
// the upgrade. Upgrading here is the demo checkout: no payment details,
// nothing charged. feature: an entitlement name (proFeatures.js).
export default function UpgradeModal({ show, onHide, onUpgraded, feature = "removeWatermark" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const copy = featureCopy(feature);

  const upgrade = async () => {
    setBusy(true);
    setError("");
    try {
      await upgradeToPro();
      if (feature === "removeWatermark") setRemoveWatermark(true);
      onUpgraded?.();
      onHide();
    } catch (err) {
      setError(err.response?.data?.message || "We couldn't upgrade your plan. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal show={show} onHide={onHide} centered className="uuv-upgrade-modal" aria-labelledby="uuv-upgrade-title">
      <Modal.Body className="p-4 text-center">
        <span className="uuv-upgrade-icon" aria-hidden="true"><i className={`bi ${copy.icon}`} /></span>
        <h2 id="uuv-upgrade-title" className="h4 fw-bold mb-2">{copy.title}</h2>
        <p className="text-body-secondary mb-3">{copy.body}</p>
        {copy.points && (
          <ul className="uuv-upgrade-points list-unstyled small text-start mx-auto mb-3">
            {copy.points.map((point) => <li key={point}><i className="bi bi-check-circle-fill me-2" aria-hidden="true" />{point}</li>)}
          </ul>
        )}
        <p className="fw-semibold mb-3">Upgrade to Pro — ${PRO_PRICE}/month</p>
        {error && <Alert variant="danger" className="small text-start">{error}</Alert>}
        <div className="d-grid gap-2">
          <Button className="uuv-pro-btn" onClick={upgrade} disabled={busy}>
            {busy ? "Upgrading…" : "Upgrade to Pro"}
          </Button>
          <Button variant="outline-secondary" onClick={onHide} disabled={busy}>Continue with Free Plan</Button>
        </div>
        <p className="small text-body-secondary mt-3 mb-0">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />
          Demo checkout: no payment details are asked for and nothing is charged.
        </p>
      </Modal.Body>
    </Modal>
  );
}
