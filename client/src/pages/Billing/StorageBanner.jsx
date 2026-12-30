import { Link } from "react-router-dom";
import { isPro, usePlan } from "./planStore";
import { formatBytes, useStorage } from "./storageStore";
import { openUpgrade } from "./upgradePrompt";
import "./billing.css";

const LEVELS = {
  warning: { tone: "warning", icon: "bi-hdd", text: (s) => `You've used ${Math.round(s.percent)}% of your ${formatBytes(s.limitBytes)} storage.` },
  critical: { tone: "warning", icon: "bi-exclamation-triangle", text: (s) => `Storage is almost full: ${formatBytes(s.remainingBytes)} left of ${formatBytes(s.limitBytes)}.` },
  full: { tone: "danger", icon: "bi-x-octagon", text: (s) => `Your ${formatBytes(s.limitBytes)} storage is full. You can still view, export and delete; adding more is paused.` }
};

// The dashboard's storage warning at 75%, 90% and 100%
export default function StorageBanner() {
  const plan = usePlan();
  const { storage } = useStorage();
  const level = storage && LEVELS[storage.level];
  if (!level) return null;

  return (
    <div className={`alert alert-${level.tone} d-flex flex-wrap align-items-center gap-2 py-2 small mb-3`} role="status">
      <i className={`bi ${level.icon}`} aria-hidden="true" />
      <span className="me-auto">{level.text(storage)}</span>
      <Link to="/dashboard/storage" className="btn btn-sm btn-light border">Manage storage</Link>
      {!isPro(plan) && <button type="button" className="btn btn-sm uuv-pro-btn" onClick={() => openUpgrade("storage")}>Get 15 MB with Pro</button>}
    </div>
  );
}
