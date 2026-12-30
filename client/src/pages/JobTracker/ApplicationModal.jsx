import { useRef, useState } from "react";
import { Alert, Badge, Button, Col, Form, InputGroup, Modal, Row, Spinner } from "react-bootstrap";
import { getJobFromUrl } from "../../api/resumeApi";

import CharCount from "../Common/CharCount";
import { RESUME_DESIGNS } from "../Resumes/resumeDesigns";
import { COLUMNS, MAX_RESUME_FILE_BYTES, PAY_LIMITS, RESUME_FILE_TYPES, STAGE_DATES, TRACKER_LIMITS, localToday, scoreVariant } from "./trackerOptions";

const emptyForm = { company: "", role: "", jobUrl: "", location: "", status: "saved", appliedOn: "", interviewOn: "", decidedOn: "", resumeId: "", matchLogId: "", notes: "", jobDescription: "", salaryMin: "", salaryMax: "", rateMin: "", rateMax: "" };
const PAY_FIELDS = ["salaryMin", "salaryMax", "rateMin", "rateMax"];
const payValue = (text) => (String(text).trim() === "" ? null : Number(text));

// A posting's pay as the card's fields: yearly salary or hourly rate, in
// whole dollars (cents for a rate). Monthly and weekly pay become yearly.
function payFields(salary) {
  if (!salary) return {};
  const yearly = { year: 1, month: 12, week: 52 }[salary.period];
  if (yearly) {
    const [min, max] = [salary.min, salary.max].map((value) => Math.round(value * yearly));
    return max <= PAY_LIMITS.salary ? { salaryMin: String(min), salaryMax: String(max) } : {};
  }
  if (salary.period === "hour" && salary.max <= PAY_LIMITS.rate) {
    return { rateMin: String(Math.round(salary.min * 100) / 100), rateMax: String(Math.round(salary.max * 100) / 100) };
  }
  return {};
}

const sizeText = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const isResumeFile = (file) => /\.(pdf|docx)$/i.test(file.name);

