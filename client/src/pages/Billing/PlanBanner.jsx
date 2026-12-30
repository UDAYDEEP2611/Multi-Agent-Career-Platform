import { useState } from "react";
import { Link } from "react-router-dom";
import { PLATFORM } from "../../branding";
import { canRemoveWatermark, usePlan } from "./planStore";
import { formatBytes, useStorage } from "./storageStore";
import UpgradeModal from "./UpgradeModal";
import WatermarkSwitch from "./WatermarkSwitch";
import "./billing.css";

// The dashboard's line about the plan: what it means for exports, and the way up
export default function PlanBanner() {
  const plan = usePlan();
  const { storage } = useStorage();
  const [upgrading, setUpgrading] = useState(false);
  if (plan.status !== "ready" || !plan.subscription) return null;

  const pro = canRemoveWatermark(plan);

  return (
    <section className={`uuv-plan-banner${pro ? " is-pro" : ""}`} aria-label="Your plan">
      <span className="uuv-plan-banner-icon" aria-hidden="true"><i className={`bi ${pro ? "bi-gem" : "bi-stars"}`} /></span>
      <div className="flex-grow-1 min-w-0">
        <p className="fw-semibold mb-0">
          {plan.subscription.name} plan
          {plan.subscription.isDemo ? <span className="badge text-bg-light border ms-2 fw-normal">Demo</span> : null}
          {plan.subscription.isCreator ? <span className="badge text-bg-light border ms-2 fw-normal">Creator</span> : null}
        </p>
        <p className="small text-body-secondary mb-0">
          {pro
            ? "Premium designs, version history, detailed feedback, analytics and clean exports are on."
            : `Exports carry a small, faint ${PLATFORM}™ mark. Pro adds premium designs, version history, detailed feedback and analytics.`}
        </p>
        {storage && (
          <Link to="/dashboard/storage" className="uuv-plan-banner-storage small text-decoration-none">
            <span className="uuv-plan-banner-meter" aria-hidden="true"><span style={{ width: `${Math.min(100, storage.percent)}%` }} className={`is-${storage.level}`} /></span>
            {formatBytes(storage.usedBytes)} of {formatBytes(storage.limitBytes)} used
          </Link>
        )}
      </div>
      {pro ? (
        <div className="d-flex flex-wrap align-items-center gap-3">
          <WatermarkSwitch variant="banner" />
          <Link to="/pricing" className="btn btn-sm btn-outline-secondary">Manage plan</Link>
        </div>
      ) : (
        <button type="button" className="btn btn-sm uuv-pro-btn" onClick={() => setUpgrading(true)}>Upgrade to Pro</button>
      )}
      <UpgradeModal show={upgrading} feature="storage" onHide={() => setUpgrading(false)} />
    </section>
  );
}
