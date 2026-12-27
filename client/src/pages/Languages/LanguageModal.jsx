import { useState } from "react";
import { Alert, Button, Form, Modal } from "react-bootstrap";

import VisibilityToggles from "../Common/VisibilityToggles";
import { COMMON_LANGUAGES, LANGUAGE_LIMITS, PROFICIENCIES } from "./languageOptions";

const emptyForm = { name: "", proficiency: "Professional", note: "" };

// Add or edit a language: which one, how well, and an optional note such as
// a test score ("IELTS 7.5")
export default function LanguageModal({ show, language, onHide, onSave }) {
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleShow = () => {
    setForm(language ? { name: language.name, proficiency: language.proficiency, note: language.note || "" } : emptyForm);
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
    try {
      await onSave({ name: form.name.trim(), proficiency: form.proficiency, note: form.note.trim() });
      onHide();
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Unable to save language");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal show={show} onShow={handleShow} onHide={saving ? undefined : onHide} centered backdrop={saving ? "static" : true} keyboard={!saving}>
      <Form onSubmit={submit}>
        <Modal.Header closeButton={!saving}>
          <Modal.Title>{language ? "Edit Language" : "Add Language"}</Modal.Title>
        </Modal.Header>

        <Modal.Body>
          {language?._id && (
            <div className="d-flex align-items-center gap-2 mb-3 small text-secondary">
              Shows on
              <VisibilityToggles section="languages" item={language} />
            </div>
          )}
          {error && <Alert variant="danger">{error}</Alert>}

          <Form.Group className="mb-3" controlId="language-name">
            <Form.Label>Language *</Form.Label>
            <Form.Control name="name" value={form.name} onChange={change} required maxLength={LANGUAGE_LIMITS.name} placeholder="Ex: Spanish" list="common-languages" autoFocus />
            <datalist id="common-languages">
              {COMMON_LANGUAGES.map((name) => <option key={name} value={name} />)}
            </datalist>
          </Form.Group>

          <Form.Group className="mb-3">
            <Form.Label id="language-proficiency-label">Proficiency</Form.Label>
            <div role="radiogroup" aria-labelledby="language-proficiency-label" className="d-grid gap-2">
              {PROFICIENCIES.map((item) => (
                <Form.Check
                  key={item.value}
                  type="radio"
                  id={`proficiency-${item.value}`}
                  name="proficiency"
                  value={item.value}
                  checked={form.proficiency === item.value}
                  onChange={change}
                  label={<span><strong>{item.value}</strong> <span className="text-secondary small">· {item.hint}</span></span>}
                />
              ))}
            </div>
          </Form.Group>

          <Form.Group controlId="language-note">
            <Form.Label>Note</Form.Label>
            <Form.Control name="note" value={form.note} onChange={change} maxLength={LANGUAGE_LIMITS.note} placeholder="Optional: a test score or certificate, e.g. IELTS 7.5, DELE B2" />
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
