import { useEffect, useState } from "react";
import { Alert, Button, Card, Modal, Spinner } from "react-bootstrap";

import { createCourse, deleteCourse, getCourses, updateCourse } from "../../api/courseApi";
import VisibilityToggles from "../Common/VisibilityToggles";
import CourseModal from "./CourseModal";
import { completedText } from "./courseOptions";

// Newest first, as the server lists them; undated ones last
const dateValue = (course) => (course.completedYear || 0) * 12 + (course.completedMonth || 0);
const sortCourses = (courses) => [...courses].sort((a, b) => dateValue(b) - dateValue(a));

export default function Courses() {
  const [courses, setCourses] = useState([]);
  const [max, setMax] = useState(50);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getCourses()
      .then(({ data }) => {
        if (!active) return;
        setCourses(data.courses || []);
        setMax(data.max || 50);
      })
      .catch((err) => active && setError(err.response?.data?.message || "Unable to load courses"))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const full = courses.length >= max;

  const openAdd = () => {
    setEditing(null);
    setShowModal(true);
  };

  const openEdit = (course) => {
    setEditing(course);
    setShowModal(true);
  };

  const save = async (payload) => {
    if (editing) {
      const { data } = await updateCourse(editing._id, payload);
      setCourses((previous) => sortCourses(previous.map((item) => (item._id === data.course._id ? data.course : item))));
    } else {
      const { data } = await createCourse(payload);
      setCourses((previous) => sortCourses([...previous, data.course]));
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeletingBusy(true);
    try {
      await deleteCourse(deleting._id);
      setCourses((previous) => previous.filter((item) => item._id !== deleting._id));
      setDeleting(null);
      setError("");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to delete course");
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="container-fluid">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-4">
        <div>
          <h1 className="fw-bold mb-1">Courses</h1>
          <p className="text-secondary mb-0">Online courses, bootcamps and workshops outside your degrees.</p>
        </div>
        <Button onClick={openAdd} disabled={full}>
          <i className="bi bi-plus-lg me-2" />
          Add Course
        </Button>
      </div>

      {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}

      {loading ? (
        <div className="text-center py-5"><Spinner animation="border" /></div>
      ) : courses.length === 0 ? (
        <Card className="border-0 shadow-sm">
          <Card.Body className="text-center py-5 px-4">
            <div className="rounded-circle bg-info-subtle text-info-emphasis d-inline-flex align-items-center justify-content-center mb-3" style={{ width: 72, height: 72 }}>
              <i className="bi bi-journal-bookmark-fill fs-2" />
            </div>
            <h5 className="fw-semibold mb-2">No courses added yet</h5>
            <p className="text-secondary mx-auto mb-4" style={{ maxWidth: 440 }}>
              Add courses you've finished, like a Coursera specialization or a bootcamp. Courses taken as part of a degree belong with that degree under Education.
            </p>
            <Button onClick={openAdd} className="px-4">
              <i className="bi bi-plus-lg me-2" />
              Add Your First Course
            </Button>
          </Card.Body>
        </Card>
      ) : (
        <Card className="border-0 shadow-sm">
          <Card.Body className="p-0">
            <div className={`small px-4 pt-3 ${full ? "text-danger" : "text-secondary"}`}>
              <i className={`bi ${full ? "bi-exclamation-circle" : "bi-info-circle"} me-1`} />
              {full ? `Limit reached: you can add up to ${max} courses.` : `You can add up to ${max} courses.`}
              <span className="badge rounded-pill text-bg-light border fw-normal ms-2">{courses.length}/{max}</span>
            </div>
            {courses.map((course, index) => {
              const date = completedText(course);
              return (
                <div key={course._id} className={`p-4 ${index > 0 ? "border-top" : ""}`}>
                  <div className="d-flex justify-content-between align-items-start gap-2">
                    <div className="d-flex gap-3" style={{ minWidth: 0 }}>
                      <div className="rounded-3 bg-info-subtle text-info-emphasis d-flex align-items-center justify-content-center flex-shrink-0" style={{ width: 52, height: 52 }}>
                        <i className="bi bi-journal-bookmark-fill fs-4" />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <h5 className="fw-bold mb-0 text-break">{course.name}</h5>
                        <VisibilityToggles section="courses" item={course} className="my-1" />
                        {(course.provider || date) && (
                          <div className="text-secondary">{[course.provider, date && `Completed ${date}`].filter(Boolean).join(" · ")}</div>
                        )}
                        {course.description && <p className="mb-2 mt-2 text-break" style={{ whiteSpace: "pre-line" }}>{course.description}</p>}
                        {course.skills?.length > 0 && (
                          <div className="d-flex flex-wrap gap-1 mt-2">
                            {course.skills.map((skill) => (
                              <span key={skill} className="badge rounded-pill bg-light text-dark border fw-normal">{skill}</span>
                            ))}
                          </div>
                        )}
                        {course.certificateUrl && (
                          <a href={course.certificateUrl} target="_blank" rel="noopener noreferrer" className="d-inline-flex align-items-center gap-1 small mt-2">
                            <i className="bi bi-patch-check" /> Show certificate
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="d-flex gap-1 flex-shrink-0">
                      <Button size="sm" variant="outline-secondary" onClick={() => openEdit(course)} aria-label={`Edit ${course.name}`}>
                        <i className="bi bi-pencil" />
                      </Button>
                      <Button size="sm" variant="outline-danger" onClick={() => setDeleting(course)} aria-label={`Delete ${course.name}`}>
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

      <CourseModal show={showModal} course={editing} onHide={() => setShowModal(false)} onSave={save} />

      <Modal show={!!deleting} onHide={() => !deletingBusy && setDeleting(null)} centered backdrop={deletingBusy ? "static" : true} keyboard={!deletingBusy}>
        <Modal.Header closeButton={!deletingBusy}>
          <Modal.Title>Delete Course?</Modal.Title>
        </Modal.Header>
        <Modal.Body>Delete <strong>{deleting?.name}</strong> from your courses?</Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" disabled={deletingBusy} onClick={() => setDeleting(null)}>Cancel</Button>
          <Button variant="danger" disabled={deletingBusy} onClick={confirmDelete}>{deletingBusy ? "Deleting..." : "Delete"}</Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
