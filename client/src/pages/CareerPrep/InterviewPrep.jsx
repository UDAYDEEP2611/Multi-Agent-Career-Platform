import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Alert, Button, Card, Col, Form, ListGroup, Row, Spinner } from "react-bootstrap";
import { createInterviewPrep, deleteInterviewPrep, getInterviewPrep, getInterviewPreps } from "../../api/careerPrepApi";
import { PipelineRunning } from "./careerPrepParts";
import { errorText, shortDate } from "./careerPrepText";
import { expiryDate } from "../Billing/storageStore";
import { promptIfProRequired } from "../Billing/upgradePrompt";
import { PrepView } from "./QuestionSet";
import { BRAND_OFF, LONG_WAIT, QUICK_WAIT } from "../../branding";

const INPUT_MAX = 3000;
const AGENTS = [
  ["Planner", "Reads your skills and questions"],
  ["Researcher", "Searches Stack Overflow, Wikipedia, dev.to and more"],
  ["Ranker", "Keeps the most-voted questions and their top answers"],
  ["Interviewer", "Writes questions, including ones about your own projects"],
  ["Answerer", "Answers your own questions from the sources"]
];

export default function InterviewPrep({ applications, fromApplication, aiAvailable, maxPreps }) {
  const [input, setInput] = useState("");
  const [role, setRole] = useState("");
  const [applicationId, setApplicationId] = useState(fromApplication || "");
  const [useAi, setUseAi] = useState(true);
  const [preps, setPreps] = useState([]);
  const [current, setCurrent] = useState(null);
  const [loading, setLoading] = useState(false);
  const [listLoading, setListLoading] = useState(true);
  const [error, setError] = useState("");
  const [ai, setAi] = useState(null);
  const abortRef = useRef(null);
  // ?prep=<id> (from Saved Items) opens that set
  const [searchParams] = useSearchParams();
  const linkedPrep = searchParams.get("prep");

  useEffect(() => {
    let active = true;
    getInterviewPreps()
      .then(({ data }) => {
        if (!active) return;
        setPreps(data.preps);
        const first = linkedPrep || (!fromApplication && data.preps[0]?._id);
        if (first) getInterviewPrep(first).then((reply) => active && setCurrent(reply.data.prep)).catch(() => {});
      })
      .catch((requestError) => active && setError(errorText(requestError, "Your interview sets couldn't be loaded.")))
      .finally(() => active && setListLoading(false));
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [fromApplication, linkedPrep]);

  const card = applications.find((item) => item._id === applicationId);
  const canBuild = input.trim().length >= 2 || role.trim() || card;

  const build = async (event) => {
    event.preventDefault();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError("");
    setAi(null);
    try {
      const { data } = await createInterviewPrep({ input, role, applicationId: applicationId || undefined, useAi }, controller.signal);
      setCurrent(data.prep);
      setAi(data.ai);
      setPreps((list) => [{ ...data.prep }, ...list]);
    } catch (requestError) {
      if (!controller.signal.aborted && !promptIfProRequired(requestError)) setError(errorText(requestError, "The questions couldn't be built. Please try again."));
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  };

  const open = async (prepId) => {
    setError("");
    try {
      setCurrent((await getInterviewPrep(prepId)).data.prep);
    } catch (requestError) {
      setError(errorText(requestError, "That interview set couldn't be opened."));
    }
  };

  const remove = async () => {
    if (!current || !window.confirm(`Delete "${current.title}" and its practice answers?`)) return;
    try {
      await deleteInterviewPrep(current._id);
      setPreps((list) => list.filter((item) => item._id !== current._id));
      setCurrent(null);
    } catch (requestError) {
      setError(errorText(requestError, "It couldn't be deleted."));
    }
  };

  const changed = (prep) => {
    setCurrent(prep);
    setPreps((list) => list.map((item) => (item._id === prep._id ? { ...item, progress: prep.progress, saved: prep.saved, expiresAt: prep.expiresAt } : item)));
  };

  return (
    <Row className="g-4">
      <Col lg={4}>
        <Card className="shadow-sm mb-3">
          <Card.Body>
            <Form onSubmit={build}>
              <Form.Group controlId="cp-input" className="mb-2">
                <Form.Label className="small fw-semibold">Skills or questions you want to prepare</Form.Label>
                <Form.Control
                  as="textarea"
                  rows={5}
                  value={input}
                  maxLength={INPUT_MAX}
                  onChange={(event) => setInput(event.target.value)}
                  placeholder={"Kafka, Kubernetes, system design\nHow do I explain the CAP theorem?"}
                />
                <Form.Text>Skills separated by commas; one question per line. A pasted job description works too.</Form.Text>
              </Form.Group>
              <Form.Group controlId="cp-role" className="mb-2">
                <Form.Label className="small fw-semibold">Role <span className="fw-normal text-muted">(optional)</span></Form.Label>
                <Form.Control value={role} maxLength={120} onChange={(event) => setRole(event.target.value)} placeholder="e.g. Data Engineer" />
                <Form.Text>With only a role, you get the topics most asked for it.</Form.Text>
              </Form.Group>
              {applications.length > 0 && (
                <Form.Group controlId="cp-application" className="mb-2">
                  <Form.Label className="small fw-semibold">For a Job Tracker card <span className="fw-normal text-muted">(optional)</span></Form.Label>
                  <Form.Select value={applicationId} onChange={(event) => setApplicationId(event.target.value)}>
                    <option value="">None</option>
                    {applications.map((item) => <option key={item._id} value={item._id}>{item.role} at {item.company}{item.hasDescription ? "" : " (no job description)"}</option>)}
                  </Form.Select>
                  {card && <Form.Text>Its role and job description are used{card.hasDescription ? "" : " (it has no job description, so add skills above)"}.</Form.Text>}
                </Form.Group>
              )}
              <Form.Check
                type="switch"
                id="cp-use-ai"
                className="mb-3"
                checked={useAi}
                onChange={(event) => setUseAi(event.target.checked)}
                label={<span className="small">Use Udovra {aiAvailable ? "" : <span className="text-muted">(not available now: built-in rules only)</span>}<span className="text-muted d-block">Adds scenario questions and reviews your answers. Slower.</span></span>}
              />
              <Button type="submit" className="w-100" disabled={loading || !canBuild || preps.length >= maxPreps}>
                {loading ? <><Spinner size="sm" className="me-2" />Researching…</> : <><i className="bi bi-search me-2" aria-hidden="true" />Find interview questions</>}
              </Button>
              {preps.length >= maxPreps && <Form.Text className="d-block mt-1">You have {maxPreps} sets, the most you can keep. Delete one to make another.</Form.Text>}
            </Form>
          </Card.Body>
        </Card>

        <Card className="shadow-sm">
          <Card.Header className="small fw-semibold">Your interview sets</Card.Header>
          {listLoading ? <Card.Body><Spinner size="sm" /></Card.Body> : preps.length === 0 ? (
            <Card.Body className="small text-muted">None yet. Type a few skills above to start.</Card.Body>
          ) : (
            <ListGroup variant="flush">
              {preps.map((item) => (
                <ListGroup.Item key={item._id} action active={current?._id === item._id} onClick={() => open(item._id)}>
                  <div className="fw-semibold text-truncate">{item.title}</div>
                  <div className="small opacity-75">{item.progress.practiced}/{item.progress.total} practiced{item.progress.average !== null ? ` · avg ${item.progress.average}/5` : ""} · {shortDate(item.createdAt)}</div>
                  <div className="small opacity-75">{item.saved ? <><i className="bi bi-bookmark-check me-1" aria-hidden="true" />Saved</> : item.expiresAt ? `Kept until ${expiryDate(item.expiresAt)}` : null}</div>
                </ListGroup.Item>
              ))}
            </ListGroup>
          )}
        </Card>
      </Col>

      <Col lg={8}>
        {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}
        {ai && !ai.available && useAi && <Alert variant="secondary" className="small" dismissible onClose={() => setAi(null)}>{BRAND_OFF}, so the questions come from the research and your portfolio.</Alert>}
        {loading ? (
          <PipelineRunning agents={AGENTS} note={useAi && aiAvailable ? LONG_WAIT : QUICK_WAIT} />
        ) : current ? (
          <PrepView key={current._id} prep={current} useAi={useAi} onChange={changed} onDelete={remove} />
        ) : !listLoading && (
          <Card className="shadow-sm border-dashed">
            <Card.Body className="text-center text-muted py-5">
              <i className="bi bi-chat-square-quote fs-1 d-block mb-2" aria-hidden="true" />
              Name the skills you're being interviewed on. Career Prep searches the web for the questions people really ask, with their best answers, adds questions about your own projects, and lets you practice each one.
            </Card.Body>
          </Card>
        )}
      </Col>
    </Row>
  );
}
