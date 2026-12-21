import { useState } from "react";
import { Button, Form, Modal } from "react-bootstrap";
import { EXTRA_SECTIONS } from "./resumeTemplates";

// Edits one part of a built resume. Every keystroke goes straight to the
// resume, so the page behind updates as you type. Cancel puts back what
// was there when the modal opened.
//
// target: { section: "contact" | "summary" | "skills" | "interests" }
//      or { list: "experience" | "projects" | "education", id }
//      or { extra: "certifications" | "achievements" | ..., id }

const CONTACT_FIELDS = [
  ["name", "Name"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["location", "Location"],
  ["linkedin", "LinkedIn"],
  ["github", "GitHub"],
  ["portfolio", "Portfolio"]
];

const ITEM_FIELDS = {
  experience: [["title", "Job title"], ["organization", "Company"], ["location", "Location"], ["dates", "Dates"]],
  projects: [["title", "Project name"], ["dates", "Dates"]],
  education: [
    ["degree", "Degree"], ["fieldOfStudy", "Field of study"], ["institution", "School"],
    ["location", "Location"], ["dates", "Dates"], ["grade", "GPA / Grade"]
  ],
  certifications: [["title", "Certification"]],
  extra: [["title", "Title"], ["subtitle", "Organization or role"], ["dates", "Dates"], ["detail", "Description"]]
};

const LIST_TITLES = { experience: "Experience", projects: "Project", education: "Education" };

const PROFESSIONAL = "Professional Skills";

const parseList = (text) => text.split(",").map((part) => part.trim()).filter(Boolean);

// The entry the target points at, and a way to put a changed copy back
function locate(resume, target) {
  if (target.list) {
    return {
      item: resume[target.list].find((entry) => entry.id === target.id),
      put: (item) => ({ ...resume, [target.list]: resume[target.list].map((entry) => (entry.id === target.id ? item : entry)) })
    };
  }
  const extras = resume.extras || {};
  const list = extras[target.extra] || [];
  return {
    item: list.find((entry) => entry.id === target.id),
    put: (item) => ({
      ...resume,
      extras: { ...extras, [target.extra]: list.map((entry) => (entry.id === target.id ? item : entry)) }
    })
  };
}

// Skills as the labelled lines the resume shows
const skillGroups = (skills) => skills.groups || [
  { label: "Technical", skills: skills.technical },
  { label: PROFESSIONAL, skills: skills.soft }
];

function withGroups(skills, groups) {
  const soft = groups.find((group) => group.label === PROFESSIONAL)?.skills || [];
  const technical = groups.filter((group) => group.label !== PROFESSIONAL).flatMap((group) => group.skills);
  return skills.groups ? { ...skills, groups, technical, soft } : { ...skills, technical, soft };
}

// A comma-separated list; keeps what's typed so far, sends the parsed list
function ListField({ id, label, value, onChange, hint }) {
  const [text, setText] = useState(value.join(", "));
  return (
    <Form.Group className="mb-3" controlId={id}>
      <Form.Label className="small fw-semibold">{label}</Form.Label>
      <Form.Control
        as="textarea"
        rows={2}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          onChange(parseList(event.target.value));
        }}
      />
      {hint && <Form.Text>{hint}</Form.Text>}
    </Form.Group>
  );
}

function TextFields({ fields, value, onChange, prefix }) {
  return fields.map(([key, label]) => (
    <Form.Group key={key} className="mb-3" controlId={`${prefix}-${key}`}>
      <Form.Label className="small fw-semibold">{label}</Form.Label>
      <Form.Control
        as={key === "detail" ? "textarea" : "input"}
        rows={key === "detail" ? 2 : undefined}
        value={value[key] || ""}
        onChange={(event) => onChange({ ...value, [key]: event.target.value })}
      />
    </Form.Group>
  ));
}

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

function titleFor(target) {
  if (target.section === "contact") return "Name and contact details";
  if (target.section === "summary") return "Summary";
  if (target.section === "skills") return "Skills";
  if (target.section === "interests") return "Interests";
  if (target.list) return LIST_TITLES[target.list];
  return EXTRA_SECTIONS.find((section) => section.key === target.extra)?.title || "Section";
}

