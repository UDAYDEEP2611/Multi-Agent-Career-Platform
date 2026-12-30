import { useEffect, useState } from "react";
import { Badge, Card, Collapse, Button, Spinner } from "react-bootstrap";

// Pieces shared by Interview Prep and the Skill Gap Plan

const SOURCE_ICONS = { stackoverflow: "bi-stack-overflow", wikipedia: "bi-wikipedia", devto: "bi-journal-text", github: "bi-github", mslearn: "bi-microsoft", brave: "bi-globe2" };

// Where something came from, as links
export function SourceLinks({ sources }) {
  if (!sources?.length) return null;
  return (
    <div className="small cp-sources">
      <span className="text-muted me-1">Sources:</span>
      {sources.map((source) => (
        <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer" className="me-2 d-inline-block text-truncate cp-source" title={source.title}>
          <i className={`bi ${SOURCE_ICONS[source.source] || "bi-link-45deg"} me-1`} aria-hidden="true" />{source.title}
        </a>
      ))}
    </div>
  );
}

// While the agents work: what each one does. The server answers once, at
// the end, so nothing here claims a step has finished.
export function PipelineRunning({ agents, note }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Card className="shadow-sm" aria-live="polite">
      <Card.Body>
        <div className="d-flex align-items-center gap-2 mb-3">
          <Spinner size="sm" />
          <strong>The agents are working</strong>
          <span className="text-muted small ms-auto">{seconds}s · {note}</span>
        </div>
        <ol className="cp-pipeline mb-0">
          {agents.map(([name, does]) => (
            <li key={name}><span className="fw-semibold">{name}</span> <span className="text-muted">{does}</span></li>
          ))}
        </ol>
      </Card.Body>
    </Card>
  );
}

// What each agent did, after the run
export function PipelineTrace({ steps, notes, aiUsed }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="cp-trace">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <Badge bg={aiUsed ? "primary" : "secondary"}>
          <i className={`bi ${aiUsed ? "bi-stars" : "bi-gear"} me-1`} aria-hidden="true" />{aiUsed ? "Researched, then written with the AI" : "Researched, written by rules"}
        </Badge>
        <Button size="sm" variant="link" className="p-0" onClick={() => setOpen((shown) => !shown)} aria-expanded={open}>
          {open ? "Hide" : "Show"} how it was made ({steps.length} agents)
        </Button>
      </div>
      <Collapse in={open}>
        <div>
          <ol className="cp-pipeline small mt-2 mb-0">
            {steps.map((step) => (
              <li key={step.agent}><span className="fw-semibold">{step.agent}</span> <span className="text-muted">{step.did}{step.ms ? ` · ${(step.ms / 1000).toFixed(1)}s` : ""}</span></li>
            ))}
          </ol>
        </div>
      </Collapse>
      {notes?.length > 0 && <ul className="small text-muted mt-2 mb-0 ps-3">{notes.map((note) => <li key={note}>{note}</li>)}</ul>}
    </div>
  );
}
