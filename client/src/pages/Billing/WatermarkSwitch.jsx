import { useState } from "react";
import { Form } from "react-bootstrap";
import { canRemoveWatermark, setRemoveWatermark, usePlan } from "./planStore";
import UpgradeModal from "./UpgradeModal";

// Next to every export button. Pro: a switch to leave the trademark off.
// Free: a locked button that explains Pro; there is no way to switch it off.
// variant "toolbar" fits the floating document toolbars.
export default function WatermarkSwitch({ variant = "inline", className = "" }) {
  const plan = usePlan();
  const [upgrading, setUpgrading] = useState(false);
  const pro = canRemoveWatermark(plan);
  const clean = pro && plan.removeWatermark;

  if (plan.status !== "ready") return null;

  const modal = <UpgradeModal show={upgrading} onHide={() => setUpgrading(false)} />;

  if (variant === "toolbar") {
    return (
      <>
        <button
          type="button"
          className={`pf-switcher-btn uuv-mark-toggle ${clean ? "is-on" : ""} ${className}`.trim()}
          onClick={() => (pro ? setRemoveWatermark(!plan.removeWatermark) : setUpgrading(true))}
          aria-pressed={pro ? clean : undefined}
          title={pro ? (clean ? "Watermark off: exports are clean. Click to add it back." : "Watermark on. Click to remove it from exports.") : "Remove the UltraUnityVerse™ watermark with Pro"}
        >
          <i className={`bi ${pro ? (clean ? "bi-droplet" : "bi-droplet-half") : "bi-lock-fill"}`} aria-hidden="true" />
          <span className="d-none d-xxl-inline">{clean ? "No watermark" : "Watermark"}</span>
          {!pro && <span className="uuv-pro-tag">Pro</span>}
        </button>
        {modal}
      </>
    );
  }

  return (
    <>
      {pro ? (
        <Form.Check
          type="switch"
          id={`remove-watermark-${variant}`}
          className={`uuv-mark-switch mb-0 ${className}`.trim()}
          checked={clean}
          onChange={(event) => setRemoveWatermark(event.target.checked)}
          label="Remove UltraUnityVerse™ watermark"
        />
      ) : (
        <button type="button" className={`btn btn-sm btn-link uuv-mark-locked ${className}`.trim()} onClick={() => setUpgrading(true)}>
          <i className="bi bi-lock-fill me-1" aria-hidden="true" />Remove watermark<span className="uuv-pro-tag ms-1">Pro</span>
        </button>
      )}
      {modal}
    </>
  );
}
