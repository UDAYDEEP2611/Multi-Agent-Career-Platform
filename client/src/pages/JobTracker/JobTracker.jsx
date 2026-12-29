import { useEffect, useMemo, useState } from "react";
import { Alert, Badge, Button, Dropdown, Form, Modal, Spinner } from "react-bootstrap";
import { useLocation, useNavigate } from "react-router-dom";

import { createApplication, deleteApplication, deleteResumeFile, getApplications, getResumeFile, updateApplication, uploadResumeFile } from "../../api/jobApplicationApi";
import { listMatchLogs } from "../../api/resumeApi";
import ApplicationModal from "./ApplicationModal";
import { COLUMNS, cardDate, payText, scoreVariant } from "./trackerOptions";
import "./jobTracker.css";

const latestMoveFirst = (a, b) => new Date(b.statusChangedAt || b.createdAt) - new Date(a.statusChangedAt || a.createdAt);

// Job Tracker: every job application on a board, from Saved to Offer or
// Rejected. Drag a card to another column, or use its Move menu. Every stage
// stays in view at any width (jobTracker.css); the stage chips focus on one.
export default function JobTracker() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [applications, setApplications] = useState([]);
  const [max, setMax] = useState(200);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  // A stage to show on its own, or "" for the whole board
  const [focus, setFocus] = useState("");
  // { application } or { prefill }. "Track this job" from a Resume Check
  // opens a new card filled in from it
  const [modal, setModal] = useState(() => {
    const log = state?.trackLog;
    return log ? { prefill: { company: log.company || "", role: log.jobTitle || "", matchLogId: log.id } } : null;
  });
  const [deleting, setDeleting] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [dragging, setDragging] = useState("");
  const [over, setOver] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([getApplications(), listMatchLogs().catch(() => null)])
      .then(([board, logBook]) => {
        if (!active) return;
        setApplications(board.data.applications || []);
        setMax(board.data.max || 200);
        setLogs(logBook?.data.logs || []);
      })
      .catch((err) => active && setError(err.response?.data?.message || "Unable to load your job applications"))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  // A reload shouldn't open that card again
  useEffect(() => {
    if (state?.trackLog) navigate(".", { replace: true, state: null });
  }, [state, navigate]);

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase();
    return words ? applications.filter((item) => [item.company, item.role, item.location, item.notes, item.jobDescription].join(" ").toLowerCase().includes(words)) : applications;
  }, [applications, search]);

  const full = applications.length >= max;
  const replace = (saved) => setApplications((previous) => previous.map((item) => (item._id === saved._id ? saved : item)));

  // The card is saved first, then its resume file. If the file fails, the
  // card stays saved and opens again for the file to be retried.
  const save = async (payload, fileChange) => {
    let saved;
    if (modal?.application) {
      saved = (await updateApplication(modal.application._id, payload)).data.application;
      replace(saved);
    } else {
      saved = (await createApplication(payload)).data.application;
      setApplications((previous) => [saved, ...previous]);
    }
    if (!fileChange) return;
    try {
      const { data } = fileChange.upload ? await uploadResumeFile(saved._id, fileChange.upload) : await deleteResumeFile(saved._id);
      replace(data.application);
    } catch (err) {
      setModal({ application: saved });
      throw new Error(`The card was saved, but ${fileChange.upload ? "the resume file couldn't be uploaded" : "the resume file couldn't be removed"}: ${err.response?.data?.message || err.message}`, { cause: err });
    }
  };

  // PDFs open in a new tab; DOCX files download
  const openFile = async (item) => {
    const pdf = item.file?.mimeType === "application/pdf";
    const tab = pdf ? window.open("", "_blank") : null;
    try {
      const { data } = await getResumeFile(item._id);
      const url = URL.createObjectURL(new Blob([data], { type: item.file.mimeType }));
      if (tab) tab.location.href = url;
      else {
        const link = document.createElement("a");
        link.href = url;
        link.download = item.file.originalName || "resume.docx";
        link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      tab?.close();
      setError(err.response?.status === 404 ? "That resume file isn't there any more." : "Unable to open the resume file");
    }
  };

  // Shown in its new column at once; put back if the save fails
  const move = async (item, status) => {
    if (!item || item.status === status) return;
    const before = item;
    replace({ ...item, status, statusChangedAt: new Date().toISOString() });
    try {
      const { data } = await updateApplication(item._id, { status });
      replace(data.application);
    } catch (err) {
      replace(before);
      setError(err.response?.data?.message || "Unable to move the card");
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeletingBusy(true);
    try {
      await deleteApplication(deleting._id);
      setApplications((previous) => previous.filter((item) => item._id !== deleting._id));
      setDeleting(null);
      setModal(null);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to delete the application");
    } finally {
      setDeletingBusy(false);
    }
  };

  const counts = Object.fromEntries(COLUMNS.map((column) => [column.id, applications.filter((item) => item.status === column.id).length]));
  const active = counts.applied + counts.interview;

  return (
    <div className="container-fluid px-0 jt-page">
      <div className="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-3">
        <div>
          <h1 className="fw-bold mb-1">Job Tracker</h1>
          <p className="text-secondary mb-0">
            {applications.length
              ? `${applications.length} job${applications.length === 1 ? "" : "s"} tracked · ${active} in progress · ${counts.offer} offer${counts.offer === 1 ? "" : "s"}`
              : "Track every job you apply for, from saved to offer."}
          </p>
        </div>
        <div className="d-flex gap-2 jt-toolbar">
          <Form.Control
            type="search"
            size="sm"
            className="jt-search"
            placeholder="Search company, title, notes"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search applications"
          />
          <Button onClick={() => setModal({ prefill: {} })} disabled={full}>
            <i className="bi bi-plus-lg me-2" />Add Job
          </Button>
        </div>
      </div>

      {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}
      {full && <Alert variant="warning">You're tracking the most jobs allowed ({max}). Delete old ones to add more.</Alert>}

      {loading ? (
        <div className="text-center py-5"><Spinner animation="border" /></div>
      ) : (
        <>
        <div className="jt-stages" role="group" aria-label="Stages">
          {COLUMNS.map((column) => (
            <button
              key={column.id}
              type="button"
              className={`jt-stage jt-${column.id}`}
              aria-pressed={focus === column.id}
              onClick={() => setFocus((current) => (current === column.id ? "" : column.id))}
              title={focus === column.id ? "Show every stage" : `Show only ${column.label}`}
            >
              <i className={`bi ${column.icon}`} aria-hidden="true" />
              <span className="jt-stage-label">{column.label}</span>
              <span className="jt-stage-count" aria-label={`${counts[column.id]} ${column.label}`}>{counts[column.id]}</span>
            </button>
          ))}
        </div>
        {focus && (
          <p className="small text-secondary mb-2">
            Showing {COLUMNS.find((column) => column.id === focus).label} only.{" "}
            <button type="button" className="btn btn-link btn-sm p-0 align-baseline" onClick={() => setFocus("")}>Show every stage</button>
          </p>
        )}
        <div className={`jt-board${focus ? " jt-focused" : ""}`} role="list" aria-label="Job application board">
          {COLUMNS.filter((column) => !focus || column.id === focus).map((column) => {
            const cards = shown.filter((item) => item.status === column.id).sort(latestMoveFirst);
            return (
              <section
                key={column.id}
                role="listitem"
                aria-label={`${column.label}: ${cards.length}`}
                className={`jt-column jt-${column.id}${over === column.id ? " jt-over" : ""}`}
                onDragOver={(event) => {
                  if (!dragging) return;
                  event.preventDefault();
                  setOver(column.id);
                }}
                onDragLeave={() => setOver((current) => (current === column.id ? "" : current))}
                onDrop={(event) => {
                  event.preventDefault();
                  setOver("");
                  move(applications.find((item) => item._id === dragging), column.id);
                  setDragging("");
                }}
              >
                <header className="jt-column-head">
                  <span className="jt-column-icon" aria-hidden="true"><i className={`bi ${column.icon}`} /></span>
                  <div className="jt-column-title">
                    <h2 className="h6 mb-0">{column.label}</h2>
                    <span className="jt-column-hint">{column.hint}</span>
                  </div>
                  <span className="jt-count">{cards.length}</span>
                  <button type="button" className="jt-add" disabled={full} onClick={() => setModal({ prefill: { status: column.id } })} aria-label={`Add a job to ${column.label}`}>
                    <i className="bi bi-plus-lg" />
                  </button>
                </header>

                <div className="jt-cards">
                  {cards.length === 0 && <p className="jt-empty">{search ? "No matches" : "Nothing here yet"}</p>}
                  {cards.map((item) => (
                    <article
                      key={item._id}
                      className={`jt-card${dragging === item._id ? " jt-dragging" : ""}`}
                      draggable
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = "move";
                        setDragging(item._id);
                      }}
                      onDragEnd={() => {
                        setDragging("");
                        setOver("");
                      }}
                    >
                      <button type="button" className="jt-card-open" onClick={() => setModal({ application: item })} aria-label={`Open ${item.role} at ${item.company}`}>
                        <span className="jt-avatar" aria-hidden="true">{item.company.trim().charAt(0).toUpperCase()}</span>
                        <span className="jt-card-text">
                          <span className="jt-company">{item.company}</span>
                          <span className="jt-role">{item.role}</span>
                          {item.location && <span className="jt-meta"><i className="bi bi-geo-alt me-1" aria-hidden="true" />{item.location}</span>}
                          {cardDate(item) && <span className="jt-meta"><i className="bi bi-calendar3 me-1" aria-hidden="true" />{cardDate(item)}</span>}
                          {payText(item).length > 0 && <span className="jt-pay"><i className="bi bi-cash-coin me-1" aria-hidden="true" />{payText(item).join(" · ")}</span>}
                        </span>
                      </button>
                      <div className="jt-tags">
                        {item.check && typeof item.check.overall === "number" && (
                          <Badge bg={scoreVariant(item.check.overall)} title={`Resume Check: ${item.check.overall}% match${typeof item.check.atsScore === "number" ? `, ATS ${item.check.atsScore}%` : ""}`}>
                            <i className="bi bi-bullseye me-1" aria-hidden="true" />{item.check.overall}%
                          </Badge>
                        )}
                        {item.resume && (
                          <Badge bg="light" text="dark" className="border" title="Resume version sent">
                            <i className="bi bi-file-earmark-person me-1" aria-hidden="true" />{item.resume.name}
                          </Badge>
                        )}
                        {item.file && (
                          <button type="button" className="btn btn-sm btn-link p-0 text-secondary" onClick={() => openFile(item)} title={`Resume sent: ${item.file.originalName || "file"}`} aria-label={`Open the resume sent for ${item.role}`}>
                            <i className="bi bi-paperclip" />
                          </button>
                        )}
                        {item.jobDescription && <i className="bi bi-file-text text-secondary" title="Has the job description" aria-label="Has the job description" />}
                        {item.notes && <i className="bi bi-sticky text-secondary" title={item.notes} aria-label="Has notes" />}
                        <span className="ms-auto d-flex gap-1">
                          {item.jobUrl && (
                            <a href={item.jobUrl} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-link p-0" aria-label={`Open the job post for ${item.role}`}>
                              <i className="bi bi-box-arrow-up-right" />
                            </a>
                          )}
                          <Dropdown align="end">
                            <Dropdown.Toggle size="sm" variant="link" className="p-0 jt-move" aria-label={`Move ${item.role} at ${item.company}`}>
                              <i className="bi bi-arrow-left-right" />
                            </Dropdown.Toggle>
                            <Dropdown.Menu>
                              <Dropdown.Header>Move to</Dropdown.Header>
                              {COLUMNS.filter((target) => target.id !== item.status).map((target) => (
                                <Dropdown.Item key={target.id} onClick={() => move(item, target.id)}>
                                  <i className={`bi ${target.icon} me-2`} aria-hidden="true" />{target.label}
                                </Dropdown.Item>
                              ))}
                            </Dropdown.Menu>
                          </Dropdown>
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
        </>
      )}

      <ApplicationModal
        show={Boolean(modal)}
        application={modal?.application || null}
        prefill={modal?.prefill}
        logs={logs}
        onHide={() => setModal(null)}
        onSave={save}
        onDelete={(item) => setDeleting(item)}
        onOpenFile={openFile}
      />

      <Modal show={!!deleting} onHide={() => !deletingBusy && setDeleting(null)} centered backdrop={deletingBusy ? "static" : true} keyboard={!deletingBusy}>
        <Modal.Header closeButton={!deletingBusy}>
          <Modal.Title>Delete Application?</Modal.Title>
        </Modal.Header>
        <Modal.Body>Delete <strong>{deleting?.role}</strong> at <strong>{deleting?.company}</strong> from your tracker?</Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" disabled={deletingBusy} onClick={() => setDeleting(null)}>Cancel</Button>
          <Button variant="danger" disabled={deletingBusy} onClick={confirmDelete}>{deletingBusy ? "Deleting..." : "Delete"}</Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
