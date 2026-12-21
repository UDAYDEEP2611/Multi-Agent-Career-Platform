import { useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Col, Form, InputGroup, ListGroup, Row, Spinner } from "react-bootstrap";

import { addMemoryFact, clearMemory, deleteMemoryEpisode, deleteMemoryFact, getMemory, recallMemory } from "../../api/memoryApi";

const KIND_LABELS = { goal: "Goal", preference: "Preference", profile: "About you", note: "Note" };
const KIND_COLORS = { goal: "primary", preference: "info", profile: "secondary", note: "dark" };
const AGENT_LABELS = { "data-entry": "Data entry", design: "Design", qa: "Q&A", supervisor: "Supervisor", memory: "Memory" };

const when = (iso) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// The assistant's memory: what it keeps about you across conversations, and
// each past conversation. Everything here can be deleted.
export default function Memory() {
  const [memory, setMemory] = useState(null);
  const [error, setError] = useState("");
  const [fact, setFact] = useState("");
  const [query, setQuery] = useState("");
  const [recalled, setRecalled] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getMemory()
      .then(({ data }) => setMemory(data.memory))
      .catch(() => setError("Unable to load the memory"));
  }, []);

  const run = async (action) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await action();
      setMemory(data.memory);
      setRecalled(null);
      return true;
    } catch (err) {
      setError(err.response?.data?.message || "That didn't work. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const addFact = async (event) => {
    event.preventDefault();
    if (await run(() => addMemoryFact(fact.trim()))) setFact("");
  };

  const testRecall = async (event) => {
    event.preventDefault();
    try {
      const { data } = await recallMemory(query.trim());
      setRecalled(data);
    } catch {
      setError("Unable to search the memory");
    }
  };

  const forgetAll = () => {
    if (window.confirm("Forget every fact and past conversation? This can't be undone.")) run(clearMemory);
  };

  if (!memory) {
    return (
      <div className="container-fluid">
        {error ? <Alert variant="danger">{error}</Alert> : <div className="text-center py-5"><Spinner animation="border" /></div>}
      </div>
    );
  }

  const { facts, episodes, limits } = memory;

  return (
    <div className="container-fluid">
      <div className="d-flex justify-content-between align-items-start flex-wrap gap-3 mb-4">
        <div>
          <h1 className="fw-bold mb-1">Agent Memory</h1>
          <p className="text-secondary mb-0">
            What the assistant remembers about you between conversations. Tell it in the chat
            ("remember that I'm targeting ML roles", "forget …"), or manage it here.
          </p>
        </div>
        <Button variant="outline-danger" size="sm" onClick={forgetAll} disabled={busy || (!facts.length && !episodes.length)}>
          <i className="bi bi-trash me-1" />Forget everything
        </Button>
      </div>

      {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}

      <Row className="g-4 mb-4">
        {[
          ["bi-chat-left-dots", "Short-term", `The last ${limits.recentTurns} turns of the open chat, up to about ${Math.round(limits.recentBudgetChars / 4)} tokens; older turns are summarized. Lets follow-ups like "which of those used Python?" make sense.`],
          ["bi-bookmark-star", "Long-term", `Up to ${limits.facts} facts: goals, preferences and notes. A newer fact of the same kind replaces the older one. Every answer follows them.`],
          ["bi-clock-history", "Episodic", `Each conversation (messages less than ${limits.episodeGapMinutes} minutes apart) is summarized. Recalled by relevance blended with recency (half-life ${limits.recencyHalfLifeDays} days).`]
        ].map(([icon, title, text]) => (
          <Col md={4} key={title}>
            <Card className="h-100 border-0 shadow-sm">
              <Card.Body>
                <div className="fw-semibold mb-1"><i className={`bi ${icon} me-2`} />{title}</div>
                <div className="small text-secondary">{text}</div>
              </Card.Body>
            </Card>
          </Col>
        ))}
      </Row>

      <Row className="g-4">
        <Col lg={6}>
          <Card className="border-0 shadow-sm h-100">
            <Card.Header className="bg-transparent fw-semibold">
              Facts I remember <Badge bg="secondary" className="ms-1">{facts.length}</Badge>
            </Card.Header>
            <Card.Body>
              <Form onSubmit={addFact} className="mb-3">
                <InputGroup>
                  <Form.Control
                    placeholder="e.g. I prefer short answers"
                    value={fact}
                    maxLength={300}
                    onChange={(event) => setFact(event.target.value)}
                    aria-label="Something to remember"
                  />
                  <Button type="submit" disabled={busy || fact.trim().length < 3}>Remember</Button>
                </InputGroup>
              </Form>
              {facts.length === 0 ? (
                <p className="text-secondary small mb-0">Nothing yet.</p>
              ) : (
                <ListGroup variant="flush">
                  {facts.map((item) => (
                    <ListGroup.Item key={item.id} className="d-flex align-items-start gap-2 px-0">
                      <Badge bg={KIND_COLORS[item.kind] || "dark"} className="mt-1">{KIND_LABELS[item.kind] || item.kind}</Badge>
                      <div className="flex-grow-1">
                        <div>{item.text}</div>
                        <div className="small text-secondary">
                          {item.source === "chat" ? "Picked up from the chat" : item.source === "asked" ? "You asked me to remember" : "Added here"} · {when(item.updatedAt)}
                        </div>
                      </div>
                      <Button size="sm" variant="link" className="text-danger p-0" aria-label={`Forget ${item.text}`} disabled={busy} onClick={() => run(() => deleteMemoryFact(item.id))}>
                        <i className="bi bi-x-lg" />
                      </Button>
                    </ListGroup.Item>
                  ))}
                </ListGroup>
              )}
            </Card.Body>
          </Card>
        </Col>

        <Col lg={6}>
          <Card className="border-0 shadow-sm h-100">
            <Card.Header className="bg-transparent fw-semibold">
              Past conversations <Badge bg="secondary" className="ms-1">{episodes.length}</Badge>
            </Card.Header>
            <Card.Body>
              {episodes.length === 0 ? (
                <p className="text-secondary small mb-0">None yet. Chat with the assistant (bottom right).</p>
              ) : (
                <ListGroup variant="flush">
                  {episodes.map((episode) => (
                    <ListGroup.Item key={episode.id} className="d-flex align-items-start gap-2 px-0">
                      <div className="flex-grow-1">
                        <div className="small text-secondary">
                          {when(episode.startedAt)}
                          {episode.open && <Badge bg="success" className="ms-2">This conversation</Badge>}
                        </div>
                        <div>{episode.summary}</div>
                        <div className="d-flex flex-wrap gap-1 mt-1">
                          {episode.agents.map((agent) => <Badge key={agent} bg="light" text="dark" className="border">{AGENT_LABELS[agent] || agent}</Badge>)}
                          {episode.topics.map((topic) => <Badge key={topic} bg="light" text="secondary" className="border fw-normal">#{topic}</Badge>)}
                        </div>
                      </div>
                      <Button size="sm" variant="link" className="text-danger p-0" aria-label="Forget this conversation" disabled={busy} onClick={() => run(() => deleteMemoryEpisode(episode.id))}>
                        <i className="bi bi-x-lg" />
                      </Button>
                    </ListGroup.Item>
                  ))}
                </ListGroup>
              )}
            </Card.Body>
          </Card>
        </Col>

        <Col xs={12}>
          <Card className="border-0 shadow-sm">
            <Card.Header className="bg-transparent fw-semibold">Test recall</Card.Header>
            <Card.Body>
              <p className="small text-secondary">Type a message to see which facts and past conversations the agents would be given for it.</p>
              <Form onSubmit={testRecall}>
                <InputGroup>
                  <Form.Control placeholder="e.g. which LangGraph projects did we look at?" value={query} maxLength={500} onChange={(event) => setQuery(event.target.value)} aria-label="Message to test" />
                  <Button type="submit" variant="outline-primary">Recall</Button>
                </InputGroup>
              </Form>
              {recalled && (
                <div className="mt-3 small">
                  <div className="fw-semibold">Facts ({recalled.facts.length})</div>
                  <ul className="mb-2">{recalled.facts.map((item) => <li key={item.id}>{item.text}</li>)}</ul>
                  <div className="fw-semibold">Conversations ({recalled.episodes.length})</div>
                  <ul className="mb-0">
                    {recalled.episodes.map((item) => <li key={item.id}>{when(item.when)}: {item.summary} <span className="text-secondary">(score {item.score})</span></li>)}
                  </ul>
                </div>
              )}
            </Card.Body>
          </Card>
        </Col>
      </Row>
    </div>
  );
}
