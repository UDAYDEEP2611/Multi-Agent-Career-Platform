import { useEffect, useState } from "react";
import { Alert, Badge, Button, Form, ListGroup, Modal, Spinner } from "react-bootstrap";
import { compareVersions, getVersions, labelVersion, restoreVersion } from "../../api/documentsApi";
import { hasFeature, usePlan } from "./planStore";
import { openUpgrade, promptIfProRequired } from "./upgradePrompt";
import "./billing.css";

const when = (value) => new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const jobName = (job) => [job?.title, job?.company && `at ${job.company}`].filter(Boolean).join(" ") || "No job named";

function Diff({ diff }) {
  return (
    <div>
      <p className="small text-body-secondary mb-2">
        {when(diff.before.createdAt)} → {when(diff.after.createdAt)} ·{" "}
        <span className="text-success-emphasis">{diff.added} added</span> · <span className="text-danger-emphasis">{diff.removed} removed</span>
      </p>
      <ol className="uuv-diff list-unstyled mb-0">
        {diff.lines.map((line, index) => (
          <li key={index} className={`is-${line.type}`}>
            <span className="uuv-diff-mark" aria-hidden="true">{line.type === "added" ? "+" : line.type === "removed" ? "−" : ""}</span>
            <span className="visually-hidden">{line.type === "added" ? "Added: " : line.type === "removed" ? "Removed: " : ""}</span>
            {line.text}
          </li>
        ))}
      </ol>
    </div>
  );
}

// Version history (Pro): the saved versions of a resume or letter, grouped by
// the job they were made for, to compare line by line, name and restore.
// On Free the button explains Pro instead. The server checks the plan.
export default function DocumentVersions({ kind, current, onRestore, className = "" }) {
  const plan = usePlan();
  const allowed = hasFeature("resumeVersions", plan);
  const [show, setShow] = useState(false);
  const [groups, setGroups] = useState(null);
  const [picked, setPicked] = useState([]);
  const [diff, setDiff] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!show) return undefined;
    let active = true;
    getVersions(kind)
      .then(({ data }) => {
        if (!active) return;
        // The job open now comes first
        const sorted = [...data.groups].sort((a, b) => Number(b.groupKey === current?.groupKey) - Number(a.groupKey === current?.groupKey));
        setGroups(sorted);
      })
      .catch((err) => active && !promptIfProRequired(err) && setError(err.response?.data?.message || "Versions couldn't be loaded."));
    return () => {
      active = false;
    };
  }, [show, kind, current?.groupKey]);

  const open = () => {
    if (!allowed) return openUpgrade("resumeVersions");
    setGroups(null);
    setDiff(null);
    setPicked([]);
    setError("");
    setShow(true);
  };

  const toggle = (id) => {
    setDiff(null);
    setPicked((list) => (list.includes(id) ? list.filter((item) => item !== id) : [...list.slice(-1), id]));
  };

  const compare = async () => {
    setBusy(true);
    setError("");
    try {
      setDiff((await compareVersions(picked[0], picked[1])).data);
    } catch (err) {
      setError(err.response?.data?.message || "These versions couldn't be compared.");
    } finally {
      setBusy(false);
    }
  };

  const restore = async (id) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await restoreVersion(id);
      onRestore(data.content, data.document);
      setShow(false);
    } catch (err) {
      setError(err.response?.data?.message || "This version couldn't be restored.");
    } finally {
      setBusy(false);
    }
  };

  const rename = async (version) => {
    const label = window.prompt("Name this version", version.label || "");
    if (label === null) return;
    try {
      const { data } = await labelVersion(version.id, label);
      setGroups((list) => list.map((group) => ({ ...group, versions: group.versions.map((item) => (item.id === version.id ? data.document : item)) })));
    } catch (err) {
      setError(err.response?.data?.message || "This version couldn't be renamed.");
    }
  };

  return (
    <>
      <Button variant="outline-secondary" onClick={open} className={className}>
        <i className="bi bi-clock-history me-1" aria-hidden="true" />Versions{!allowed && <span className="uuv-pro-tag ms-1">Pro</span>}
      </Button>
      <Modal show={show} onHide={() => setShow(false)} size="lg" scrollable aria-labelledby="versions-title">
        <Modal.Header closeButton>
          <Modal.Title id="versions-title" as="h2" className="h5">{kind === "resume" ? "Resume" : "Cover letter"} versions</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {error && <Alert variant="danger" className="small">{error}</Alert>}
          {!groups ? <Spinner size="sm" /> : groups.length === 0 ? (
            <p className="text-body-secondary mb-0">No saved versions yet. Use Save for future review to keep a version; saving after more edits adds another.</p>
          ) : diff ? (
            <>
              <Button size="sm" variant="link" className="px-0 mb-2" onClick={() => setDiff(null)}><i className="bi bi-arrow-left me-1" aria-hidden="true" />Back to versions</Button>
              <Diff diff={diff} />
            </>
          ) : (
            <>
              <p className="small text-body-secondary">Tick two versions to compare them. Restoring opens a version again; saving changes to it adds a new version, so the old one stays as it was.</p>
              {groups.map((group) => (
                <section key={group.groupKey || group.versions[0].id} className="mb-3">
                  <h3 className="h6 mb-2">
                    {jobName(group.job)}
                    {group.groupKey && group.groupKey === current?.groupKey && <Badge bg="primary-subtle" text="primary-emphasis" className="ms-2 fw-normal">This job</Badge>}
                  </h3>
                  <ListGroup>
                    {group.versions.map((version, index) => (
                      <ListGroup.Item key={version.id} className="d-flex flex-wrap align-items-center gap-2">
                        <Form.Check
                          id={`version-${version.id}`}
                          checked={picked.includes(version.id)}
                          onChange={() => toggle(version.id)}
                          label={<span className="visually-hidden">Compare {version.label || when(version.createdAt)}</span>}
                        />
                        <div className="me-auto">
                          <div className="fw-medium">{version.label || `Version ${group.versions.length - index}`}{version.id === current?.id && <Badge bg="success-subtle" text="success-emphasis" className="ms-2 fw-normal">Open now</Badge>}</div>
                          <div className="small text-body-secondary">{when(version.createdAt)}</div>
                        </div>
                        <Button size="sm" variant="link" onClick={() => rename(version)}>Rename</Button>
                        <Button size="sm" variant="outline-primary" onClick={() => restore(version.id)} disabled={busy}>Restore</Button>
                      </ListGroup.Item>
                    ))}
                  </ListGroup>
                </section>
              ))}
            </>
          )}
        </Modal.Body>
        {!diff && groups?.length > 0 && (
          <Modal.Footer>
            <span className="small text-body-secondary me-auto">{picked.length}/2 picked</span>
            <Button onClick={compare} disabled={picked.length !== 2 || busy}>{busy ? "Comparing…" : "Compare"}</Button>
          </Modal.Footer>
        )}
      </Modal>
    </>
  );
}
