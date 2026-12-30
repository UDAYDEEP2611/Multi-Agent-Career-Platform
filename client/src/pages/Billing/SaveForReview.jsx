import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { saveItem } from "../../api/savedApi";
import { isPro, usePlan } from "./planStore";
import { expiryDate, setStorage, timeLeft } from "./storageStore";
import { openUpgrade } from "./upgradePrompt";
import "./billing.css";

// Save for future review, the same everywhere: keeps a temporary result
// (it would expire with the plan's retention time) by moving it into saved
// storage, if there's room. The server checks the space and never saves the
// same thing twice.
//
// kind: "match-report", "interview", "skill-plan" or "document"
// getContent (documents): the resume or letter as edited now
// dirty (documents): it changed since it was saved; saving makes a new version
export default function SaveForReview({ kind, id, saved = false, expiresAt = null, getContent, dirty = false, onSaved, size = "sm", className = "" }) {
  const plan = usePlan();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [, tick] = useState(0);

  // The time left counts down while the page is open
  useEffect(() => {
    if (saved || !expiresAt) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 60 * 1000);
    return () => clearInterval(timer);
  }, [saved, expiresAt]);

  if (!id) return null;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await saveItem(kind, id, getContent ? { content: getContent() } : {});
      setStorage(data.storage);
      onSaved?.(data);
    } catch (err) {
      const body = err.response?.data;
      setError({ message: body?.message || "We couldn't save this. Please try again.", full: body?.code === "STORAGE_FULL" });
    } finally {
      setBusy(false);
    }
  };

  const showSaved = saved && !dirty;
  const left = timeLeft(expiresAt);

  return (
    <div className={`uuv-save ${className}`.trim()}>
      <div className="d-flex flex-wrap align-items-center gap-2">
        {showSaved ? (
          <span className="uuv-save-done small"><i className="bi bi-bookmark-check-fill me-1" aria-hidden="true" />Saved for review</span>
        ) : (
          <button type="button" className={`btn btn-${size} btn-outline-primary`} onClick={save} disabled={busy}>
            <i className={`bi ${saved ? "bi-bookmark-plus" : "bi-bookmark"} me-1`} aria-hidden="true" />
            {busy ? "Saving…" : saved ? "Save as a new version" : "Save for future review"}
          </button>
        )}
        {!saved && left && (
          <span className={`small ${left === "Expired" ? "text-danger" : "text-body-secondary"}`} title={`Deleted automatically on ${expiryDate(expiresAt)} unless saved`}>
            <i className="bi bi-hourglass-split me-1" aria-hidden="true" />{left === "Expired" ? "Expired" : `Expires in ${left.replace(" left", "")}`}
          </span>
        )}
        {showSaved && <Link to="/dashboard/storage" className="small">Saved items</Link>}
      </div>
      {error && (
        <div className="small text-danger mt-1" role="alert">
          {error.message}{" "}
          {error.full && <Link to="/dashboard/storage">Manage storage</Link>}
          {error.full && !isPro(plan) && <> or <button type="button" className="btn btn-link btn-sm p-0 align-baseline" onClick={() => openUpgrade("storage")}>get 15 MB with Pro</button></>}
        </div>
      )}
    </div>
  );
}
