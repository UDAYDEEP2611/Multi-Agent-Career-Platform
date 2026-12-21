import { useEffect, useRef, useState } from "react";
import { Alert, Badge, Button, Card, Col, Form, InputGroup, ListGroup, Modal, Row, Spinner } from "react-bootstrap";

import { addKnowledgeText, deleteKnowledgeDocument, getKnowledgeDocument, listKnowledge, searchKnowledge, uploadKnowledgeFile } from "../../api/knowledgeApi";
import { STATIC_SITE } from "../../staticSite";

const size = (bytes) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const SECTION_LABELS = { documents: "Document", experience: "Experience", education: "Education", projects: "Project", skills: "Skills", about: "Summary" };

// Documents the assistant answers from, next to the portfolio: notes, design
// docs, a long CV. Each is cut into overlapping chunks and embedded when it's
// added; the Q&A agent searches them with the portfolio.
export default function Knowledge() {
  const [data, setData] = useState(null); // { documents, limits }
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [steps, setSteps] = useState(null);
  const [open, setOpen] = useState(null); // a document with its chunks
  const [query, setQuery] = useState("");
  const [found, setFound] = useState(null);
  const fileInput = useRef(null);

  const load = () => listKnowledge().then(({ data: body }) => setData(body)).catch(() => setError("Unable to load your documents"));
  useEffect(() => {
    load();
  }, []);

  const added = async (request) => {
    setBusy(true);
    setError("");
    setSteps(null);
    try {
      const { data: body } = await request();
      setSteps({ title: body.document.title, list: body.steps, truncated: body.truncated });
      setTitle("");
      setText("");
      await load();
    } catch (err) {
      setError(err.response?.data?.message || "That didn't work. Please try again.");
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const remove = async (doc) => {
    if (!window.confirm(`Delete "${doc.title}"? The assistant will stop answering from it.`)) return;
    try {
      await deleteKnowledgeDocument(doc.id);
      await load();
    } catch {
      setError("Unable to delete the document");
    }
  };

  const search = async (event) => {
    event.preventDefault();
    try {
      const { data: body } = await searchKnowledge(query.trim());
      setFound(body);
    } catch (err) {
      setError(err.response?.data?.message || "Unable to search");
    }
  };

  const limits = data?.limits;

  return (
    <div className="container-fluid">
      <div className="mb-4">
        <h1 className="fw-bold mb-1">Knowledge Documents</h1>
        <p className="text-secondary mb-0">
          Give the assistant documents to answer from: notes, design docs, a long CV. Ask about them in the chat
          ("what does my runbook say about restarts?").
        </p>
      </div>

      {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}
      {steps && (
        <Alert variant="success" dismissible onClose={() => setSteps(null)}>
          <div className="fw-semibold mb-1">Added "{steps.title}"</div>
          <ol className="small mb-0 ps-3">{steps.list.map((step) => <li key={step}>{step}</li>)}</ol>
          {steps.truncated && <div className="small mt-1">The text was longer than the limit, so the end was left out.</div>}
        </Alert>
      )}

      <Row className="g-4">
        <Col lg={5}>
          <Card className="border-0 shadow-sm mb-4">
            <Card.Header className="bg-transparent fw-semibold">Add a document</Card.Header>
            <Card.Body>
              <Form.Group className="mb-3">
                <Form.Label className="small">Title (optional for files)</Form.Label>
                <Form.Control value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Project Falcon notes" />
              </Form.Group>
              <Form.Group className="mb-2">
                <Form.Label className="small">Upload a file</Form.Label>
                <Form.Control
                  type="file"
                  ref={fileInput}
                  accept={STATIC_SITE ? ".txt,.md" : ".pdf,.docx,.rtf,.txt,.md"}
                  disabled={busy}
                  onChange={(event) => event.target.files?.[0] && added(() => uploadKnowledgeFile(event.target.files[0], title.trim()))}
                />
                <Form.Text>{STATIC_SITE ? "Text or Markdown in the demo." : "PDF, Word, RTF, text or Markdown, up to 10 MB."}</Form.Text>
              </Form.Group>
              <div className="text-center small text-secondary my-2">or</div>
              <Form
                onSubmit={(event) => {
                  event.preventDefault();
                  added(() => addKnowledgeText(title.trim(), text));
                }}
              >
                <Form.Control as="textarea" rows={5} value={text} onChange={(event) => setText(event.target.value)} placeholder="Paste text" aria-label="Text to add" />
                <Button type="submit" className="mt-2" disabled={busy || text.trim().length < 20}>
                  {busy ? <Spinner size="sm" animation="border" /> : "Add text"}
                </Button>
              </Form>
            </Card.Body>
          </Card>

          {limits && (
            <Card className="border-0 shadow-sm">
              <Card.Body className="small text-secondary">
                <div className="fw-semibold text-body mb-1"><i className="bi bi-diagram-3 me-2" />How it works</div>
                <ol className="ps-3 mb-0">
                  <li>The text is cleaned, then cut into chunks of up to {limits.chunkSize} characters that end on sentences, with {limits.overlap} characters of overlap so nothing is lost at a boundary. Each chunk starts with the document's title.</li>
                  <li>Each chunk is embedded once, when it's added, if an embedding model is running.</li>
                  <li>A question is searched with BM25 keywords and embeddings together (reciprocal rank fusion), over your portfolio and these documents; the best chunk of each source is given to the model.</li>
                </ol>
                <div className="mt-2">Up to {limits.documents} documents of {limits.characters.toLocaleString()} characters each.</div>
              </Card.Body>
            </Card>
          )}
        </Col>

        <Col lg={7}>
          <Card className="border-0 shadow-sm mb-4">
            <Card.Header className="bg-transparent fw-semibold">
              Your documents {data && <Badge bg="secondary" className="ms-1">{data.documents.length}</Badge>}
            </Card.Header>
            <Card.Body>
              {!data ? (
                <div className="text-center py-3"><Spinner animation="border" size="sm" /></div>
              ) : data.documents.length === 0 ? (
                <p className="text-secondary small mb-0">None yet.</p>
              ) : (
                <ListGroup variant="flush">
                  {data.documents.map((doc) => (
                    <ListGroup.Item key={doc.id} className="d-flex align-items-start gap-2 px-0">
                      <i className={`bi ${doc.origin === "upload" ? "bi-file-earmark-text" : "bi-clipboard"} fs-5 text-secondary`} />
                      <div className="flex-grow-1">
                        <Button variant="link" className="p-0 fw-semibold text-start" onClick={() => getKnowledgeDocument(doc.id).then(({ data: body }) => setOpen(body.document)).catch(() => setError("Unable to open the document"))}>
                          {doc.title}
                        </Button>
                        <div className="small text-secondary">
                          {doc.characters.toLocaleString()} characters · {doc.chunkCount} chunks · {size(doc.bytes)}
                          {doc.fileName && ` · ${doc.fileName}`}
                        </div>
                        <Badge bg={doc.embedded ? "success" : "secondary"} className="mt-1">
                          {doc.embedded ? `Embedded: ${doc.embeddingModel}` : "Keyword search only"}
                        </Badge>
                      </div>
                      <Button size="sm" variant="link" className="text-danger p-0" aria-label={`Delete ${doc.title}`} onClick={() => remove(doc)}>
                        <i className="bi bi-trash" />
                      </Button>
                    </ListGroup.Item>
                  ))}
                </ListGroup>
              )}
            </Card.Body>
          </Card>

          <Card className="border-0 shadow-sm">
            <Card.Header className="bg-transparent fw-semibold">Test retrieval</Card.Header>
            <Card.Body>
              <p className="small text-secondary">See what the Q&A agent would read for a question, from your portfolio and documents.</p>
              <Form onSubmit={search}>
                <InputGroup>
                  <Form.Control value={query} maxLength={500} onChange={(event) => setQuery(event.target.value)} placeholder="e.g. which projects used LangGraph?" aria-label="Question" />
                  <Button type="submit" variant="outline-primary" disabled={!query.trim()}>Search</Button>
                </InputGroup>
              </Form>
              {found && (
                <div className="mt-3">
                  <div className="small text-secondary mb-2">
                    {found.mode} · {found.stats.chunks} chunks from {found.stats.sources} sources
                  </div>
                  {found.results.length === 0 ? (
                    <p className="small mb-0">Nothing matched.</p>
                  ) : (
                    <ol className="ps-3 mb-0">
                      {found.results.map((result, index) => (
                        <li key={`${result.title}-${index}`} className="mb-2">
                          <div className="fw-semibold small">
                            {result.title} <Badge bg="light" text="dark" className="border fw-normal">{SECTION_LABELS[result.section] || result.section}{result.chunk !== null ? `, chunk ${result.chunk + 1}` : ""}</Badge>
                          </div>
                          <div className="small text-secondary" style={{ whiteSpace: "pre-wrap" }}>{result.text.slice(0, 400)}{result.text.length > 400 ? "…" : ""}</div>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              )}
            </Card.Body>
          </Card>
        </Col>
      </Row>

      <Modal show={Boolean(open)} onHide={() => setOpen(null)} size="lg" scrollable>
        <Modal.Header closeButton>
          <Modal.Title className="fs-5">{open?.title}: {open?.chunks.length} chunks</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {open?.chunks.map((chunk) => (
            <div key={chunk.n} className="border rounded p-2 mb-2 small">
              <div className="text-secondary mb-1">
                Chunk {chunk.n + 1} · {chunk.text.length} characters {chunk.embedded && <Badge bg="success" className="ms-1">embedded</Badge>}
              </div>
              <div style={{ whiteSpace: "pre-wrap" }}>{chunk.text}</div>
            </div>
          ))}
        </Modal.Body>
      </Modal>
    </div>
  );
}
