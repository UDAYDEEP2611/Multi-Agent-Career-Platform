import { useState } from "react";
import { canUseTemplate, usePlan } from "./planStore";
import { openUpgrade } from "./upgradePrompt";
import "./billing.css";

// On a Pro design viewed on Free: a small note that it's a preview, and that
// exporting it needs Pro. Never blocks looking at it. The server refuses the
// export too, so this is only the explanation.
export default function PremiumDesignNotice({ kind, id }) {
  const plan = usePlan();
  const [hidden, setHidden] = useState(false);
  if (hidden || canUseTemplate(kind, id, plan)) return null;
  return (
    <div className="uuv-premium-note d-print-none" role="status">
      <span className="uuv-pro-tag">Pro</span>
      <span>Pro design: preview it freely. Exporting it needs Pro.</span>
      <button type="button" className="btn btn-link btn-sm p-0" onClick={() => openUpgrade("premiumTemplates")}>See Pro</button>
      <button type="button" className="btn-close btn-close-sm" aria-label="Hide this note" onClick={() => setHidden(true)} />
    </div>
  );
}
