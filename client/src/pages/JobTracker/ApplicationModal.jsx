import { useState } from "react";
import { Alert, Badge, Button, Col, Form, Modal, Row } from "react-bootstrap";

import CharCount from "../Common/CharCount";
import { RESUME_DESIGNS } from "../Resumes/resumeDesigns";
import { COLUMNS, TRACKER_LIMITS, scoreVariant } from "./trackerOptions";

const emptyForm = { company: "", role: "", jobUrl: "", location: "", status: "saved", appliedOn: "", interviewOn: "", decidedOn: "", resumeId: "", matchLogId: "", notes: "" };

const logLabel = (log) => {
  const job = [log.jobTitle, log.company].filter(Boolean).join(" at ") || log.fileName || "A job";
  const day = new Date(log.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${job} · ${typeof log.overall === "number" ? `${log.overall}% match` : "no score"} · ${day}`;
};

// Add or edit a job application. logs: the Log Book's Resume Checks, to copy a
// score from. prefill: a new card's details (from a Resume Check, or a column)
export default function ApplicationModal({ show, application, prefill, logs, onHide, onSave, onDelete }) {
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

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
      notes: application.notes || ""
    } : { ...emptyForm, ...prefill });
    setError("");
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
      notes: form.notes.trim()
    };
    // Only a change of Resume Check is sent: the kept copy stays otherwise
    const before = application?.check?.logId || "";
    if (form.matchLogId !== before) payload.matchLogId = form.matchLogId || null;
    try {
      await onSave(payload);
      onHide();
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Unable to save the application");
    } finally {
      setSaving(false);
    }
  };

  const kept = application?.check;
  const keptInLog = kept && logs.some((log) => log.id === kept.logId);

  return (
    <Modal show={show} onShow={handleShow} onHide={saving ? undefined : onHide} centered size="lg" backdrop={saving ? "static" : true} keyboard={!saving}>
      <Form onSubmit={submit}>
        <Modal.Header closeButton={!saving}>
          <Modal.Title>{application ? "Edit Application" : "Add Application"}</Modal.Title>
        </Modal.Header>

        <Modal.Body>
          {error && <Alert variant="danger">{error}</Alert>}

          <Row className="g-3 mb-3">
            <Col md={6}>
              <Form.Group controlId="application-company">
                <Form.Label>Company *</Form.Label>
                <Form.Control name="company" value={form.company} onChange={change} required maxLength={TRACKER_LIMITS.company} placeholder="Ex: Acme" autoFocus />
              </Form.Group>
            </Col>
            <Col md={6}>
              <Form.Group controlId="application-role">
                <Form.Label>Job title *</Form.Label>
                <Form.Control name="role" value={form.role} onChange={change} required maxLength={TRACKER_LIMITS.role} placeholder="Ex: Machine Learning Engineer" />
              </Form.Group>
            </Col>
            <Col md={6}>
              <Form.Group controlId="application-link">
                <Form.Label>Job link</Form.Label>
                <Form.Control type="url" name="jobUrl" value={form.jobUrl} onChange={change} maxLength={2048} placeholder="https://..." />
              </Form.Group>
            </Col>
            <Col md={6}>
              <Form.Group controlId="application-location">
                <Form.Label>Location</Form.Label>
                <Form.Control name="location" value={form.location} onChange={change} maxLength={TRACKER_LIMITS.location} placeholder="Ex: Remote, Austin TX" />
              </Form.Group>
            </Col>
          </Row>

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
          <Form.Text className="d-block mb-3 mt-n2">Moving a card to a stage fills in that stage's date with today, if it's empty.</Form.Text>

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
                  From JobPilot's Log Book. The score is copied to this card, so it stays after the Log Book clears (72 hours).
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
