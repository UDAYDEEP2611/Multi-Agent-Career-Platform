import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Modal, Spinner } from "react-bootstrap";

import { getEducations } from "../../api/educationApi";
import { getExperiences } from "../../api/experienceApi";
import { createTestScore, deleteTestScore, getTestScores, updateTestScore } from "../../api/testScoreApi";
import VisibilityToggles from "../Common/VisibilityToggles";
import TestScoreModal from "./TestScoreModal";

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dateText = (item) => (item.testYear ? [item.testMonth && SHORT_MONTHS[item.testMonth - 1], item.testYear].filter(Boolean).join(" ") : "");
const dateValue = (item) => (item.testYear || 0) * 12 + (item.testMonth || 0);
const sortScores = (list) => [...list].sort((a, b) => dateValue(b) - dateValue(a));

export default function TestScores() {
  const [testScores, setTestScores] = useState([]);
  const [max, setMax] = useState(30);
  const [educations, setEducations] = useState([]);
  const [experiences, setExperiences] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([getTestScores(), getEducations().catch(() => null), getExperiences().catch(() => null)])
      .then(([scores, schools, jobs]) => {
        if (!active) return;
        setTestScores(scores.data.testScores || []);
        setMax(scores.data.max || 30);
        setEducations(schools?.data.educations || []);
        setExperiences(jobs?.data.experiences || []);
      })
      .catch((err) => active && setError(err.response?.data?.message || "Unable to load test scores"))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  // "Master of Science, Example University" / "Engineer at Acme"
  const options = useMemo(() => ({
    education: educations.map((item) => ({ value: `education:${item._id}`, label: [item.degree, item.institution].filter(Boolean).join(", ") || item.institution })),
    experience: experiences.map((item) => ({ value: `experience:${item._id}`, label: [item.jobTitle, item.organization].filter(Boolean).join(" at ") }))
  }), [educations, experiences]);
  const labelOf = (item) => (item.associatedKind ? [...options.education, ...options.experience].find((option) => option.value === `${item.associatedKind}:${item.associatedId}`)?.label || "" : "");

  const full = testScores.length >= max;

  const openAdd = () => {
    setEditing(null);
    setShowModal(true);
  };

  const save = async (payload) => {
    if (editing) {
      const { data } = await updateTestScore(editing._id, payload);
      setTestScores((previous) => sortScores(previous.map((item) => (item._id === data.testScore._id ? data.testScore : item))));
    } else {
      const { data } = await createTestScore(payload);
      setTestScores((previous) => sortScores([...previous, data.testScore]));
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeletingBusy(true);
    try {
      await deleteTestScore(deleting._id);
      setTestScores((previous) => previous.filter((item) => item._id !== deleting._id));
      setDeleting(null);
      setError("");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to delete test score");
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="container-fluid">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-4">
        <div>
          <h1 className="fw-bold mb-1">Test Scores</h1>
          <p className="text-secondary mb-0">Standardized tests and exams, like the GRE, GMAT, IELTS or TOEFL.</p>
        </div>
        <Button onClick={openAdd} disabled={full}>
          <i className="bi bi-plus-lg me-2" />
          Add Test Score
        </Button>
      </div>

      {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}

      {loading ? (
        <div className="text-center py-5"><Spinner animation="border" /></div>
      ) : testScores.length === 0 ? (
        <Card className="border-0 shadow-sm">
          <Card.Body className="text-center py-5 px-4">
            <div className="rounded-circle bg-warning-subtle text-warning-emphasis d-inline-flex align-items-center justify-content-center mb-3" style={{ width: 72, height: 72 }}>
              <i className="bi bi-clipboard-data-fill fs-2" />
            </div>
            <h5 className="fw-semibold mb-2">No test scores added yet</h5>
            <p className="text-secondary mx-auto mb-4" style={{ maxWidth: 440 }}>
              Add scores that help your applications, such as the GRE for graduate school or IELTS for working abroad. You can link each one to a degree or job.
            </p>
            <Button onClick={openAdd} className="px-4">
              <i className="bi bi-plus-lg me-2" />
              Add Your First Test Score
            </Button>
          </Card.Body>
        </Card>
      ) : (
        <Card className="border-0 shadow-sm">
          <Card.Body className="p-0">
            <div className={`small px-4 pt-3 ${full ? "text-danger" : "text-secondary"}`}>
              <i className={`bi ${full ? "bi-exclamation-circle" : "bi-info-circle"} me-1`} />
              {full ? `Limit reached: you can add up to ${max} test scores.` : `You can add up to ${max} test scores.`}
              <span className="badge rounded-pill text-bg-light border fw-normal ms-2">{testScores.length}/{max}</span>
            </div>
            {testScores.map((item, index) => {
              const date = dateText(item);
              const linked = labelOf(item);
              return (
                <div key={item._id} className={`p-4 ${index > 0 ? "border-top" : ""}`}>
                  <div className="d-flex justify-content-between align-items-start gap-2">
                    <div className="d-flex gap-3" style={{ minWidth: 0 }}>
                      <div className="rounded-3 bg-warning-subtle text-warning-emphasis d-flex align-items-center justify-content-center flex-shrink-0" style={{ width: 52, height: 52 }}>
                        <i className="bi bi-clipboard-data-fill fs-4" />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div className="d-flex align-items-center flex-wrap gap-2">
                          <h5 className="fw-bold mb-0 text-break">{item.title}</h5>
                          <span className="badge rounded-pill bg-warning-subtle text-warning-emphasis border border-warning-subtle fs-6 fw-semibold">{item.score}</span>
                        </div>
                        <VisibilityToggles section="testScores" item={item} className="my-1" />
                        {(linked || date) && (
                          <div className="text-secondary">
                            {linked && <><i className="bi bi-link-45deg me-1" />{linked}</>}
                            {linked && date && " · "}
                            {date && `Taken ${date}`}
                          </div>
                        )}
                        {item.description && <p className="mb-0 mt-2 text-break" style={{ whiteSpace: "pre-line" }}>{item.description}</p>}
                      </div>
                    </div>
                    <div className="d-flex gap-1 flex-shrink-0">
                      <Button size="sm" variant="outline-secondary" onClick={() => { setEditing(item); setShowModal(true); }} aria-label={`Edit ${item.title}`}>
                        <i className="bi bi-pencil" />
                      </Button>
                      <Button size="sm" variant="outline-danger" onClick={() => setDeleting(item)} aria-label={`Delete ${item.title}`}>
                        <i className="bi bi-trash" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </Card.Body>
        </Card>
      )}

      <TestScoreModal show={showModal} testScore={editing} options={options} onHide={() => setShowModal(false)} onSave={save} />

      <Modal show={!!deleting} onHide={() => !deletingBusy && setDeleting(null)} centered backdrop={deletingBusy ? "static" : true} keyboard={!deletingBusy}>
        <Modal.Header closeButton={!deletingBusy}>
          <Modal.Title>Delete Test Score?</Modal.Title>
        </Modal.Header>
        <Modal.Body>Delete <strong>{deleting?.title}</strong> ({deleting?.score}) from your test scores?</Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" disabled={deletingBusy} onClick={() => setDeleting(null)}>Cancel</Button>
          <Button variant="danger" disabled={deletingBusy} onClick={confirmDelete}>{deletingBusy ? "Deleting..." : "Delete"}</Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
