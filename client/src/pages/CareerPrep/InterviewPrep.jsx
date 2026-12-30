import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Badge, Button, Card, Col, Form, ListGroup, Row, Spinner } from "react-bootstrap";
import {
  answerInterviewQuestion, createInterviewPrep, deleteInterviewPrep, getInterviewPrep, getInterviewPreps
} from "../../api/careerPrepApi";
import { PipelineRunning, PipelineTrace, SourceLinks } from "./careerPrepParts";
import { errorText, shortDate } from "./careerPrepText";

const INPUT_MAX = 3000;
const KIND_LABELS = {
  own: { label: "Your question", bg: "dark" },
  concept: { label: "Concept", bg: "info" },
  technical: { label: "Technical", bg: "primary" },
  scenario: { label: "Scenario", bg: "warning" },
  project: { label: "Your work", bg: "success" },
  behavioral: { label: "Behavioral", bg: "secondary" }
};
const AGENTS = [
  ["Planner", "Reads your skills and questions"],
  ["Researcher", "Searches Stack Overflow, Wikipedia, dev.to and more"],
  ["Ranker", "Keeps the most-voted questions and their top answers"],
  ["Interviewer", "Writes questions, including ones about your own projects"],
  ["Answerer", "Answers your own questions from the sources"]
];

const scoreVariant = (score) => (score >= 4 ? "success" : score >= 3 ? "warning" : "danger");

// One question: what a strong answer covers, its sources, and practice
function QuestionCard({ question, prepId, useAi, onAnswered, open, onToggle }) {
  const [answer, setAnswer] = useState("");
  const [showPoints, setShowPoints] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState(null);
  const kind = KIND_LABELS[question.kind] || KIND_LABELS.technical;
  const latest = question.attempts?.[0];

  const check = async (event) => {
    event.preventDefault();
    setChecking(true);
    setError("");
    try {
      const { data } = await answerInterviewQuestion(prepId, { questionId: question.id, answer, useAi });
      setFeedback(data.feedback);
      onAnswered(data.question, data.progress);
    } catch (requestError) {
      setError(errorText(requestError, "Your answer couldn't be checked. Please try again."));
    } finally {
      setChecking(false);
    }
  };

  return (
    <Card className={`cp-question mb-2${open ? " shadow-sm" : ""}`} id={`cp-${question.id}`}>
      <Card.Header as="button" type="button" className="cp-question-head text-start" aria-expanded={open} onClick={onToggle}>
        <div className="d-flex flex-wrap gap-1 mb-1">
          <Badge bg={kind.bg} text={kind.bg === "warning" || kind.bg === "info" ? "dark" : undefined}>{kind.label}</Badge>
          {!["Your questions", "Behavioral"].includes(question.topic) && <Badge bg="light" text="dark" className="border">{question.topic}</Badge>}
          {question.real && <Badge bg="light" text="dark" className="border" title="Asked by real developers, ranked by votes"><i className="bi bi-people me-1" aria-hidden="true" />Real question</Badge>}
          {question.ai && <Badge bg="light" text="primary" className="border"><i className="bi bi-stars me-1" aria-hidden="true" />AI</Badge>}
          {question.gap && <Badge bg="light" text="danger" className="border">Not in your portfolio yet</Badge>}
          {latest && <Badge bg={scoreVariant(latest.score)} className="ms-auto">Practiced · {latest.score}/5</Badge>}
        </div>
        <div className="fw-semibold">{question.question}</div>
      </Card.Header>
      {open && (
        <Card.Body>
          {question.answerPoints.length > 0 && (
            <div className="mb-3">
              {question.kind === "own" ? <div className="small fw-semibold mb-1">What to say</div> : (
                <Button size="sm" variant="link" className="p-0 mb-1" onClick={() => setShowPoints((shown) => !shown)} aria-expanded={showPoints}>
                  <i className={`bi ${showPoints ? "bi-eye-slash" : "bi-eye"} me-1`} aria-hidden="true" />
                  {showPoints ? "Hide" : "Show"} what a strong answer covers{!showPoints ? " (try answering first)" : ""}
                </Button>
              )}
              {(showPoints || question.kind === "own") && (
                <ul className="small mb-0 ps-3 cp-points">
                  {question.answerPoints.map((point) => <li key={point}>{point}</li>)}
                </ul>
              )}
            </div>
          )}
          {question.place && <div className="small text-muted mb-2"><i className="bi bi-person-workspace me-1" aria-hidden="true" />From your portfolio: {question.place}</div>}
          <SourceLinks sources={question.sources} />

          {question.kind !== "own" && (
            <Form onSubmit={check} className="mt-3">
              <Form.Group controlId={`cp-answer-${question.id}`}>
                <Form.Label className="small fw-semibold">Practice: type your answer as you'd say it</Form.Label>
                <Form.Control as="textarea" rows={4} value={answer} maxLength={4000} onChange={(event) => setAnswer(event.target.value)} placeholder={question.kind === "behavioral" || question.kind === "project" ? "The situation, what you did, and the result…" : "Explain it in your own words…"} />
              </Form.Group>
              <div className="d-flex align-items-center gap-2 mt-2">
                <Button type="submit" size="sm" disabled={checking || answer.trim().length < 10}>
                  {checking ? <><Spinner size="sm" className="me-1" />Checking…</> : <><i className="bi bi-check2-circle me-1" aria-hidden="true" />Check my answer</>}
                </Button>
                {latest && !feedback && <span className="small text-muted">Last time: {latest.score}/5</span>}
              </div>
              {error && <Alert variant="danger" className="small mt-2 mb-0">{error}</Alert>}
            </Form>
          )}

          {feedback && (
            <Alert variant={scoreVariant(feedback.score)} className="mt-3 mb-0 small" aria-live="polite">
              <div className="fw-semibold mb-1">
                Score: {feedback.score}/5 <span className="fw-normal text-muted">· {feedback.aiUsed ? "reviewed by the AI" : "checked by rules"}</span>
              </div>
              {feedback.strengths.length > 0 && (<><div className="fw-semibold">Good</div><ul className="mb-1 ps-3">{feedback.strengths.map((item) => <li key={item}>{item}</li>)}</ul></>)}
              {feedback.improve.length > 0 && (<><div className="fw-semibold">To improve</div><ul className="mb-1 ps-3">{feedback.improve.map((item) => <li key={item}>{item}</li>)}</ul></>)}
              {feedback.missed?.length > 0 && !showPoints && (
                <Button size="sm" variant="link" className="p-0" onClick={() => setShowPoints(true)}>See the {feedback.missed.length} point{feedback.missed.length === 1 ? "" : "s"} you didn't cover</Button>
              )}
            </Alert>
          )}
        </Card.Body>
      )}
    </Card>
  );
}

