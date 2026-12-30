import { useMemo, useState } from "react";
import { Alert, Badge, Button, Card, Form, Spinner } from "react-bootstrap";
import { answerInterviewQuestion } from "../../api/careerPrepApi";
import { AnswerText, PipelineTrace, SourceLinks } from "./careerPrepParts";
import { errorText, shortDate } from "./careerPrepText";
import SaveForReview from "../Billing/SaveForReview";
import ProFeatureCard from "../Billing/ProFeatureCard";
import { promptIfProRequired } from "../Billing/upgradePrompt";
import { expiryDate } from "../Billing/storageStore";

// A question set (Interview Prep and Study Questions): its questions, with
// what a strong answer covers, the model answer to study (study sets), the
// sources, and practice with feedback

const KIND_LABELS = {
  own: { label: "Your question", bg: "dark" },
  concept: { label: "Concept", bg: "info" },
  technical: { label: "Technical", bg: "primary" },
  scenario: { label: "Scenario", bg: "warning" },
  project: { label: "Your work", bg: "success" },
  behavioral: { label: "Behavioral", bg: "secondary" }
};

// Study sets: how hard each question is
const LEVEL_LABELS = {
  basics: { label: "Basics", bg: "info" },
  intermediate: { label: "Intermediate", bg: "primary" },
  advanced: { label: "Advanced", bg: "warning" },
  real: { label: "Real-world", bg: "secondary" }
};
const labelOf = (question) => (question.level ? LEVEL_LABELS[question.level] : KIND_LABELS[question.kind]) || KIND_LABELS.technical;

const scoreVariant = (score) => (score >= 4 ? "success" : score >= 3 ? "warning" : "danger");

