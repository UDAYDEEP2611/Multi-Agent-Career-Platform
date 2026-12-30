import { useEffect, useMemo, useState } from "react";
import { Alert, Badge, Button, Dropdown, Form, Modal, Spinner } from "react-bootstrap";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { createApplication, deleteApplication, deleteResumeFile, getApplications, getResumeFile, updateApplication, uploadResumeFile } from "../../api/jobApplicationApi";
import { listMatchLogs } from "../../api/resumeApi";
import ApplicationModal from "./ApplicationModal";
import { COLUMNS, STAGE_DATES, byNextInterview, cardDate, dayText, interviewWhen, localToday, payText, scoreVariant } from "./trackerOptions";
import "./jobTracker.css";

// Jobs shown in each stage on the board; the rest are on the stage's own page
const PREVIEW = 3;
const stagePath = (id, search = "") => `/dashboard/applications/${id}${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ""}`;

// Job Tracker: every job application on a board, from Saved to Offer or
// Rejected. Drag a card to another column, or use its Move menu. Every stage
// stays in view at any width (jobTracker.css). The board shows each stage's
// latest jobs on one line each; "+N more" opens the stage's own page
// (/dashboard/applications/:stage) in a new tab, with every job in full.
export default function JobTracker() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const { stage: stageId } = useParams();
  const [searchParams] = useSearchParams();
  // The stage page being shown, or null for the board
  const stage = COLUMNS.find((column) => column.id === stageId) || null;
  const [applications, setApplications] = useState([]);
  const [max, setMax] = useState(200);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState(() => searchParams.get("q") || "");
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
  // Today, kept current: "Tomorrow" becomes "Today", and passed interviews
  // drop out of the order, without a reload
  const [today, setToday] = useState(localToday);
  useEffect(() => {
    const timer = setInterval(() => setToday(localToday()), 60000);
    return () => clearInterval(timer);
  }, []);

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
    // The stage's date, if it has none yet, is today here
    const changes = { status };
    const dateField = STAGE_DATES[status];
    if (dateField && !item[dateField]) changes[dateField] = localToday();
    replace({ ...item, ...changes, statusChangedAt: new Date().toISOString() });
    try {
      const { data } = await updateApplication(item._id, changes);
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

  // The parts every job shows, in a full card or a one-line row
  const dragProps = (item) => ({
    draggable: true,
    onDragStart: (event) => {
      event.dataTransfer.effectAllowed = "move";
      setDragging(item._id);
    },
    onDragEnd: () => {
      setDragging("");
      setOver("");
    }
  });

  const moveMenu = (item) => (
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
        <Dropdown.Divider />
        {/* The Cover Letter Writer, filled in with this job */}
        <Dropdown.Item as={Link} to={`/dashboard/cover-letter?application=${item._id}`}>
          <i className="bi bi-envelope-paper me-2" aria-hidden="true" />Write a cover letter
        </Dropdown.Item>
        {/* Career Prep, for this job */}
        <Dropdown.Item as={Link} to={`/dashboard/career-prep?application=${item._id}`}>
          <i className="bi bi-chat-square-quote me-2" aria-hidden="true" />Prepare for the interview
        </Dropdown.Item>
        <Dropdown.Item as={Link} to={`/dashboard/career-prep?tab=skills&application=${item._id}`}>
          <i className="bi bi-signpost-split me-2" aria-hidden="true" />Plan the missing skills
        </Dropdown.Item>
      </Dropdown.Menu>
    </Dropdown>
  );

  const scoreBadge = (item) => item.check && typeof item.check.overall === "number" && (
    <Badge bg={scoreVariant(item.check.overall)} title={`Resume Check: ${item.check.overall}% match${typeof item.check.atsScore === "number" ? `, ATS ${item.check.atsScore}%` : ""}`}>
      <i className="bi bi-bullseye me-1" aria-hidden="true" />{item.check.overall}%
    </Badge>
  );

  // When an upcoming interview is
  const interviewChip = (item) => {
    const when = interviewWhen(item, today);
    return when && (
      <span className={`jt-when${when.soon ? " jt-soon" : ""}`} title={`Interview ${dayText(item.interviewOn)}`}>
        <i className="bi bi-calendar-event me-1" aria-hidden="true" />{when.text}
      </span>
    );
  };

  const avatar = (item) => <span className="jt-avatar" aria-hidden="true">{item.company.trim().charAt(0).toUpperCase()}</span>;

  // On the board: one line per job
  const row = (item) => (
    <article key={item._id} className={`jt-card jt-row${dragging === item._id ? " jt-dragging" : ""}`} {...dragProps(item)}>
      <button type="button" className="jt-row-open" onClick={() => setModal({ application: item })} aria-label={`Open ${item.role} at ${item.company}`} title={`${item.company} · ${item.role}`}>
        {avatar(item)}
        <span className="jt-row-text">
          <span className="jt-company">{item.company}</span>
          <span className="jt-row-role">{item.role}</span>
        </span>
      </button>
      {interviewChip(item)}
      {scoreBadge(item)}
      {moveMenu(item)}
    </article>
  );

  // On a stage's page: everything about the job
  const card = (item) => (
    <article key={item._id} className={`jt-card${dragging === item._id ? " jt-dragging" : ""}`} {...dragProps(item)}>
      <button type="button" className="jt-card-open" onClick={() => setModal({ application: item })} aria-label={`Open ${item.role} at ${item.company}`}>
        {avatar(item)}
        <span className="jt-card-text">
          <span className="jt-company">{item.company}</span>
          <span className="jt-role">{item.role}</span>
          {item.location && <span className="jt-meta"><i className="bi bi-geo-alt me-1" aria-hidden="true" />{item.location}</span>}
          {cardDate(item) && <span className="jt-meta"><i className="bi bi-calendar3 me-1" aria-hidden="true" />{cardDate(item)}</span>}
          {interviewWhen(item, today) && <span className="jt-meta-chip">{interviewChip(item)}</span>}
          {payText(item).length > 0 && <span className="jt-pay"><i className="bi bi-cash-coin me-1" aria-hidden="true" />{payText(item).join(" · ")}</span>}
        </span>
      </button>
      <div className="jt-tags">
        {scoreBadge(item)}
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
          {moveMenu(item)}
        </span>
      </div>
    </article>
  );

  if (stageId && !stage) {
    return (
      <Alert variant="warning">
        There's no "{stageId}" stage. <Link to="/dashboard/applications">Open the Job Tracker</Link>
      </Alert>
    );
  }

  return (
    <div className="container-fluid px-0 jt-page">
      <div className="d-flex justify-content-between align-items-end flex-wrap gap-3 mb-3">
        <div>
          <h1 className="fw-bold mb-1">{stage ? stage.label : "Job Tracker"}</h1>
          <p className="text-secondary mb-0">
            {stage
              ? `${stage.hint} · ${counts[stage.id]} job${counts[stage.id] === 1 ? "" : "s"}`
              : applications.length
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
          <Button onClick={() => setModal({ prefill: stage ? { status: stage.id } : {} })} disabled={full}>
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
        {/* Each stage's page; the one open is marked */}
        <nav className="jt-stages" aria-label="Stages">
          {COLUMNS.map((column) => (
            <Link
              key={column.id}
              to={stage?.id === column.id ? "/dashboard/applications" : stagePath(column.id, search)}
              className={`jt-stage jt-${column.id}${stage?.id === column.id ? " jt-current" : ""}`}
              aria-current={stage?.id === column.id ? "page" : undefined}
              title={stage?.id === column.id ? "Back to the board" : `Every job in ${column.label}`}
            >
              <i className={`bi ${column.icon}`} aria-hidden="true" />
              <span className="jt-stage-label">{column.label}</span>
              <span className="jt-stage-count" aria-label={`${counts[column.id]} ${column.label}`}>{counts[column.id]}</span>
            </Link>
          ))}
        </nav>
        <div className={`jt-board${stage ? " jt-focused" : ""}`} role="list" aria-label={stage ? `${stage.label} jobs` : "Job application board"}>
          {(stage ? [stage] : COLUMNS).map((column) => {
            const cards = shown.filter((item) => item.status === column.id).sort(byNextInterview(today));
            const hidden = stage ? 0 : Math.max(0, cards.length - PREVIEW);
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
                  {(() => {
                    const title = (
                      <>
                        <span className="jt-column-icon" aria-hidden="true"><i className={`bi ${column.icon}`} /></span>
                        <div className="jt-column-title">
                          <h2 className="h6 mb-0">{column.label}{!stage && <i className="bi bi-chevron-right jt-column-go" aria-hidden="true" />}</h2>
                          <span className="jt-column-hint">{column.hint}</span>
                        </div>
                      </>
                    );
                    // On the board, the header opens the stage's own page
                    return stage ? <div className="jt-column-link">{title}</div> : (
                      <Link to={stagePath(column.id, search)} className="jt-column-link" title={`Every job in ${column.label}`}>{title}</Link>
                    );
                  })()}
                  <span className="jt-count">{cards.length}</span>
                  <button type="button" className="jt-add" disabled={full} onClick={() => setModal({ prefill: { status: column.id } })} aria-label={`Add a job to ${column.label}`}>
                    <i className="bi bi-plus-lg" />
                  </button>
                </header>

                <div className={stage ? "jt-cards" : "jt-rows"}>
                  {cards.length === 0 && <p className="jt-empty">{search ? "No matches" : "Nothing here yet"}</p>}
                  {stage ? cards.map(card) : cards.slice(0, PREVIEW).map(row)}
                </div>
                {hidden > 0 && (
                  <Link to={stagePath(column.id, search)} target="_blank" rel="noopener" className="jt-more" title={`Every job in ${column.label}, in a new tab`}>
                    +{hidden} more<i className="bi bi-box-arrow-up-right ms-2" aria-hidden="true" />
                  </Link>
                )}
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