// A saved set: its questions, filters and the pipeline that made it
function PrepView({ prep, useAi, onChange, onDelete }) {
  const [topic, setTopic] = useState("all");
  const [kind, setKind] = useState("all");
  const [open, setOpen] = useState(prep.questions[0]?.id || null);

  const topics = useMemo(() => [...new Set(prep.questions.map((item) => item.topic))], [prep.questions]);
  const kinds = useMemo(() => [...new Set(prep.questions.map((item) => item.kind))], [prep.questions]);
  const shown = prep.questions.filter((item) => (topic === "all" || item.topic === topic) && (kind === "all" || item.kind === kind));

  const answered = (question, progress) => onChange({ ...prep, progress, questions: prep.questions.map((item) => (item.id === question.id ? question : item)) });
  const nextToPractice = () => {
    const next = shown.find((item) => item.kind !== "own" && !item.attempts?.length);
    if (!next) return;
    setOpen(next.id);
    setTimeout(() => document.getElementById(`cp-${next.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  return (
    <div>
      <div className="d-flex flex-wrap align-items-start gap-2 mb-2">
        <div className="me-auto">
          <h4 className="mb-1">{prep.title}</h4>
          <div className="small text-muted">
            {prep.questions.length} questions · practiced {prep.progress.practiced}
            {prep.progress.average !== null ? ` · average ${prep.progress.average}/5` : ""} · {shortDate(prep.createdAt)}
          </div>
        </div>
        <Button size="sm" variant="primary" onClick={nextToPractice} disabled={!shown.some((item) => item.kind !== "own" && !item.attempts?.length)}>
          <i className="bi bi-play-fill me-1" aria-hidden="true" />Next to practice
        </Button>
        <Button size="sm" variant="outline-danger" onClick={onDelete}><i className="bi bi-trash me-1" aria-hidden="true" />Delete</Button>
      </div>

      <PipelineTrace steps={prep.steps} notes={prep.notes} aiUsed={prep.aiUsed} />

      <div className="d-flex flex-wrap gap-2 my-3">
        <Form.Select size="sm" className="cp-filter" aria-label="Topic" value={topic} onChange={(event) => setTopic(event.target.value)}>
          <option value="all">All topics</option>
          {topics.map((item) => <option key={item} value={item}>{item}</option>)}
        </Form.Select>
        <Form.Select size="sm" className="cp-filter" aria-label="Kind of question" value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="all">All kinds</option>
          {kinds.map((item) => <option key={item} value={item}>{KIND_LABELS[item]?.label || item}</option>)}
        </Form.Select>
        <span className="small text-muted align-self-center">{shown.length} shown</span>
      </div>

      {shown.map((question) => (
        <QuestionCard
          key={question.id}
          question={question}
          prepId={prep._id}
          useAi={useAi}
          open={open === question.id}
          onToggle={() => setOpen((current) => (current === question.id ? null : question.id))}
          onAnswered={answered}
        />
      ))}
    </div>
  );
}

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

  useEffect(() => {
    let active = true;
    getInterviewPreps()
      .then(({ data }) => {
        if (!active) return;
        setPreps(data.preps);
        if (data.preps[0] && !fromApplication) getInterviewPrep(data.preps[0]._id).then((reply) => active && setCurrent(reply.data.prep)).catch(() => {});
      })
      .catch((requestError) => active && setError(errorText(requestError, "Your interview sets couldn't be loaded.")))
      .finally(() => active && setListLoading(false));
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [fromApplication]);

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
      if (!controller.signal.aborted) setError(errorText(requestError, "The questions couldn't be built. Please try again."));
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
    setPreps((list) => list.map((item) => (item._id === prep._id ? { ...item, progress: prep.progress } : item)));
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
                label={<span className="small">Use the AI {aiAvailable ? "" : <span className="text-muted">(not running now: rules only)</span>}<span className="text-muted d-block">Adds scenario questions and reviews your answers. Slower.</span></span>}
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
                </ListGroup.Item>
              ))}
            </ListGroup>
          )}
        </Card>
      </Col>

      <Col lg={8}>
        {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}
        {ai && !ai.available && useAi && <Alert variant="secondary" className="small" dismissible onClose={() => setAi(null)}>{ai.message || "The AI isn't available"}, so the questions come from the research and your portfolio.</Alert>}
        {loading ? (
          <PipelineRunning agents={AGENTS} note={useAi && aiAvailable ? "With the AI this takes up to a minute." : "This takes a few seconds."} />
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
