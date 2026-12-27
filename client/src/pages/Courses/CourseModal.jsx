import { useState } from "react";
import { Alert, Button, CloseButton, Col, Form, Modal, Row } from "react-bootstrap";

import CharCount from "../Common/CharCount";
import VisibilityToggles from "../Common/VisibilityToggles";
import { COURSE_LIMITS, MONTHS, PROVIDERS } from "./courseOptions";

const emptyForm = { name: "", provider: "", completedMonth: "", completedYear: "", certificateUrl: "", skills: [], description: "" };
const thisYear = new Date().getFullYear();

// Add or edit a course: what it was, who ran it, when it was finished, the
// certificate, and the skills it taught
export default function CourseModal({ show, course, onHide, onSave }) {
  const [form, setForm] = useState(emptyForm);
  const [skillText, setSkillText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleShow = () => {
    setForm(course ? {
      name: course.name || "",
      provider: course.provider || "",
      completedMonth: course.completedMonth || "",
      completedYear: course.completedYear || "",
      certificateUrl: course.certificateUrl || "",
      skills: course.skills || [],
      description: course.description || ""
    } : emptyForm);
    setSkillText("");
    setError("");
  };

  const change = (event) => {
    const { name, value } = event.target;
    setForm((previous) => ({ ...previous, [name]: value }));
  };

  // "Python, SQL" or Enter adds them; the same skill twice is kept once
  const addSkills = (raw) => {
    const names = raw.split(",").map((name) => name.trim().replace(/\s+/g, " ")).filter(Boolean);
    if (!names.length) return;
    setForm((previous) => {
      const skills = [...previous.skills];
      for (const name of names) {
        if (skills.length < COURSE_LIMITS.skills && !skills.some((kept) => kept.toLowerCase() === name.toLowerCase())) skills.push(name.slice(0, COURSE_LIMITS.skill));
      }
      return { ...previous, skills };
    });
    setSkillText("");
  };

  const removeSkill = (name) => setForm((previous) => ({ ...previous, skills: previous.skills.filter((skill) => skill !== name) }));

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    // A skill still being typed counts too
    const pending = skillText.split(",").map((name) => name.trim()).filter(Boolean);
    try {
      await onSave({
        name: form.name.trim(),
        provider: form.provider.trim(),
        completedMonth: form.completedMonth ? Number(form.completedMonth) : null,
        completedYear: form.completedYear ? Number(form.completedYear) : null,
        certificateUrl: form.certificateUrl.trim(),
        skills: [...form.skills, ...pending].slice(0, COURSE_LIMITS.skills),
        description: form.description.trim()
      });
      onHide();
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Unable to save course");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal show={show} onShow={handleShow} onHide={saving ? undefined : onHide} centered size="lg" backdrop={saving ? "static" : true} keyboard={!saving}>
      <Form onSubmit={submit}>
        <Modal.Header closeButton={!saving}>
          <Modal.Title>{course ? "Edit Course" : "Add Course"}</Modal.Title>
        </Modal.Header>

        <Modal.Body>
          {course?._id && (
            <div className="d-flex align-items-center gap-2 mb-3 small text-secondary">
              Shows on
              <VisibilityToggles section="courses" item={course} />
            </div>
          )}
          {error && <Alert variant="danger">{error}</Alert>}

          <Form.Group className="mb-3" controlId="course-name">
            <Form.Label>Course name *</Form.Label>
            <Form.Control name="name" value={form.name} onChange={change} required maxLength={COURSE_LIMITS.name} placeholder="Ex: Machine Learning Specialization" autoFocus />
          </Form.Group>

          <Form.Group className="mb-3" controlId="course-provider">
            <Form.Label>Provider</Form.Label>
            <Form.Control name="provider" value={form.provider} onChange={change} maxLength={COURSE_LIMITS.provider} placeholder="Ex: Coursera, Udemy, a university" list="course-providers" />
            <datalist id="course-providers">
              {PROVIDERS.map((name) => <option key={name} value={name} />)}
            </datalist>
          </Form.Group>

          <Row className="g-3 mb-3">
            <Col sm={6}>
              <Form.Group controlId="course-month">
                <Form.Label>Completed (month)</Form.Label>
                <Form.Select name="completedMonth" value={form.completedMonth} onChange={change}>
                  <option value="">Month</option>
                  {MONTHS.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}
                </Form.Select>
              </Form.Group>
            </Col>
            <Col sm={6}>
              <Form.Group controlId="course-year">
                <Form.Label>Completed (year)</Form.Label>
                <Form.Select name="completedYear" value={form.completedYear} onChange={change} required={Boolean(form.completedMonth)}>
                  <option value="">Year</option>
                  {Array.from({ length: 60 }, (_, index) => thisYear + 1 - index).map((year) => <option key={year} value={year}>{year}</option>)}
                </Form.Select>
              </Form.Group>
            </Col>
          </Row>

          <Form.Group className="mb-3" controlId="course-certificate">
            <Form.Label>Certificate link</Form.Label>
            <Form.Control type="url" name="certificateUrl" value={form.certificateUrl} onChange={change} maxLength={2048} placeholder="https://coursera.org/verify/..." />
          </Form.Group>

          <Form.Group className="mb-3" controlId="course-skills">
            <Form.Label>Skills learned</Form.Label>
            {form.skills.length > 0 && (
              <div className="d-flex flex-wrap gap-2 mb-2">
                {form.skills.map((skill) => (
                  <span key={skill} className="badge rounded-pill bg-primary-subtle text-primary-emphasis border border-primary-subtle fw-medium d-inline-flex align-items-center gap-1 ps-3 pe-2">
                    {skill}
                    <CloseButton style={{ fontSize: "0.55rem" }} onClick={() => removeSkill(skill)} aria-label={`Remove ${skill}`} />
                  </span>
                ))}
              </div>
            )}
            <Form.Control
              value={skillText}
              onChange={(event) => (event.target.value.includes(",") ? addSkills(event.target.value) : setSkillText(event.target.value))}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addSkills(skillText);
                }
              }}
              onBlur={() => addSkills(skillText)}
              disabled={form.skills.length >= COURSE_LIMITS.skills}
              maxLength={COURSE_LIMITS.skill}
              placeholder={form.skills.length >= COURSE_LIMITS.skills ? `Up to ${COURSE_LIMITS.skills} skills` : "Type a skill and press Enter, or separate with commas"}
            />
          </Form.Group>

          <Form.Group controlId="course-description">
            <Form.Label>Short description</Form.Label>
            <Form.Control as="textarea" rows={3} name="description" value={form.description} onChange={change} maxLength={COURSE_LIMITS.description} placeholder="Optional: what you learned or built" />
            <CharCount value={form.description} max={COURSE_LIMITS.description} />
          </Form.Group>
        </Modal.Body>

        <Modal.Footer>
          <Button variant="outline-secondary" disabled={saving} onClick={onHide}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? "Saving..." : "Save"}</Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
