import "./billing.css";

// The small Pro mark beside premium features. soon: built later, says so.
export default function ProBadge({ soon = false, className = "", title }) {
  if (soon) {
    return <span className={`uuv-soon-tag ${className}`.trim()} title={title || "Not available yet"}>Coming soon</span>;
  }
  return <span className={`uuv-pro-tag ${className}`.trim()} title={title || "Part of the Pro plan"}>Pro</span>;
}
