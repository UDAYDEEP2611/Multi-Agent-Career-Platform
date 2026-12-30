import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Alert, Button, Card, Col, Form, ListGroup, Row, Spinner } from "react-bootstrap";
import { createStudySet, deleteInterviewPrep, getInterviewPrep, getStudySets } from "../../api/careerPrepApi";
import { PipelineRunning } from "./careerPrepParts";
import { errorText, shortDate } from "./careerPrepText";
import { expiryDate } from "../Billing/storageStore";
import { promptIfProRequired } from "../Billing/upgradePrompt";
import { PrepView } from "./QuestionSet";
import { BRAND_OFF, LONG_WAIT, QUICK_WAIT } from "../../branding";

const AGENTS = [
  ["Planner", "Reads the subject and level"],
  ["Researcher", "Searches Stack Overflow, Wikipedia, dev.to, Microsoft Learn and more"],
  ["Ranker", "Keeps real questions with their top-voted answers"],
  ["Professor", "Writes questions with model answers at each level"],
  ["Assembler", "Puts about 35 questions together, basics first"]
];

const LEVELS = [
  ["all", "Every level (about 35 questions)"],
  ["basics", "Basics"],
  ["intermediate", "Intermediate"],
  ["advanced", "Advanced"]
];

const SUGGESTIONS = ["Kafka", "SQL joins", "System design", "Kubernetes", "React hooks", "Python", "Machine learning", "AWS"];

// Study Questions: sample interview questions on one subject with answers
// to study, then practice
export default function StudyQuestions({ aiAvailable, maxSets }) {
  const [subject, setSubject] = useState("");
  const [level, setLevel] = useState("all");
  const [useAi, setUseAi] = useState(true);
  const [sets, setSets] = useState([]);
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
    getStudySets()
      .then(({ data }) => {
        if (!active) return;
        setSets(data.preps);
        const first = linkedPrep || data.preps[0]?._id;
        if (first) getInterviewPrep(first).then((reply) => active && setCurrent(reply.data.prep)).catch(() => {});
      })
      .catch((requestError) => active && setError(errorText(requestError, "Your study sets couldn't be loaded.")))
      .finally(() => active && setListLoading(false));
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [linkedPrep]);

  const build = async (event) => {
    event.preventDefault();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError("");
    setAi(null);
    try {
      const { data } = await createStudySet({ subject, level, useAi }, controller.signal);
      setCurrent(data.prep);
      setAi(data.ai);
      setSets((list) => [{ ...data.prep }, ...list]);
    } catch (requestError) {
      if (!controller.signal.aborted && !promptIfProRequired(requestError)) setError(errorText(requestError, "The study questions couldn't be built. Please try again."));
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  };

  const open = async (setId) => {
    setError("");
    try {
      setCurrent((await getInterviewPrep(setId)).data.prep);
    } catch (requestError) {
      setError(errorText(requestError, "That study set couldn't be opened."));
    }
  };

  const remove = async () => {
    if (!current || !window.confirm(`Delete "${current.title}" and its practice answers?`)) return;
    try {
      await deleteInterviewPrep(current._id);
      setSets((list) => list.filter((item) => item._id !== current._id));
      setCurrent(null);
    } catch (requestError) {
      setError(errorText(requestError, "It couldn't be deleted."));
    }
  };

  const changed = (set) => {
    setCurrent(set);
    setSets((list) => list.map((item) => (item._id === set._id ? { ...item, progress: set.progress, saved: set.saved, expiresAt: set.expiresAt } : item)));
  };

  const full = sets.length >= maxSets;

  return (
    <Row className="g-4">
      <Col lg={4}>
        <Card className="shadow-sm mb-3">
          <Card.Body>
            <Form onSubmit={build}>
              <Form.Group controlId="cp-study-subject" className="mb-2">
                <Form.Label className="small fw-semibold">Subject to study</Form.Label>
                <Form.Control value={subject} maxLength={80} onChange={(event) => setSubject(event.target.value)} placeholder="e.g. Kafka, SQL joins, system design" />
                <div className="d-flex flex-wrap gap-1 mt-2">
                  {SUGGESTIONS.map((item) => (
                    <Button key={item} size="sm" variant="outline-secondary" className="cp-chip" onClick={() => setSubject(item)}>{item}</Button>
                  ))}
                </div>
              </Form.Group>
              <Form.Group controlId="cp-study-level" className="mb-2">
                <Form.Label className="small fw-semibold">Level</Form.Label>
                <Form.Select value={level} onChange={(event) => setLevel(event.target.value)}>
                  {LEVELS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </Form.Select>
              </Form.Group>
              <Form.Check
                type="switch"
                id="cp-study-ai"
                className="mb-3"
                checked={useAi}
                onChange={(event) => setUseAi(event.target.checked)}
                label={<span className="small">Use Udovra {aiAvailable ? "" : <span className="text-muted">(not available now: real questions and rules only)</span>}<span className="text-muted d-block">Writes questions with model answers at each level. Slower.</span></span>}
              />
              <Button type="submit" className="w-100" disabled={loading || subject.trim().length < 2 || full}>
                {loading ? <><Spinner size="sm" className="me-2" />Researching…</> : <><i className="bi bi-journal-bookmark me-2" aria-hidden="true" />Get study questions</>}
              </Button>
              {full && <Form.Text className="d-block mt-1">You have {maxSets} study sets, the most you can keep. Delete one to make another.</Form.Text>}
            </Form>
          </Card.Body>
        </Card>

        <Card className="shadow-sm">
          <Card.Header className="small fw-semibold">Your study sets</Card.Header>
          {listLoading ? <Card.Body><Spinner size="sm" /></Card.Body> : sets.length === 0 ? (
            <Card.Body className="small text-muted">None yet. Pick a subject above to start.</Card.Body>
          ) : (
            <ListGroup variant="flush">
              {sets.map((item) => (
                <ListGroup.Item key={item._id} action active={current?._id === item._id} onClick={() => open(item._id)}>
                  <div className="fw-semibold text-truncate">{item.title}</div>
                  <div className="small opacity-75">{item.count} questions · {item.progress.practiced} practiced{item.progress.average !== null ? ` · avg ${item.progress.average}/5` : ""} · {shortDate(item.createdAt)}</div>
                  <div className="small opacity-75">{item.saved ? <><i className="bi bi-bookmark-check me-1" aria-hidden="true" />Saved</> : item.expiresAt ? `Kept until ${expiryDate(item.expiresAt)}` : null}</div>
                </ListGroup.Item>
              ))}
            </ListGroup>
          )}
        </Card>
      </Col>

      <Col lg={8}>
        {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}
        {ai && !ai.available && useAi && <Alert variant="secondary" className="small" dismissible onClose={() => setAi(null)}>{BRAND_OFF}, so the set is real questions with their answers and study questions.</Alert>}
        {loading ? (
          <PipelineRunning agents={AGENTS} note={useAi && aiAvailable ? LONG_WAIT : QUICK_WAIT} />
        ) : current ? (
          <PrepView key={current._id} prep={current} useAi={useAi} onChange={changed} onDelete={remove} />
        ) : !listLoading && (
          <Card className="shadow-sm border-dashed">
            <Card.Body className="text-center text-muted py-5">
              <i className="bi bi-journal-bookmark fs-1 d-block mb-2" aria-hidden="true" />
              Pick a subject and get about 35 sample interview questions with answers to study: the basics, how it works, advanced scenarios, and the most-voted real questions developers ask, with their top answers. Then practice answering each one.
            </Card.Body>
          </Card>
        )}
      </Col>
    </Row>
  );
}
