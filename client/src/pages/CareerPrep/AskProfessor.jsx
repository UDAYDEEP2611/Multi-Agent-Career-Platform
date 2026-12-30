import { useEffect, useRef, useState } from "react";
import { Alert, Badge, Button, Card, Col, Form, Row, Spinner } from "react-bootstrap";
import { askProfessor } from "../../api/careerPrepApi";
import { AnswerText, PipelineRunning, PipelineTrace, SourceLinks } from "./careerPrepParts";
import { errorText } from "./careerPrepText";
import { BRAND, BRAND_OFF, LONG_WAIT, QUICK_WAIT } from "../../branding";

const AGENTS = [
  ["Planner", "Finds the subject and what to search for"],
  ["Researcher", "Searches Wikipedia, Stack Overflow, dev.to, Microsoft Learn and more"],
  ["Ranker", "Keeps the sources closest to your question"],
  ["Professor", "Explains the answer thoroughly and cites the sources"]
];

// The conversation is kept for this browser tab only (not on the server)
const SAVED = "uuv.careerPrep.ask";
const MAX_TURNS = 20;
const QUESTION_MAX = 1500;

function load() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SAVED));
    return { subject: String(saved?.subject || ""), turns: Array.isArray(saved?.turns) ? saved.turns : [] };
  } catch {
    return { subject: "", turns: [] };
  }
}

function Turn({ turn, onAsk, busy }) {
  const cited = turn.sources.filter((source) => source.cited);
  const others = turn.sources.filter((source) => !source.cited);
  return (
    <div className="cp-turn mb-4">
      <div className="cp-turn-question">
        <i className="bi bi-person-circle me-2" aria-hidden="true" />{turn.question}
      </div>
      <Card className="shadow-sm cp-turn-answer">
        <Card.Body>
          <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
            <span className="fw-semibold"><i className="bi bi-mortarboard me-1" aria-hidden="true" />{BRAND} · Professor of {turn.subject}</span>
            <Badge bg={turn.aiUsed ? "primary-subtle" : "light"} text={turn.aiUsed ? "primary-emphasis" : "secondary"} className="border fw-normal">
              {turn.aiUsed ? <><i className="bi bi-stars me-1" aria-hidden="true" />{BRAND}, researched on the web</> : `What the sources say (${BRAND}'s writing was off)`}
            </Badge>
          </div>
          {turn.sections?.length ? turn.sections.map((part) => (
            <section key={part.title || "answer"} className={part.title ? "cp-part" : "cp-part cp-part-lead"}>
              {part.title && <h6 className="cp-part-title">{part.title}</h6>}
              <AnswerText text={part.text} sources={turn.sources} />
            </section>
          )) : <AnswerText text={turn.answer} sources={turn.sources} />}
          {turn.aiUsed && <p className="small text-muted fst-italic mb-3">Udovra can get details wrong: check anything important against the sources below.</p>}
          {turn.keyPoints.length > 0 && (
            <div className="cp-keypoints mb-3">
              <div className="small fw-semibold mb-1">Remember</div>
              <ul className="small mb-0 ps-3">{turn.keyPoints.map((point) => <li key={point}>{point}</li>)}</ul>
            </div>
          )}
          {cited.length > 0 && (
            <ol className="small cp-cited mb-2">
              {cited.map((source) => (
                <li key={source.id} value={Number(source.id)}>
                  <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>
                </li>
              ))}
            </ol>
          )}
          {others.length > 0 && <SourceLinks sources={others} />}
          {turn.followUps.length > 0 && (
            <div className="d-flex flex-wrap gap-1 mt-3">
              <span className="small text-muted me-1 align-self-center">Ask next:</span>
              {turn.followUps.map((item) => (
                <Button key={item} size="sm" variant="outline-primary" className="cp-chip text-start" disabled={busy} onClick={() => onAsk(item)}>{item}</Button>
              ))}
            </div>
          )}
          <div className="mt-3"><PipelineTrace steps={turn.steps} notes={turn.notes} aiUsed={turn.aiUsed} /></div>
        </Card.Body>
      </Card>
    </div>
  );
}