// Blank bullets and empty skill lines are dropped once editing is done
function tidy(resume, target) {
  if (target.section === "skills") {
    return { ...resume, skills: withGroups(resume.skills, skillGroups(resume.skills).filter((group) => group.skills.length)) };
  }
  if (!target.list && !target.extra) return resume;
  const { item, put } = locate(resume, target);
  if (!item?.bullets) return resume;
  return put({ ...item, bullets: item.bullets.map((bullet) => bullet.trim()).filter(Boolean) });
}

function EditFields({ resume, target, onChange }) {
  if (target.section === "contact") {
    return (
      <TextFields
        prefix="edit-contact"
        fields={CONTACT_FIELDS}
        value={resume.contact}
        onChange={(contact) => onChange({ ...resume, contact })}
      />
    );
  }

  if (target.section === "summary") {
    return (
      <Form.Group controlId="edit-summary">
        <Form.Label className="small fw-semibold">Summary</Form.Label>
        <Form.Control
          as="textarea"
          rows={7}
          value={resume.summary}
          onChange={(event) => onChange({ ...resume, summary: event.target.value })}
        />
      </Form.Group>
    );
  }

  if (target.section === "skills") {
    const groups = skillGroups(resume.skills);
    const setGroup = (index, group) =>
      onChange({ ...resume, skills: withGroups(resume.skills, groups.map((other, i) => (i === index ? group : other))) });

    return groups.map((group, index) => (
      <div key={index} className="resume-edit-group">
        <Form.Group className="mb-2" controlId={`edit-skill-label-${index}`}>
          <Form.Label className="small fw-semibold">Line {index + 1} label</Form.Label>
          <Form.Control value={group.label} onChange={(event) => setGroup(index, { ...group, label: event.target.value })} />
        </Form.Group>
        <ListField
          id={`edit-skill-list-${index}`}
          label="Skills"
          value={group.skills}
          hint="Separate skills with commas. Leave it empty to remove the line."
          onChange={(skills) => setGroup(index, { ...group, skills })}
        />
      </div>
    ));
  }

  if (target.section === "interests") {
    const extras = resume.extras || {};
    return (
      <ListField
        id="edit-interests"
        label="Interests"
        value={extras.interests || []}
        hint="Separate interests with commas."
        onChange={(interests) => onChange({ ...resume, extras: { ...extras, interests } })}
      />
    );
  }

  const { item, put } = locate(resume, target);
  if (!item) return <p className="text-muted mb-0">This entry is no longer on the resume.</p>;

  const fields = ITEM_FIELDS[target.list || (target.extra === "certifications" ? "certifications" : "extra")];
  const change = (next) => onChange(put(next));

  return (
    <>
      <TextFields prefix="edit-item" fields={fields} value={item} onChange={change} />
      {target.list === "education" && (
        <ListField
          id="edit-courses"
          label="Relevant coursework"
          value={item.courses || []}
          hint="Separate courses with commas."
          onChange={(courses) => change({ ...item, courses })}
        />
      )}
      {item.bullets && <BulletFields bullets={item.bullets} onChange={(bullets) => change({ ...item, bullets })} />}
    </>
  );
}

// editing: { target, before } while open; before is the resume to go back to
export default function ResumeEditModal({ editing, resume, onChange, onClose }) {
  // Untouched: nothing to save, so the job match isn't marked out of date
  const changed = resume !== editing.before;

  const done = () => {
    if (changed) onChange(tidy(resume, editing.target));
    onClose();
  };

  const cancel = () => {
    if (changed) onChange(editing.before);
    onClose();
  };

  return (
    <Modal
      show
      onHide={done}
      dialogClassName="resume-edit-dialog"
      backdropClassName="resume-edit-backdrop"
      scrollable
      aria-labelledby="resume-edit-title"
    >
      <Modal.Header closeButton>
        <Modal.Title id="resume-edit-title" as="h2" className="h5">
          <i className="bi bi-pencil-square me-2" aria-hidden="true" />Edit {titleFor(editing.target)}
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <p className="small text-muted">
          <i className="bi bi-lightning-charge me-1" aria-hidden="true" />Changes show on the resume as you type.
        </p>
        <EditFields resume={resume} target={editing.target} onChange={onChange} />
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-secondary" onClick={cancel}>Cancel</Button>
        <Button onClick={done}><i className="bi bi-check2 me-1" aria-hidden="true" />Done</Button>
      </Modal.Footer>
    </Modal>
  );
}