// One question: what a strong answer covers, its sources, and practice
export function QuestionCard({ question, prepId, useAi, onAnswered, open, onToggle, onFollowUp }) {
  const [answer, setAnswer] = useState("");
  const [showPoints, setShowPoints] = useState(false);
  const [showAnswer, setShowAnswer] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState(null);
  // Pro: whether the answer was reviewed in depth, and the follow-up it led to
  const [adaptive, setAdaptive] = useState(null);
  const [followUp, setFollowUp] = useState(null);
  const kind = labelOf(question);
  const latest = question.attempts?.[0];

  const check = async (event) => {
    event.preventDefault();
    setChecking(true);
    setError("");
    try {
      const { data } = await answerInterviewQuestion(prepId, { questionId: question.id, answer, useAi });
      setFeedback(data.feedback);
      setAdaptive(Boolean(data.adaptive));
      setFollowUp(data.followUp || null);
      onAnswered(data.question, data.progress, data.followUp);
    } catch (requestError) {
      promptIfProRequired(requestError);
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
          {!question.level && !["Your questions", "Behavioral"].includes(question.topic) && <Badge bg="light" text="dark" className="border">{question.topic}</Badge>}
          {question.followUpOf && <Badge bg="light" text="primary" className="border"><i className="bi bi-arrow-return-right me-1" aria-hidden="true" />Follow-up</Badge>}
          {question.real && <Badge bg="light" text="dark" className="border" title="Asked by real developers, ranked by votes"><i className="bi bi-people me-1" aria-hidden="true" />Real question{question.votes ? ` · ${question.votes.toLocaleString("en-US")} votes` : ""}</Badge>}
          {question.ai && <Badge bg="light" text="primary" className="border"><i className="bi bi-stars me-1" aria-hidden="true" />Udovra</Badge>}
          {question.gap && <Badge bg="light" text="danger" className="border">Not in your portfolio yet</Badge>}
          {latest && <Badge bg={scoreVariant(latest.score)} className="ms-auto">Practiced · {latest.score}/5</Badge>}
        </div>
        <div className="fw-semibold">{question.question}</div>
      </Card.Header>
      {open && (
        <Card.Body>
          {question.answer && (
            <div className="mb-3">
              <Button size="sm" variant={showAnswer ? "outline-secondary" : "outline-primary"} className="mb-2" onClick={() => setShowAnswer((shown) => !shown)} aria-expanded={showAnswer}>
                <i className={`bi ${showAnswer ? "bi-eye-slash" : "bi-mortarboard"} me-1`} aria-hidden="true" />
                {showAnswer ? "Hide the answer" : question.real ? "Show the top-voted answer" : "Show the answer"}
              </Button>
              {showAnswer && (
                <div className="cp-answer">
                  <AnswerText text={question.answer} />
                  {question.real && <div className="small text-muted">The most-voted answer on Stack Overflow, shortened; code is left out. Read it all at the source.</div>}
                </div>
              )}
            </div>
          )}
          {question.answerPoints.length > 0 && (
            <div className="mb-3">
              {question.kind === "own" ? <div className="small fw-semibold mb-1">What to say</div> : (
                <Button size="sm" variant="link" className="p-0 mb-1" onClick={() => setShowPoints((shown) => !shown)} aria-expanded={showPoints}>
                  <i className={`bi ${showPoints ? "bi-eye-slash" : "bi-eye"} me-1`} aria-hidden="true" />
                  {showPoints ? "Hide" : "Show"} what a strong answer covers{!showPoints && !question.answer ? " (try answering first)" : ""}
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
                Score: {feedback.score}/5 <span className="fw-normal text-muted">· {feedback.aiUsed ? "reviewed by Udovra" : "checked by built-in rules"}</span>
              </div>
              {feedback.strengths.length > 0 && (<><div className="fw-semibold">Good</div><ul className="mb-1 ps-3">{feedback.strengths.map((item) => <li key={item}>{item}</li>)}</ul></>)}
              {feedback.improve.length > 0 && (<><div className="fw-semibold">To improve</div><ul className="mb-1 ps-3">{feedback.improve.map((item) => <li key={item}>{item}</li>)}</ul></>)}
              {feedback.missed?.length > 0 && !showPoints && (
                <Button size="sm" variant="link" className="p-0" onClick={() => setShowPoints(true)}>See the {feedback.missed.length} point{feedback.missed.length === 1 ? "" : "s"} you didn't cover</Button>
              )}
              {feedback.detail?.length > 0 && (
                <div className="cp-breakdown mt-2">
                  <div className="fw-semibold mb-1">Detailed feedback <span className="uuv-pro-tag ms-1">Pro</span></div>
                  {feedback.detail.map((row) => (
                    <div key={row.id} className="cp-breakdown-row">
                      <div className="d-flex justify-content-between"><span>{row.label}</span><span className="fw-semibold">{row.score}%</span></div>
                      <div className="cp-breakdown-bar" role="presentation"><span style={{ width: `${Math.max(2, Math.min(100, row.score))}%` }} /></div>
                      <div className="text-body-secondary">{row.note}</div>
                    </div>
                  ))}
                </div>
              )}
            </Alert>
          )}
          {followUp && (
            <Alert variant="info" className="small mt-2 mb-0">
              <i className="bi bi-arrow-return-right me-1" aria-hidden="true" />Udovra added a follow-up question right after this one.{" "}
              <Button size="sm" variant="link" className="p-0 align-baseline" onClick={() => onFollowUp?.(followUp.id)}>Answer it now</Button>
            </Alert>
          )}
          {feedback && adaptive === false && (
            <ProFeatureCard feature="adaptiveInterview" compact className="mt-2" />
          )}
        </Card.Body>
      )}
    </Card>
  );
}

// A saved set: its questions, filters and the pipeline that made it
export function PrepView({ prep, useAi, onChange, onDelete, kind: itemKind = "interview" }) {
  const [topic, setTopic] = useState("all");
  const [kind, setKind] = useState("all");
  const [open, setOpen] = useState(prep.questions[0]?.id || null);

  const topics = useMemo(() => [...new Set(prep.questions.map((item) => item.topic))], [prep.questions]);
  // Study sets are filtered by level, interview sets by kind
  const study = prep.mode === "study";
  const sortOf = (item) => (study ? item.level : item.kind);
  const kinds = useMemo(() => [...new Set(prep.questions.map((item) => (study ? item.level : item.kind)))], [prep.questions, study]);
  const shown = prep.questions.filter((item) => (topic === "all" || item.topic === topic) && (kind === "all" || sortOf(item) === kind));

  // A Pro follow-up goes right after the question it follows
  const answered = (question, progress, followUp) => {
    const questions = prep.questions.flatMap((item) => {
      if (item.id !== question.id) return [item];
      return followUp && !prep.questions.some((other) => other.id === followUp.id) ? [question, followUp] : [question];
    });
    onChange({ ...prep, progress, questions });
  };
  const goTo = (id) => {
    setTopic("all");
    setKind("all");
    setOpen(id);
    setTimeout(() => document.getElementById(`cp-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };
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
            {prep.saved ? " · saved for review" : prep.expiresAt ? ` · kept until ${expiryDate(prep.expiresAt)}` : ""}
          </div>
        </div>
        <SaveForReview kind={itemKind} id={prep._id} saved={prep.saved} expiresAt={prep.expiresAt} onSaved={() => onChange({ ...prep, saved: true, expiresAt: null, savedAt: new Date().toISOString() })} />
        <Button size="sm" variant="primary" onClick={nextToPractice} disabled={!shown.some((item) => item.kind !== "own" && !item.attempts?.length)}>
          <i className="bi bi-play-fill me-1" aria-hidden="true" />Next to practice
        </Button>
        <Button size="sm" variant="outline-danger" onClick={onDelete}><i className="bi bi-trash me-1" aria-hidden="true" />Delete</Button>
      </div>

      <PipelineTrace steps={prep.steps} notes={prep.notes} aiUsed={prep.aiUsed} />

      <div className="d-flex flex-wrap gap-2 my-3">
        {topics.length > 1 && (
          <Form.Select size="sm" className="cp-filter" aria-label="Topic" value={topic} onChange={(event) => setTopic(event.target.value)}>
            <option value="all">All topics</option>
            {topics.map((item) => <option key={item} value={item}>{item}</option>)}
          </Form.Select>
        )}
        <Form.Select size="sm" className="cp-filter" aria-label={study ? "Level" : "Kind of question"} value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="all">{study ? "All levels" : "All kinds"}</option>
          {kinds.map((item) => <option key={item} value={item}>{(study ? LEVEL_LABELS : KIND_LABELS)[item]?.label || item}</option>)}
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
          onFollowUp={goTo}
        />
      ))}
    </div>
  );
}
