import { useState } from "react";
import { Alert, Button, Col, Form, Modal, Row } from "react-bootstrap";

import CharCount from "../Common/CharCount";
import VisibilityToggles from "../Common/VisibilityToggles";
import { MONTHS } from "../Projects/projectOptions";
import { TEST_SCORE_LIMITS } from "./testScoreOptions";

const emptyForm = { title: "", association: "", score: "", testMonth: "", testYear: "", description: "" };
const thisYear = new Date().getFullYear();

// Add or edit a test score (GRE, IELTS, a final exam). options: the user's
// degrees and jobs to associate it with, { education: [...], experience: [...] }
export default function TestScoreModal({ show, testScore, options, onHide, onSave }) {
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleShow = () => {
    setForm(testScore ? {
      title: testScore.title || "",
      association: testScore.associatedKind ? `${testScore.associatedKind}:${testScore.associatedId}` : "",
      score: testScore.score || "",
      testMonth: testScore.testMonth || "",
      testYear: testScore.testYear || "",
      description: testScore.description || ""
    } : emptyForm);
    setError("");
  };

  const change = (event) => {
    const { name, value } = event.target;
    setForm((previous) => ({ ...previous, [name]: value }));
  };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    const [associatedKind = null, associatedId = null] = form.association ? form.association.split(":") : [];
    try {
      await onSave({
        title: form.title.trim(),
        score: form.score.trim(),
        associatedKind,
        associatedId,
        testMonth: form.testMonth ? Number(form.testMonth) : null,
        testYear: form.testYear ? Number(form.testYear) : null,
        description: form.description.trim()
      });
      onHide();
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Unable to save test score");
    } finally {
      setSaving(false);
    }
  };

  const hasOptions = options.education.length > 0 || options.experience.length > 0;

  return (
    <Modal show={show} onShow={handleShow} onHide={saving ? undefined : onHide} centered size="lg" backdrop={saving ? "static" : true} keyboard={!saving}>
      <Form onSubmit={submit}>
        <Modal.Header closeButton={!saving}>
          <Modal.Title>{testScore ? "Edit Test Score" : "Add Test Score"}</Modal.Title>
        </Modal.Header>

        <Modal.Body>
          {testScore?._id && (
            <div className="d-flex align-items-center gap-2 mb-3 small text-secondary">
              Shows on
              <VisibilityToggles section="testScores" item={testScore} />
            </div>
          )}
          {error && <Alert variant="danger">{error}</Alert>}

          <Form.Group className="mb-3" controlId="test-score-title">
            <Form.Label>Title *</Form.Label>
            <Form.Control name="title" value={form.title} onChange={change} required maxLength={TEST_SCORE_LIMITS.title} placeholder="Ex: GRE General Test, IELTS Academic" autoFocus />
            <CharCount value={form.title} max={TEST_SCORE_LIMITS.title} />
          </Form.Group>

          <Form.Group className="mb-3" controlId="test-score-association">
            <Form.Label>Associated with</Form.Label>
            <Form.Select name="association" value={form.association} onChange={change}>
              <option value="">{hasOptions ? "Please select" : "Add a degree or job first to link one"}</option>
              {options.education.length > 0 && (
                <optgroup label="Education">
                  {options.education.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </optgroup>
              )}
              {options.experience.length > 0 && (
                <optgroup label="Experience">
                  {options.experience.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </optgroup>
              )}
            </Form.Select>
          </Form.Group>

          <Form.Group className="mb-3" controlId="test-score-score">
            <Form.Label>Score *</Form.Label>
            <Form.Control name="score" value={form.score} onChange={change} required maxLength={TEST_SCORE_LIMITS.score} placeholder="Ex: 332/340, 8.0, 98th percentile" />
            <CharCount value={form.score} max={TEST_SCORE_LIMITS.score} />
          </Form.Group>

          <fieldset className="mb-3">
            <legend className="form-label fs-6 mb-1">Test date</legend>
            <Row className="g-3">
              <Col sm={6}>
                <Form.Group controlId="test-score-month">
                  <Form.Label className="small text-secondary">Month</Form.Label>
                  <Form.Select name="testMonth" value={form.testMonth} onChange={change}>
                    <option value="">Month</option>
                    {MONTHS.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}
                  </Form.Select>
                </Form.Group>
              </Col>
              <Col sm={6}>
                <Form.Group controlId="test-score-year">
                  <Form.Label className="small text-secondary">Year</Form.Label>
                  <Form.Select name="testYear" value={form.testYear} onChange={change} required={Boolean(form.testMonth)}>
                    <option value="">Year</option>
                    {Array.from({ length: 60 }, (_, index) => thisYear - index).map((year) => <option key={year} value={year}>{year}</option>)}
                  </Form.Select>
                </Form.Group>
              </Col>
            </Row>
          </fieldset>

          <Form.Group controlId="test-score-description">
            <Form.Label>Description</Form.Label>
            <Form.Control as="textarea" rows={4} name="description" value={form.description} onChange={change} maxLength={TEST_SCORE_LIMITS.description} placeholder="Optional: section scores, percentile or what it was for" />
            <CharCount value={form.description} max={TEST_SCORE_LIMITS.description} />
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