const logLabel = (log) => {
  const job = [log.jobTitle, log.company].filter(Boolean).join(" at ") || log.fileName || "A job";
  const day = new Date(log.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${job} · ${typeof log.overall === "number" ? `${log.overall}% match` : "no score"} · ${day}`;
};

// Add or edit a job application. logs: the Log Book's Resume Checks, to copy a
// score from. prefill: a new card's details (from a Resume Check, or a column).
// onSave(payload, fileChange): fileChange is { upload: File }, { remove: true }
// or null. onOpenFile(application) shows the resume file kept on a card.
export default function ApplicationModal({ show, application, prefill, logs, onHide, onSave, onDelete, onOpenFile }) {
  const [form, setForm] = useState(emptyForm);
  // A resume file chosen to upload, or the kept one marked for removal
  const [newFile, setNewFile] = useState(null);
  const [removeFile, setRemoveFile] = useState(false);
  const fileInput = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Reading the job link: null, "reading", or { ok, text }
  const [linkRead, setLinkRead] = useState(null);

  const handleShow = () => {
    setForm(application ? {
      company: application.company,
      role: application.role,
      jobUrl: application.jobUrl || "",
      location: application.location || "",
      status: application.status,
      appliedOn: application.appliedOn || "",
      interviewOn: application.interviewOn || "",
      decidedOn: application.decidedOn || "",
      resumeId: application.resume?.designId || "",
      // The kept copy stays unless a different check is chosen
      matchLogId: application.check?.logId || "",
      notes: application.notes || "",
      jobDescription: application.jobDescription || "",
      ...Object.fromEntries(PAY_FIELDS.map((field) => [field, application[field] ?? ""]))
    } : { ...emptyForm, ...prefill });
    setNewFile(null);
    setRemoveFile(false);
    setError("");
    setLinkRead(null);
  };

  // Fills the fields still empty from the job link's posting; what's typed stays
  const readLink = async () => {
    if (!form.jobUrl.trim() || linkRead === "reading") return;
    setLinkRead("reading");
    try {
      const { data } = await getJobFromUrl(form.jobUrl.trim());
      const { job } = data;
      const found = {
        company: job.company.slice(0, TRACKER_LIMITS.company),
        role: job.jobTitle.slice(0, TRACKER_LIMITS.role),
        location: job.location.slice(0, TRACKER_LIMITS.location),
        jobDescription: job.jobDescription.slice(0, TRACKER_LIMITS.jobDescription),
        ...payFields(job.salary)
      };
      // Only the fields that are empty now (and still empty when it's applied)
      const filled = Object.keys(found).filter((field) => found[field] && !String(form[field]).trim());
      setForm((previous) => ({
        ...previous,
        ...Object.fromEntries(filled.filter((field) => !String(previous[field]).trim()).map((field) => [field, found[field]]))
      }));
      const names = { company: "company", role: "job title", location: "location", jobDescription: "job description", salaryMin: "pay", rateMin: "pay" };
      const list = [...new Set(filled.map((field) => names[field]).filter(Boolean))];
      const listed = list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0];
      setLinkRead({ ok: true, text: list.length ? `Filled in the ${listed} from the posting.` : "Read the posting; every field it has was already filled in." });
    } catch (err) {
      setLinkRead({ ok: false, text: err.response?.data?.message || "That job posting couldn't be read." });
    }
  };

  const change = (event) => {
    const { name, value } = event.target;
    setForm((previous) => ({ ...previous, [name]: value }));
  };

  // A Resume Check fills in the job when the card is still empty
  const chooseCheck = (event) => {
    const log = logs.find((item) => item.id === event.target.value);
    setForm((previous) => ({
      ...previous,
      matchLogId: event.target.value,
      company: previous.company || log?.company || "",
      role: previous.role || log?.jobTitle || ""
    }));
  };

  const chooseFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!isResumeFile(file)) return setError("Upload the resume as a PDF or DOCX file.");
    if (file.size > MAX_RESUME_FILE_BYTES) return setError("The resume file is too large (maximum 10 MB).");
    setError("");
    setNewFile(file);
    setRemoveFile(false);
  };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    const design = RESUME_DESIGNS.find((item) => item.id === form.resumeId);
    const payload = {
      company: form.company.trim(),
      role: form.role.trim(),
      jobUrl: form.jobUrl.trim(),
      location: form.location.trim(),
      status: form.status,
      appliedOn: form.appliedOn || null,
      interviewOn: form.interviewOn || null,
      decidedOn: form.decidedOn || null,
      resume: design ? { designId: design.id, name: design.name } : null,
      notes: form.notes.trim(),
      jobDescription: form.jobDescription.trim(),
      ...Object.fromEntries(PAY_FIELDS.map((field) => [field, payValue(form[field])]))
    };
    // Only a change of Resume Check is sent: the kept copy stays otherwise
    const before = application?.check?.logId || "";
    if (form.matchLogId !== before) payload.matchLogId = form.matchLogId || null;
    // Reaching a stage dates it today, here (not the server's UTC day)
    const dateField = STAGE_DATES[payload.status];
    if (dateField && !payload[dateField] && payload.status !== application?.status) payload[dateField] = localToday();
    try {
      await onSave(payload, newFile ? { upload: newFile } : removeFile ? { remove: true } : null);
      onHide();
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Unable to save the application");
    } finally {
      setSaving(false);
    }
  };

  const kept = application?.check;
  const keptInLog = kept && logs.some((log) => log.id === kept.logId);
  const keptFile = application?.file && !removeFile && !newFile ? application.file : null;

  return (
    <Modal show={show} onShow={handleShow} onHide={saving ? undefined : onHide} centered size="lg" backdrop={saving ? "static" : true} keyboard={!saving}>
      <Form onSubmit={submit}>
        <Modal.Header closeButton={!saving}>
          <Modal.Title>{application ? "Edit Application" : "Add Application"}</Modal.Title>
        </Modal.Header>

        <Modal.Body>
          {error && <Alert variant="danger">{error}</Alert>}

          <Row className="g-3 mb-3">
            <Col xs={12}>
              <Form.Group controlId="application-link">
                <Form.Label>Job link</Form.Label>
                <InputGroup>
                  <Form.Control
                    type="url"
                    name="jobUrl"
                    value={form.jobUrl}
                    onChange={change}
                    maxLength={2048}
                    placeholder="https://..."
                    autoFocus={!application}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        readLink();
                      }
                    }}
                  />
                  <Button variant="outline-primary" onClick={readLink} disabled={!form.jobUrl.trim() || linkRead === "reading"}>
                    {linkRead === "reading" ? <><Spinner size="sm" className="me-1" />Reading…</> : <><i className="bi bi-download me-1" aria-hidden="true" />Get details</>}
                  </Button>
                </InputGroup>
                {linkRead && linkRead !== "reading"
                  ? <Form.Text className={linkRead.ok ? "text-success" : "text-danger"} role="status">{linkRead.text}</Form.Text>
                  : <Form.Text>Paste the posting's link and press Get details to fill in the empty fields below (Greenhouse, Lever, Ashby and most careers pages; not LinkedIn or Indeed).</Form.Text>}
              </Form.Group>
            </Col>
            <Col md={6}>
              <Form.Group controlId="application-company">
                <Form.Label>Company *</Form.Label>
                <Form.Control name="company" value={form.company} onChange={change} required maxLength={TRACKER_LIMITS.company} placeholder="Ex: Acme" />
              </Form.Group>
            </Col>
            <Col md={6}>
              <Form.Group controlId="application-role">
                <Form.Label>Job title *</Form.Label>
                <Form.Control name="role" value={form.role} onChange={change} required maxLength={TRACKER_LIMITS.role} placeholder="Ex: Machine Learning Engineer" />
              </Form.Group>
            </Col>
            <Col md={6}>
              <Form.Group controlId="application-location">
                <Form.Label>Location</Form.Label>
                <Form.Control name="location" value={form.location} onChange={change} maxLength={TRACKER_LIMITS.location} placeholder="Ex: Remote, Austin TX" />
              </Form.Group>
            </Col>
          </Row>

          <fieldset className="mb-3">
            <legend className="form-label fs-6 mb-2">Pay <span className="text-secondary fw-normal">(optional, US dollars)</span></legend>
            <Row className="g-3">
              {[
                ["salaryMin", "Salary min", "Ex: 120000", "/yr", PAY_LIMITS.salary, 1000],
                ["salaryMax", "Salary max", "Ex: 150000", "/yr", PAY_LIMITS.salary, 1000],
                ["rateMin", "Rate min", "Ex: 60", "/hr", PAY_LIMITS.rate, 0.01],
                ["rateMax", "Rate max", "Ex: 75", "/hr", PAY_LIMITS.rate, 0.01]
              ].map(([name, label, placeholder, unit, max, step]) => (
                <Col xs={6} md={3} key={name}>
                  <Form.Group controlId={`application-${name}`}>
                    <Form.Label className="small mb-1">{label}</Form.Label>
                    <InputGroup size="sm">
                      <InputGroup.Text>$</InputGroup.Text>
                      <Form.Control type="number" inputMode="decimal" min={0} max={max} step={step} name={name} value={form[name]} onChange={change} placeholder={placeholder} />
                      <InputGroup.Text>{unit}</InputGroup.Text>
                    </InputGroup>
                  </Form.Group>
                </Col>
              ))}
            </Row>
          </fieldset>

          <Row className="g-3 mb-3">
            <Col md={3}>
              <Form.Group controlId="application-status">
                <Form.Label>Stage</Form.Label>
                <Form.Select name="status" value={form.status} onChange={change}>
                  {COLUMNS.map((column) => <option key={column.id} value={column.id}>{column.label}</option>)}
                </Form.Select>
              </Form.Group>
            </Col>
            <Col md={3}>
              <Form.Group controlId="application-applied">
                <Form.Label>Applied on</Form.Label>
                <Form.Control type="date" name="appliedOn" value={form.appliedOn} onChange={change} />
              </Form.Group>
            </Col>
            <Col md={3}>
              <Form.Group controlId="application-interview">
                <Form.Label>Interview on</Form.Label>
                <Form.Control type="date" name="interviewOn" value={form.interviewOn} onChange={change} />
              </Form.Group>
            </Col>
            <Col md={3}>
              <Form.Group controlId="application-decided">
                <Form.Label>Offer / outcome on</Form.Label>
                <Form.Control type="date" name="decidedOn" value={form.decidedOn} onChange={change} />
              </Form.Group>
            </Col>
          </Row>
          <Form.Text className="d-block mb-3 mt-n2">Moving a card to Applied, Offer or Rejected fills in that date with today, if it's empty. Set the interview date yourself: jobs are ordered by the soonest interview.</Form.Text>

          <Row className="g-3 mb-3">
            <Col md={6}>
              <Form.Group controlId="application-resume">
                <Form.Label>Resume version sent</Form.Label>
                <Form.Select name="resumeId" value={form.resumeId} onChange={change}>
                  <option value="">Not recorded</option>
                  {RESUME_DESIGNS.map((design) => <option key={design.id} value={design.id}>{design.name}</option>)}
                </Form.Select>
                <Form.Text>The design from My Resumes you sent.</Form.Text>
              </Form.Group>
            </Col>
            <Col md={6}>
              <Form.Group controlId="application-check">
                <Form.Label>Resume Check score</Form.Label>
                <Form.Select name="matchLogId" value={form.matchLogId} onChange={chooseCheck}>
                  <option value="">None</option>
                  {kept && !keptInLog && <option value={kept.logId}>Kept: {kept.overall}% match ({[kept.jobTitle, kept.company].filter(Boolean).join(" at ") || "this job"})</option>}
                  {logs.map((log) => <option key={log.id} value={log.id}>{logLabel(log)}</option>)}
                </Form.Select>
                <Form.Text>
                  From JobPilot's Log Book. The score is copied to this card, so it stays after the Log Book entry expires (24 hours on Free, 72 on Pro, unless saved).
                </Form.Text>
                {kept && form.matchLogId === kept.logId && (
                  <div className="d-flex gap-2 mt-2">
                    <Badge bg={scoreVariant(kept.overall)}>{kept.overall}% match</Badge>
                    {typeof kept.atsScore === "number" && <Badge bg="secondary">ATS {kept.atsScore}%</Badge>}
                  </div>
                )}
              </Form.Group>
            </Col>
          </Row>

          <Form.Group controlId="application-resume-file" className="mb-3">
            <Form.Label>Resume file sent <span className="text-secondary fw-normal">(optional)</span></Form.Label>
            <input ref={fileInput} id="application-resume-file" type="file" accept={RESUME_FILE_TYPES} className="d-none" onChange={chooseFile} />
            <div className="jt-file border rounded p-2 d-flex align-items-center gap-2 flex-wrap">
              {newFile ? (
                <>
                  <i className="bi bi-file-earmark-arrow-up text-primary fs-5" aria-hidden="true" />
                  <span className="text-truncate">{newFile.name}</span>
                  <span className="text-secondary small">{sizeText(newFile.size)} · uploads when you save</span>
                  <Button size="sm" variant="link" className="ms-auto" onClick={() => setNewFile(null)}>Undo</Button>
                </>
              ) : keptFile ? (
                <>
                  <i className={`bi ${keptFile.mimeType === "application/pdf" ? "bi-file-earmark-pdf text-danger" : "bi-file-earmark-word text-primary"} fs-5`} aria-hidden="true" />
                  <Button size="sm" variant="link" className="p-0 text-truncate" onClick={() => onOpenFile(application)}>{keptFile.originalName || "Resume"}</Button>
                  {keptFile.size ? <span className="text-secondary small">{sizeText(keptFile.size)}</span> : null}
                  <span className="ms-auto d-flex gap-1">
                    <Button size="sm" variant="outline-secondary" onClick={() => fileInput.current?.click()}>Replace</Button>
                    <Button size="sm" variant="outline-danger" onClick={() => setRemoveFile(true)} aria-label="Remove the resume file">
                      <i className="bi bi-x-lg" />
                    </Button>
                  </span>
                </>
              ) : (
                <>
                  <Button size="sm" variant="outline-primary" onClick={() => fileInput.current?.click()}>
                    <i className="bi bi-upload me-1" />Upload resume
                  </Button>
                  <span className="text-secondary small">
                    {removeFile ? <>Removed when you save · <Button size="sm" variant="link" className="p-0 align-baseline" onClick={() => setRemoveFile(false)}>Undo</Button></> : "PDF or DOCX, up to 10 MB"}
                  </span>
                </>
              )}
            </div>
            <Form.Text>The exact file you sent, kept with this job.</Form.Text>
          </Form.Group>

          <Form.Group controlId="application-description" className="mb-3">
            <Form.Label>Job description <span className="text-secondary fw-normal">(optional)</span></Form.Label>
            <Form.Control as="textarea" rows={6} name="jobDescription" value={form.jobDescription} onChange={change} maxLength={TRACKER_LIMITS.jobDescription} placeholder="Paste the job post: postings often come down once a role is filled." />
            <CharCount value={form.jobDescription} max={TRACKER_LIMITS.jobDescription} />
          </Form.Group>

          <Form.Group controlId="application-notes">
            <Form.Label>Notes</Form.Label>
            <Form.Control as="textarea" rows={4} name="notes" value={form.notes} onChange={change} maxLength={TRACKER_LIMITS.notes} placeholder="Recruiter, salary range, next steps..." />
            <CharCount value={form.notes} max={TRACKER_LIMITS.notes} />
          </Form.Group>
        </Modal.Body>

        <Modal.Footer className="justify-content-between">
          <div>
            {application && (
              <Button variant="outline-danger" disabled={saving} onClick={() => onDelete(application)}>
                <i className="bi bi-trash me-1" />Delete
              </Button>
            )}
          </div>
          <div className="d-flex gap-2">
            <Button variant="outline-secondary" disabled={saving} onClick={onHide}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? "Saving..." : "Save"}</Button>
          </div>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
