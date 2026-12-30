import { useState } from "react";
import { Alert, Button, Modal } from "react-bootstrap";
import { PRO_PRICE, isCreatorAccount, setRemoveWatermark, upgradeToPro, usePlan } from "./planStore";
import { featureCopy } from "./proFeatures";
import "./billing.css";

// Shown when a Free plan user reaches for a Pro feature: what it gives, and
// the upgrade: Stripe Checkout when payments are on, the creator's free
// switch, or the demo upgrade. feature: an entitlement name (proFeatures.js).
export default function UpgradeModal({ show, onHide, onUpgraded, feature = "removeWatermark" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const copy = featureCopy(feature);
  const plan = usePlan();
  const creator = isCreatorAccount(plan);
  const paying = plan.checkout && !creator;

  const upgrade = async () => {
    setBusy(true);
    setError("");
    try {
      if (feature === "removeWatermark") setRemoveWatermark(true);
      const result = await upgradeToPro();
      // Off to Stripe: the page is leaving
      if (result.redirecting) return;
      onUpgraded?.();
      onHide();
      setBusy(false);
    } catch (err) {
      setError(err.response?.data?.message || "We couldn't upgrade your plan. Please try again.");
      setBusy(false);
    }
  };

  const note = creator
    ? { icon: "bi-person-check", text: "Creator account: switching plans is free and nothing is charged." }
    : paying
      ? { icon: "bi-lock", text: "Secure checkout by Stripe: cards, wallets and more. Cancel any time." }
      : { icon: "bi-info-circle", text: "Demo checkout: no payment details are asked for and nothing is charged." };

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
        <p className="fw-semibold mb-3">{creator ? "Switch to Pro: free for the creator" : `Upgrade to Pro — $${PRO_PRICE}/month`}</p>
        {error && <Alert variant="danger" className="small text-start">{error}</Alert>}
        <div className="d-grid gap-2">
          <Button className="uuv-pro-btn" onClick={upgrade} disabled={busy}>
            {busy ? (paying ? "Opening checkout…" : "Upgrading…") : (paying ? "Continue to checkout" : "Upgrade to Pro")}
          </Button>
          <Button variant="outline-secondary" onClick={onHide} disabled={busy}>Continue with Free Plan</Button>
        </div>
        <p className="small text-body-secondary mt-3 mb-0">
          <i className={`bi ${note.icon} me-1`} aria-hidden="true" />
          {note.text}
        </p>
      </Modal.Body>
    </Modal>
  );
}
