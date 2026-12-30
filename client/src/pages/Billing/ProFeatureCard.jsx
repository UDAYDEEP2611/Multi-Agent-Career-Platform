import { featureCopy } from "./proFeatures";
import { openUpgrade } from "./upgradePrompt";
import { PRO_PRICE } from "./planStore";
import "./billing.css";

// Stands in for a Pro feature on Free: what it does and the way to it. Never
// blocks the Free work around it.
export default function ProFeatureCard({ feature, title, body, compact = false, className = "" }) {
  const copy = featureCopy(feature);
  return (
    <section className={`uuv-pro-card${compact ? " is-compact" : ""} ${className}`.trim()} aria-label={title || copy.title}>
      <span className="uuv-pro-card-icon" aria-hidden="true"><i className={`bi ${copy.icon}`} /></span>
      <div className="flex-grow-1 min-w-0">
        <p className="fw-semibold mb-1">{title || copy.title} <span className="uuv-pro-tag ms-1">Pro</span></p>
        <p className="small text-body-secondary mb-0">{body || copy.body}</p>
        {!compact && copy.points && (
          <ul className="uuv-pro-card-points small mb-0 mt-2">
            {copy.points.map((point) => <li key={point}><i className="bi bi-check2 me-1" aria-hidden="true" />{point}</li>)}
          </ul>
        )}
      </div>
      <button type="button" className="btn btn-sm uuv-pro-btn flex-shrink-0" onClick={() => openUpgrade(feature)}>
        Upgrade · ${PRO_PRICE}/mo
      </button>
    </section>
  );
}
