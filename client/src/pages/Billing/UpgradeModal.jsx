import { useState } from "react";
import { Alert, Button, Modal } from "react-bootstrap";
import catalog from "../../../../server/services/billing/planCatalog.json";
import { PLATFORM } from "../../branding";
import { setRemoveWatermark, upgradeToPro } from "./planStore";
import "./billing.css";

// Shown when a Free plan user tries to remove the watermark. Upgrading here is
// the demo checkout: no payment details, nothing charged.
export default function UpgradeModal({ show, onHide, onUpgraded }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const price = catalog.plans.find((plan) => plan.id === "pro").priceMonthly;

  const upgrade = async () => {
    setBusy(true);
    setError("");
    try {
      await upgradeToPro();
      setRemoveWatermark(true);
      onUpgraded?.();
      onHide();
    } catch (err) {
      setError(err.response?.data?.message || "We couldn't upgrade your plan. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal show={show} onHide={onHide} centered className="uuv-upgrade-modal">
      <Modal.Body className="p-4 text-center">
        <span className="uuv-upgrade-icon" aria-hidden="true"><i className="bi bi-stars" /></span>
        <h2 className="h4 fw-bold mb-2">Unlock watermark-free exports</h2>
        <p className="text-body-secondary mb-3">
          Create clean, professional documents without {PLATFORM} branding.
        </p>
        <p className="fw-semibold mb-3">Upgrade to Pro — ${price}/month</p>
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
