import { useEffect, useState } from "react";
import { Alert, Button, Card, Modal, Spinner } from "react-bootstrap";

import { createLanguage, deleteLanguage, getLanguages, updateLanguage } from "../../api/languageApi";
import VisibilityToggles from "../Common/VisibilityToggles";
import LanguageModal from "./LanguageModal";
import { levelOf, PROFICIENCIES } from "./languageOptions";

// Strongest first, as the server lists them
const ORDER = PROFICIENCIES.map((item) => item.value);
const sortLanguages = (languages) => [...languages].sort((a, b) => ORDER.indexOf(a.proficiency) - ORDER.indexOf(b.proficiency));

// Five dots, filled to the level
function Level({ proficiency }) {
  const level = levelOf(proficiency);
  return (
    <span className="d-inline-flex gap-1 align-items-center" role="img" aria-label={`${proficiency}: ${level} of 5`}>
      {[1, 2, 3, 4, 5].map((dot) => (
        <span key={dot} className={`rounded-circle ${dot <= level ? "bg-primary" : "bg-body-secondary border"}`} style={{ width: 10, height: 10, display: "inline-block" }} />
      ))}
    </span>
  );
}

export default function Languages() {
  const [languages, setLanguages] = useState([]);
  const [max, setMax] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getLanguages()
      .then(({ data }) => {
        if (!active) return;
        setLanguages(data.languages || []);
        setMax(data.max || 20);
      })
      .catch((err) => active && setError(err.response?.data?.message || "Unable to load languages"))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const full = languages.length >= max;

  const openAdd = () => {
    setEditing(null);
    setShowModal(true);
  };

  const save = async (payload) => {
    if (editing) {
      const { data } = await updateLanguage(editing._id, payload);
      setLanguages((previous) => sortLanguages(previous.map((item) => (item._id === data.language._id ? data.language : item))));
    } else {
      const { data } = await createLanguage(payload);
      setLanguages((previous) => sortLanguages([...previous, data.language]));
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeletingBusy(true);
    try {
      await deleteLanguage(deleting._id);
      setLanguages((previous) => previous.filter((item) => item._id !== deleting._id));
      setDeleting(null);
      setError("");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to delete language");
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="container-fluid">
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-4">
        <div>
          <h1 className="fw-bold mb-1">Languages</h1>
          <p className="text-secondary mb-0">The languages you speak, and how well.</p>
        </div>
        <Button onClick={openAdd} disabled={full}>
          <i className="bi bi-plus-lg me-2" />
          Add Language
        </Button>
      </div>

      {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}

      {loading ? (
        <div className="text-center py-5"><Spinner animation="border" /></div>
      ) : languages.length === 0 ? (
        <Card className="border-0 shadow-sm">
          <Card.Body className="text-center py-5 px-4">
            <div className="rounded-circle bg-success-subtle text-success-emphasis d-inline-flex align-items-center justify-content-center mb-3" style={{ width: 72, height: 72 }}>
              <i className="bi bi-translate fs-2" />
            </div>
            <h5 className="fw-semibold mb-2">No languages added yet</h5>
            <p className="text-secondary mx-auto mb-4" style={{ maxWidth: 420 }}>
              Add the languages you speak, including your first language. Employers hiring for global teams look for them. Programming languages go under Skills.
            </p>
            <Button onClick={openAdd} className="px-4">
              <i className="bi bi-plus-lg me-2" />
              Add Your First Language
            </Button>
          </Card.Body>
        </Card>
      ) : (
        <Card className="border-0 shadow-sm">
          <Card.Body className="p-0">
            <div className={`small px-4 pt-3 ${full ? "text-danger" : "text-secondary"}`}>
              <i className={`bi ${full ? "bi-exclamation-circle" : "bi-info-circle"} me-1`} />
              {full ? `Limit reached: you can add up to ${max} languages.` : `You can add up to ${max} languages, shown strongest first.`}
              <span className="badge rounded-pill text-bg-light border fw-normal ms-2">{languages.length}/{max}</span>
            </div>
            {languages.map((language, index) => (
              <div key={language._id} className={`px-4 py-3 ${index > 0 ? "border-top" : ""}`}>
                <div className="d-flex justify-content-between align-items-center gap-3 flex-wrap">
                  <div className="d-flex align-items-center gap-3" style={{ minWidth: 0 }}>
                    <div className="rounded-3 bg-success-subtle text-success-emphasis d-flex align-items-center justify-content-center flex-shrink-0" style={{ width: 44, height: 44 }}>
                      <i className="bi bi-translate fs-5" />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div className="d-flex align-items-center flex-wrap gap-2">
                        <h5 className="fw-bold mb-0 text-break">{language.name}</h5>
                        <span className="badge rounded-pill bg-primary-subtle text-primary-emphasis border border-primary-subtle fw-normal">{language.proficiency}</span>
                        <Level proficiency={language.proficiency} />
                      </div>
                      {language.note && <div className="text-secondary small text-break">{language.note}</div>}
                      <VisibilityToggles section="languages" item={language} className="mt-1" />
                    </div>
                  </div>
                  <div className="d-flex gap-1 flex-shrink-0">
                    <Button size="sm" variant="outline-secondary" onClick={() => { setEditing(language); setShowModal(true); }} aria-label={`Edit ${language.name}`}>
                      <i className="bi bi-pencil" />
                    </Button>
                    <Button size="sm" variant="outline-danger" onClick={() => setDeleting(language)} aria-label={`Delete ${language.name}`}>
                      <i className="bi bi-trash" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </Card.Body>
        </Card>
      )}

      <LanguageModal show={showModal} language={editing} onHide={() => setShowModal(false)} onSave={save} />

      <Modal show={!!deleting} onHide={() => !deletingBusy && setDeleting(null)} centered backdrop={deletingBusy ? "static" : true} keyboard={!deletingBusy}>
        <Modal.Header closeButton={!deletingBusy}>
          <Modal.Title>Delete Language?</Modal.Title>
        </Modal.Header>
        <Modal.Body>Delete <strong>{deleting?.name}</strong> from your languages?</Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" disabled={deletingBusy} onClick={() => setDeleting(null)}>Cancel</Button>
          <Button variant="danger" disabled={deletingBusy} onClick={confirmDelete}>{deletingBusy ? "Deleting..." : "Delete"}</Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}
