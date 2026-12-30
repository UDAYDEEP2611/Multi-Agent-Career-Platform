import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Badge, Button, ButtonGroup, Card, Col, ProgressBar, Row, Spinner, ToggleButton } from "react-bootstrap";
import { deleteSavedItem, exportSavedItem, getSavedItems } from "../../api/savedApi";
import { isPro, usePlan } from "./planStore";
import { expiryDate, formatBytes, refreshStorage, setStorage, timeLeft, useStorage } from "./storageStore";
import { openUpgrade } from "./upgradePrompt";
import SaveForReview from "./SaveForReview";
import { STATIC_SITE } from "../../staticSite";
import "./billing.css";

const LEVEL_VARIANT = { ok: "success", warning: "warning", critical: "warning", full: "danger" };
const KIND_ICONS = { "match-report": "bi-bullseye", interview: "bi-mic", "skill-plan": "bi-signpost-split", document: "bi-file-earmark-text" };
const FILTERS = [["all", "All"], ["saved", "Saved"], ["temporary", "Unsaved"]];

function UsageCard({ storage, pro }) {
  const variant = LEVEL_VARIANT[storage.level] || "primary";
  const message = {
    warning: "You've used over three quarters of your storage.",
    critical: "Your storage is almost full. Delete what you no longer need to keep adding.",
    full: "Your storage is full. You can still view, export and delete everything; adding new data is paused until you're under the limit."
  }[storage.level];

  return (
    <Card className="shadow-sm h-100">
      <Card.Body>
        <div className="d-flex align-items-baseline justify-content-between gap-2 mb-1">
          <h2 className="h6 text-uppercase text-body-secondary fw-semibold mb-0">Saved storage</h2>
          <span className="small text-body-secondary">{pro ? "Pro" : "Free"} plan</span>
        </div>
        <p className="display-6 fw-bold mb-0">{formatBytes(storage.usedBytes)}</p>
        <p className="text-body-secondary mb-2">of {formatBytes(storage.limitBytes)} · {formatBytes(storage.remainingBytes)} left · {storage.records} record{storage.records === 1 ? "" : "s"}</p>
        <ProgressBar now={Math.min(100, storage.percent)} variant={variant} className="uuv-usage-bar" aria-label={`${storage.percent}% of storage used`} />
        <div className="d-flex justify-content-between small text-body-secondary mt-1">
          <span>{storage.percent}% used</span>
          <span>Warnings at 75%, 90% and 100%</span>
        </div>
        {message && <Alert variant={variant} className="small mt-3 mb-0">{message}</Alert>}
        {!pro && (
          <div className="d-flex flex-wrap align-items-center gap-2 mt-3">
            <span className="small text-body-secondary me-auto">Pro gives you 15 MB and keeps unsaved results for 72 hours.</span>
            <Button size="sm" className="uuv-pro-btn" onClick={() => openUpgrade("storage")}>Get 15 MB with Pro</Button>
          </div>
        )}
      </Card.Body>
    </Card>
  );
}

function TemporaryCard({ storage, udovra }) {
  const temp = storage.temporary;
  return (
    <Card className="shadow-sm h-100">
      <Card.Body>
        <h2 className="h6 text-uppercase text-body-secondary fw-semibold mb-2">Unsaved results</h2>
        <p className="mb-1"><strong>{temp.items}</strong> of {temp.maxItems} · {formatBytes(temp.usedBytes)} of {formatBytes(temp.limitBytes)}</p>
        <ProgressBar now={Math.min(100, (temp.usedBytes / temp.limitBytes) * 100)} variant="info" className="uuv-usage-bar mb-2" aria-label="Unsaved results space used" />
        <p className="small text-body-secondary mb-3">
          Match reports, interview sets, skill plans and built resumes and letters are kept for <strong>{temp.retentionHours} hours</strong>, then deleted automatically.
          Save the ones you want to keep; saving moves them into your saved storage. Your portfolio itself never expires.
        </p>
        {udovra && (
          <>
            <h2 className="h6 text-uppercase text-body-secondary fw-semibold mb-1">Udovra today</h2>
            <p className="small mb-0"><strong>{udovra.used}</strong> of {udovra.limit} requests used · resets at midnight UTC</p>
          </>
        )}
      </Card.Body>
    </Card>
  );
}

