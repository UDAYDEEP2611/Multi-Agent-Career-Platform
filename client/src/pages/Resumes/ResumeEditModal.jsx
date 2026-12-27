import { useState } from "react";
import { Alert, Button, Form, Modal, Spinner } from "react-bootstrap";

import { BULLET_SECTIONS, CONTACT_FIELDS, ENTRY_FIELDS, SELECT_FIELDS, deleteChange, editChange, removeChange, requiredField, restoreChange } from "./resumeEdits";

const TITLES = {
  contact: "Name and contact details",
  summary: "Summary",
  experience: "Experience",
  education: "Education",
  projects: "Project",
  volunteering: "Volunteering",
  achievements: "Achievement",
  certifications: "Certification",
  publications: "Publication",
  patents: "Patent",
  interests: "Interest",
  courses: "Course",
  languages: "Language",
  testScores: "Test score",
  skills: "Skill"
};

const LONG_FIELDS = ["summary", "description"];

function BulletFields({ bullets, onChange }) {
  return (
    <fieldset className="mb-2">
      <legend className="small fw-semibold mb-2 fs-6">Bullet points</legend>
      {bullets.map((bullet, index) => (
        <div key={index} className="d-flex gap-2 mb-2">
          <Form.Control
            as="textarea"
            rows={2}
            value={bullet}
            aria-label={`Bullet ${index + 1}`}
            onChange={(event) => onChange(bullets.map((item, i) => (i === index ? event.target.value : item)))}
          />
          <Button
            variant="outline-danger"
            size="sm"
            className="align-self-start"
            aria-label={`Remove bullet ${index + 1}`}
            onClick={() => onChange(bullets.filter((_, i) => i !== index))}
          >
            <i className="bi bi-trash" aria-hidden="true" />
          </Button>
        </div>
      ))}
      <Button variant="outline-secondary" size="sm" onClick={() => onChange([...bullets, ""])}>
        <i className="bi bi-plus-lg me-1" aria-hidden="true" />Add a bullet
      </Button>
    </fieldset>
  );
}

// Adds, edits or removes one part of the designed resumes. Every keystroke
// goes to the page behind (onPreview), Save stores it for every resume
// design (onSave), and Cancel leaves the resumes as they were.
// target: { section, id, added, isNew }; start: { values, original } from
// editableValues (or blank values for a new entry). designId: the resume
// being edited, the only one an entry is removed from.
export default function ResumeEditModal({ target, start, designId, onPreview, onSave, onClose }) {
  const [values, setValues] = useState(start.values);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const change = (next) => {
    setValues(next);
    onPreview(editChange(target, next, start.original, start.values));
  };

  const save = async (settingsChange) => {
    setSaving(true);
    setError("");
    try {
      await onSave(settingsChange);
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || "Your changes couldn't be saved. Please try again.");
      setSaving(false);
    }
  };

  const cancel = () => {
    onPreview(null);
    onClose();
  };

  const fields = target.section === "contact"
    ? CONTACT_FIELDS
    : target.section === "summary" ? [["summary", "Summary"]] : ENTRY_FIELDS[target.section];
  const isEntry = Boolean(ENTRY_FIELDS[target.section]);
  // Edited before: the portfolio's own text can be put back
  const edited = !target.added && JSON.stringify(start.values) !== JSON.stringify(start.original);
  // An entry written here needs at least its title (a skill, its name)
  const required = isEntry ? requiredField(target.section) : "";
  const missingTitle = target.added && !values[required].trim();

  return (
    <Modal
      show
      onHide={cancel}
      dialogClassName="rd-edit-dialog"
      backdropClassName="rd-edit-backdrop"
      scrollable
      aria-labelledby="rd-edit-title"
    >
      <Modal.Header closeButton>
        <Modal.Title id="rd-edit-title" as="h2" className="h5">
          <i className={`bi ${target.isNew ? "bi-plus-square" : "bi-pencil-square"} me-2`} aria-hidden="true" />
          {target.isNew ? "Add" : "Edit"} {TITLES[target.section]}
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <p className="small text-muted">
          <i className="bi bi-lightning-charge me-1" aria-hidden="true" />
          {target.added
            ? "It shows on the resume as you type. Saving adds it to every resume design; your profile and portfolio don't change."
            : "Changes show on the resume as you type. Saving changes every resume design; your profile and portfolio keep the original."}
        </p>
        {error && <Alert variant="danger" className="py-2 small">{error}</Alert>}
        {fields.map(([field, label]) => (
          <Form.Group key={field} className="mb-3" controlId={`rd-field-${field}`}>
            <Form.Label className="small fw-semibold">
              {label}{target.added && field === required && <span className="text-danger"> *</span>}
            </Form.Label>
            {SELECT_FIELDS[field] ? (
              <Form.Select value={values[field]} onChange={(event) => change({ ...values, [field]: event.target.value })}>
                {SELECT_FIELDS[field].map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </Form.Select>
            ) : (
              <Form.Control
                as={LONG_FIELDS.includes(field) ? "textarea" : "input"}
                rows={field === "summary" && target.section === "summary" ? 7 : LONG_FIELDS.includes(field) ? 3 : undefined}
                value={values[field]}
                placeholder={field === "name" || (target.added && field === required) ? "" : "Empty: left off the resume"}
                required={target.added && field === required}
                onChange={(event) => change({ ...values, [field]: event.target.value })}
              />
            )}
          </Form.Group>
        ))}
        {BULLET_SECTIONS.includes(target.section) && (
          <BulletFields bullets={values.bullets} onChange={(bullets) => change({ ...values, bullets })} />
        )}
      </Modal.Body>
      <Modal.Footer className="justify-content-between">
        <div className="d-flex flex-wrap gap-3">
          {isEntry && !target.isNew && (
            <Button
              variant="link"
              className="px-0 text-danger text-decoration-none"
              disabled={saving}
              title="Takes it off this resume only; your other resumes keep it"
              onClick={() => save(removeChange(target, designId))}
            >
              <i className="bi bi-eye-slash me-1" aria-hidden="true" />Remove from this resume
            </Button>
          )}
          {target.added && !target.isNew && (
            <Button
              variant="link"
              className="px-0 text-danger text-decoration-none"
              disabled={saving}
              title="Deletes what you wrote here from every resume"
              onClick={() => save(deleteChange(target))}
            >
              <i className="bi bi-trash me-1" aria-hidden="true" />Delete from all resumes
            </Button>
          )}
          {edited && (
            <Button variant="link" className="px-0 text-decoration-none" disabled={saving} onClick={() => save(restoreChange(target))}>
              <i className="bi bi-arrow-counterclockwise me-1" aria-hidden="true" />Use the original
            </Button>
          )}
        </div>
        <div className="d-flex gap-2">
          <Button variant="outline-secondary" onClick={cancel} disabled={saving}>Cancel</Button>
          <Button
            onClick={() => save(editChange(target, values, start.original, start.values))}
            disabled={saving || missingTitle}
            title={missingTitle ? `Add ${target.section === "skills" ? "the skill's name" : "a title"} first` : undefined}
          >
            {saving ? <Spinner size="sm" className="me-1" /> : <i className="bi bi-check2 me-1" aria-hidden="true" />}Save
          </Button>
        </div>
      </Modal.Footer>
    </Modal>
  );
}