// Ask a Professor: questions on a subject, answered thoroughly from the web
// by the AI acting as a university professor of it
export default function AskProfessor({ aiAvailable }) {
  const [saved] = useState(load);
  const [subject, setSubject] = useState(saved.subject);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState(saved.turns);
  const [useAi, setUseAi] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [ai, setAi] = useState(null);
  const abortRef = useRef(null);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    try {
      sessionStorage.setItem(SAVED, JSON.stringify({ subject, turns: turns.slice(-MAX_TURNS) }));
    } catch {
      // the tab keeps it in memory
    }
  }, [subject, turns]);

  const ask = async (text) => {
    const asked = String(text || "").trim();
    if (asked.length < 5 || loading) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError("");
    setAi(null);
    setQuestion(asked);
    // The last two answers on this subject give the professor context
    const earlier = turns.filter((turn) => !subject.trim() || turn.subject.toLowerCase() === subject.trim().toLowerCase()).slice(-2)
      .map((turn) => ({ question: turn.question, answer: turn.answer }));
    try {
      const { data } = await askProfessor({ question: asked, subject: subject.trim(), earlier, useAi }, controller.signal);
      setTurns((list) => [...list, { ...data.reply, at: new Date().toISOString() }].slice(-MAX_TURNS));
      setAi(data.ai);
      setQuestion("");
      if (!subject.trim()) setSubject(data.reply.subject);
      // To the start of the new answer
      setTimeout(() => [...document.querySelectorAll(".cp-turn")].pop()?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (requestError) {
      if (!controller.signal.aborted) setError(errorText(requestError, `${BRAND} couldn't answer. Please try again.`));
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  };

  const submit = (event) => {
    event.preventDefault();
    ask(question);
  };

  const clear = () => {
    if (turns.length && !window.confirm("Clear this conversation?")) return;
    setTurns([]);
    setError("");
  };

  return (
    <Row className="g-4">
      <Col lg={4}>
        <Card className="shadow-sm mb-3 cp-ask-form">
          <Card.Body>
            <Form onSubmit={submit}>
              <Form.Group controlId="cp-ask-subject" className="mb-2">
                <Form.Label className="small fw-semibold">Subject</Form.Label>
                <Form.Control value={subject} maxLength={80} onChange={(event) => setSubject(event.target.value)} placeholder="e.g. Kafka, Operating systems, Statistics" />
                <Form.Text>The professor teaches this subject. Leave it empty to let your question decide.</Form.Text>
              </Form.Group>
              <Form.Group controlId="cp-ask-question" className="mb-2">
                <Form.Label className="small fw-semibold">Your question</Form.Label>
                <Form.Control
                  as="textarea"
                  rows={4}
                  value={question}
                  maxLength={QUESTION_MAX}
                  onChange={(event) => setQuestion(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) submit(event);
                  }}
                  placeholder="How does Kafka keep messages in order?"
                />
                <Form.Text>Ctrl or ⌘ + Enter to ask.</Form.Text>
              </Form.Group>
              <Form.Check
                type="switch"
                id="cp-ask-ai"
                className="mb-3"
                checked={useAi}
                onChange={(event) => setUseAi(event.target.checked)}
                label={<span className="small">Use Udovra {aiAvailable ? "" : <span className="text-muted">(not available now: you get what the sources say)</span>}</span>}
              />
              <Button type="submit" className="w-100" disabled={loading || question.trim().length < 5}>
                {loading ? <><Spinner size="sm" className="me-2" />Researching…</> : <><i className="bi bi-send me-2" aria-hidden="true" />Ask the professor</>}
              </Button>
            </Form>
          </Card.Body>
        </Card>
        <p className="small text-muted">
          Each answer is researched on the web first (Wikipedia, Stack Overflow's top answers, dev.to, Microsoft Learn, and the whole web when it's on), then explained with numbered links to its sources. The conversation stays in this browser tab only.
        </p>
        {turns.length > 0 && <Button size="sm" variant="outline-secondary" onClick={clear}><i className="bi bi-x-circle me-1" aria-hidden="true" />Clear the conversation</Button>}
      </Col>

      <Col lg={8}>
        {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}
        {ai && !ai.available && useAi && <Alert variant="secondary" className="small" dismissible onClose={() => setAi(null)}>{BRAND_OFF}, so the answer is what the best sources say.</Alert>}
        {turns.length === 0 && !loading && (
          <Card className="shadow-sm border-dashed">
            <Card.Body className="text-center text-muted py-5">
              <i className="bi bi-mortarboard fs-1 d-block mb-2" aria-hidden="true" />
              Ask anything you're studying for an interview. Udovra, as a professor of the subject, researches it on the web and explains it thoroughly: the direct answer, how it works, an example, the common mistakes, and why it matters, with links to the sources.
            </Card.Body>
          </Card>
        )}
        {turns.map((turn, index) => <Turn key={`${turn.at}-${index}`} turn={turn} onAsk={ask} busy={loading} />)}
        {loading && (
          <>
            <div className="cp-turn-question mb-2"><i className="bi bi-person-circle me-2" aria-hidden="true" />{question}</div>
            <PipelineRunning agents={AGENTS} note={useAi && aiAvailable ? LONG_WAIT : QUICK_WAIT} />
          </>
        )}
      </Col>
    </Row>
  );
}