function Categories({ storage }) {
  const max = Math.max(1, ...storage.categories.map((row) => row.bytes + row.temporaryBytes));
  return (
    <Card className="shadow-sm mb-4">
      <Card.Body>
        <h2 className="h5 mb-3">What's using your storage</h2>
        {storage.categories.length === 0 ? (
          <p className="text-body-secondary mb-0">Nothing yet.</p>
        ) : (
          <div className="uuv-categories">
            {storage.categories.map((row) => (
              <div key={row.id} className="uuv-category">
                <div className="d-flex justify-content-between gap-2 small">
                  <span className="fw-medium">{row.label}</span>
                  <span className="text-body-secondary text-nowrap">
                    {formatBytes(row.bytes)} · {row.records} saved
                    {row.temporaryRecords > 0 && ` · ${row.temporaryRecords} unsaved (${formatBytes(row.temporaryBytes)})`}
                  </span>
                </div>
                <div className="uuv-category-bar" aria-hidden="true">
                  <span style={{ width: `${(row.bytes / max) * 100}%` }} />
                  <span className="is-temp" style={{ width: `${(row.temporaryBytes / max) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="small text-body-secondary mt-3 mb-0">
          {STATIC_SITE
            ? "In the demo, sizes are estimated from the records kept in this browser. The full app measures what each record really takes in its database."
            : "Sizes are what each record really takes in the database (its BSON size, encrypted fields included), plus your uploaded files. Your activity log and undo history aren't counted."}
        </p>
      </Card.Body>
    </Card>
  );
}

const download = (blob, name) => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
};

function Items({ items, setItems }) {
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState("");
  const shown = items.filter((item) => filter === "all" || (filter === "saved" ? item.saved : !item.saved));

  const remove = async (item) => {
    if (!window.confirm(`Delete "${item.title}"? This can't be undone.`)) return;
    setError("");
    try {
      const { data } = await deleteSavedItem(item.kind, item.id);
      setStorage(data.storage);
      setItems((list) => list.filter((entry) => entry.id !== item.id));
    } catch (err) {
      setError(err.response?.data?.message || "We couldn't delete it.");
    }
  };

  const exportItem = async (item) => {
    setError("");
    try {
      const { data, headers } = await exportSavedItem(item.kind, item.id);
      const name = /filename="([^"]+)"/.exec(headers["content-disposition"] || "")?.[1] || `${item.kind}.json`;
      download(data, name);
    } catch {
      setError("We couldn't export it.");
    }
  };

  return (
    <Card className="shadow-sm">
      <Card.Body>
        <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
          <h2 className="h5 mb-0 me-auto">Saved items and results</h2>
          <ButtonGroup size="sm" aria-label="Show">
            {FILTERS.map(([id, label]) => (
              <ToggleButton key={id} id={`storage-filter-${id}`} type="radio" variant="outline-secondary" value={id} checked={filter === id} onChange={() => setFilter(id)}>
                {label} ({id === "all" ? items.length : items.filter((item) => (id === "saved" ? item.saved : !item.saved)).length})
              </ToggleButton>
            ))}
          </ButtonGroup>
        </div>
        {error && <Alert variant="danger" className="small">{error}</Alert>}
        {shown.length === 0 ? (
          <p className="text-body-secondary mb-0">
            {filter === "saved" ? "Nothing saved yet. Use Save for future review on a result to keep it." : "Nothing here yet. Job checks, interview sets, skill plans, resumes and letters you build show up here."}
          </p>
        ) : (
          <ul className="list-unstyled uuv-items mb-0">
            {shown.map((item) => (
              <li key={`${item.kind}-${item.id}`} className="uuv-item">
                <span className="uuv-item-icon" aria-hidden="true"><i className={`bi ${KIND_ICONS[item.kind] || "bi-file-earmark"}`} /></span>
                <div className="flex-grow-1 min-w-0">
                  <Link to={item.link} className="fw-semibold text-decoration-none d-block text-truncate">{item.title}</Link>
                  <div className="small text-body-secondary text-truncate">{item.detail}</div>
                  <div className="small text-body-secondary">
                    {new Date(item.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} · {formatBytes(item.bytes)} ·{" "}
                    {item.saved
                      ? <Badge bg="success-subtle" text="success-emphasis" className="fw-normal">Saved</Badge>
                      : <span title={`Deleted on ${expiryDate(item.expiresAt)}`}>{timeLeft(item.expiresAt)}</span>}
                  </div>
                </div>
                <div className="d-flex flex-wrap align-items-center justify-content-end gap-1">
                  {!item.saved && (
                    <SaveForReview kind={item.kind} id={item.id} saved={false} expiresAt={null} onSaved={(data) => setItems((list) => list.map((entry) => (entry.id === item.id ? data.item : entry)))} />
                  )}
                  <Button size="sm" variant="outline-secondary" onClick={() => exportItem(item)} title="Download as JSON"><i className="bi bi-download" aria-hidden="true" /><span className="visually-hidden">Export {item.title}</span></Button>
                  <Button size="sm" variant="outline-danger" onClick={() => remove(item)} title="Delete"><i className="bi bi-trash" aria-hidden="true" /><span className="visually-hidden">Delete {item.title}</span></Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card.Body>
    </Card>
  );
}

// Storage and Saved Items (dashboard/storage): the plan's storage, what uses
// it, and every temporary result and saved item, to save, export or delete
export default function StoragePage() {
  const plan = usePlan();
  const { storage, udovra, status } = useStorage();
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    getSavedItems()
      .then(({ data }) => {
        setItems(data.items);
        setStorage(data.storage);
      })
      .catch((err) => setError(err.response?.data?.message || "Your saved items couldn't be loaded."));
  }, []);

  useEffect(() => {
    load();
    refreshStorage();
  }, [load]);

  // A plan change changes the limits and retention: read again
  const planId = plan.subscription?.plan;
  useEffect(() => {
    if (planId) load();
  }, [planId, load]);

  const pro = isPro(plan);
  const ready = storage && items;
  const sortedItems = useMemo(() => items || [], [items]);

  return (
    <div className="uuv-storage-page">
      <div className="mb-4">
        <h1 className="h2 mb-1"><i className="bi bi-hdd-stack me-2" aria-hidden="true" />Storage &amp; Saved Items</h1>
        <p className="text-body-secondary mb-0">How much of your plan's storage you're using, and everything you've saved or built recently.</p>
      </div>
      {error && <Alert variant="danger">{error}</Alert>}
      {!ready ? (
        status === "error" ? <Alert variant="danger">Your storage couldn't be read. Please refresh the page.</Alert> : <Spinner />
      ) : (
        <>
          <Row className="g-4 mb-4">
            <Col lg={7}><UsageCard storage={storage} pro={pro} /></Col>
            <Col lg={5}><TemporaryCard storage={storage} udovra={udovra} /></Col>
          </Row>
          <Categories storage={storage} />
          <Items items={sortedItems} setItems={setItems} />
        </>
      )}
    </div>
  );
}
