import { useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Col, Form, Row, Spinner, Table } from "react-bootstrap";

import { createMcpToken, getMcpAccess, revokeMcpToken, testMcpToken } from "../../api/mcpApi";
import { API_URL, STATIC_SITE } from "../../staticSite";

const date = (value) => (value ? new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "never");
const STATUS_COLORS = { active: "success", expired: "secondary", revoked: "danger" };

// Connect MCP clients (Claude Code, IDEs, other agents) to your portfolio:
// the tools, and personal access tokens for the HTTP endpoint.
export default function McpAccess() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ name: "", write: false, days: 30 });
  const [made, setMade] = useState(null); // { token, name }
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [testing, setTesting] = useState({ token: "", busy: false, result: null, error: "" });

  const load = () => getMcpAccess().then(({ data: body }) => setData(body)).catch(() => setError("Unable to load MCP access"));
  useEffect(() => {
    load();
  }, []);

  const endpoint = `${API_URL || window.location.origin}${data?.server.path || "/mcp"}`;

  const create = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data: body } = await createMcpToken({ name: form.name.trim(), scopes: form.write ? ["read", "write"] : ["read"], days: Number(form.days) });
      setMade({ token: body.token, name: body.tokenInfo.name });
      setCopied(false);
      setForm({ name: "", write: false, days: 30 });
      await load();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to make the token");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (token) => {
    if (!window.confirm(`Revoke "${token.name}"? Clients using it stop working at once.`)) return;
    try {
      await revokeMcpToken(token.id);
      await load();
    } catch {
      setError("Unable to revoke the token");
    }
  };

  const test = async (event) => {
    event.preventDefault();
    setTesting((now) => ({ ...now, busy: true, result: null, error: "" }));
    try {
      const { data: body } = await testMcpToken(testing.token.trim());
      setTesting((now) => ({ ...now, busy: false, result: body }));
      await load();
    } catch (err) {
      setTesting((now) => ({ ...now, busy: false, error: err.response?.data?.message || "Unable to test the token" }));
    }
  };

  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  if (!data) {
    return <div className="container-fluid">{error ? <Alert variant="danger">{error}</Alert> : <div className="text-center py-5"><Spinner animation="border" /></div>}</div>;
  }

  const readTools = data.tools.filter((tool) => tool.scope === "read");
  const writeTools = data.tools.filter((tool) => tool.scope === "write");
  const token = made?.token || "uuv_mcp_…";
  const claudeCode = `claude mcp add --transport http ultraunityverse ${endpoint} --header "Authorization: Bearer ${token}"`;
  const jsonConfig = JSON.stringify({ servers: { ultraunityverse: { type: "http", url: endpoint, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);

  return (
    <div className="container-fluid">
      <div className="mb-4">
        <h1 className="fw-bold mb-1">MCP Access</h1>
        <p className="text-secondary mb-0">
          Your portfolio as a Model Context Protocol server ({data.server.name} {data.server.version}, {STATIC_SITE ? "running in your browser" : "Streamable HTTP"}). The assistant's
          agents use these same tools; connect your own MCP clients with a token.
        </p>
      </div>

      {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}

      <Row className="g-4 mb-4">
        <Col lg={5}>
          <Card className="border-0 shadow-sm h-100">
            <Card.Header className="bg-transparent fw-semibold">New token</Card.Header>
            <Card.Body>
              <Form onSubmit={create}>
                <Form.Group className="mb-3">
                  <Form.Label className="small">Name</Form.Label>
                  <Form.Control value={form.name} maxLength={60} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Claude Code on my laptop" />
                </Form.Group>
                <Form.Group className="mb-3">
                  <Form.Check
                    type="switch"
                    id="mcp-write"
                    label="Allow changes (write tools)"
                    checked={form.write}
                    onChange={(event) => setForm({ ...form, write: event.target.checked })}
                  />
                  <Form.Text>
                    Read tools search and review. Write tools add to your buffer, change resume settings, visibility and designs; every change can be undone.
                  </Form.Text>
                </Form.Group>
                <Form.Group className="mb-3">
                  <Form.Label className="small">Expires after</Form.Label>
                  <Form.Select value={form.days} onChange={(event) => setForm({ ...form, days: event.target.value })}>
                    {data.options.days.map((days) => <option key={days} value={days}>{days} days</option>)}
                  </Form.Select>
                </Form.Group>
                <Button type="submit" disabled={busy || !form.name.trim() || !data.server.enabled}>Make token</Button>
                {!data.server.enabled && <div className="small text-danger mt-2">The HTTP endpoint is turned off on this server.</div>}
              </Form>
            </Card.Body>
          </Card>
        </Col>
        <Col lg={7}>
          <Card className="border-0 shadow-sm h-100">
            <Card.Header className="bg-transparent fw-semibold">Connect a client</Card.Header>
            <Card.Body>
              {made && (
                <Alert variant="warning" className="small">
                  <div className="fw-semibold mb-1">Copy "{made.name}" now: it won't be shown again.</div>
                  <code className="text-break">{made.token}</code>
                  <div className="mt-2">
                    <Button size="sm" variant="outline-dark" onClick={() => copy(made.token)}>{copied ? "Copied" : "Copy token"}</Button>
                  </div>
                </Alert>
              )}
              {STATIC_SITE && (
                <Alert variant="info" className="small">
                  The demo's MCP server runs in your browser, so outside clients can't reach it. Tokens work as in the full app:
                  try one with <strong>Test a token</strong> below. With the full app, connect a client like this:
                </Alert>
              )}
              <div className="small text-secondary mb-1">Endpoint</div>
              <code className="d-block mb-3 text-break">{endpoint}</code>
              <div className="small text-secondary mb-1">Claude Code</div>
              <pre className="bg-body-tertiary border rounded p-2 small text-wrap text-break">{claudeCode}</pre>
              <div className="small text-secondary mb-1">Clients configured with JSON (URL and headers)</div>
              <pre className="bg-body-tertiary border rounded p-2 small mb-0">{jsonConfig}</pre>
            </Card.Body>
          </Card>
        </Col>
      </Row>

      <Card className="border-0 shadow-sm mb-4">
        <Card.Header className="bg-transparent fw-semibold">Your tokens</Card.Header>
        <Card.Body className="p-0">
          {data.tokens.length === 0 ? (
            <p className="text-secondary small p-3 mb-0">None yet.</p>
          ) : (
            <Table responsive className="mb-0 small align-middle">
              <thead><tr><th>Name</th><th>Token</th><th>Scopes</th><th>Last used</th><th>Calls</th><th>Expires</th><th>Status</th><th /></tr></thead>
              <tbody>
                {data.tokens.map((item) => (
                  <tr key={item.id}>
                    <td className="fw-medium">{item.name}</td>
                    <td><code>{item.prefix}…</code></td>
                    <td>{item.scopes.join(", ")}</td>
                    <td>{date(item.lastUsedAt)}</td>
                    <td>{item.calls}</td>
                    <td>{date(item.expiresAt)}</td>
                    <td><Badge bg={STATUS_COLORS[item.status]}>{item.status}</Badge></td>
                    <td className="text-end">
                      {item.status === "active" && <Button size="sm" variant="outline-danger" onClick={() => revoke(item)}>Revoke</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card.Body>
      </Card>

      <Card className="border-0 shadow-sm mb-4">
        <Card.Header className="bg-transparent fw-semibold">Test a token</Card.Header>
        <Card.Body>
          <p className="small text-secondary">
            Connects to the MCP server with the token, as a client would, and lists the tools its scopes give.
          </p>
          <Form onSubmit={test} className="d-flex gap-2 flex-wrap">
            <Form.Control
              className="flex-grow-1"
              style={{ minWidth: 220 }}
              value={testing.token}
              onChange={(event) => setTesting({ ...testing, token: event.target.value })}
              placeholder="uuv_mcp_…"
              aria-label="Token to test"
              autoComplete="off"
            />
            <Button type="submit" variant="outline-primary" disabled={testing.busy || !testing.token.trim()}>
              {testing.busy ? "Testing…" : "Test"}
            </Button>
          </Form>
          {testing.error && <Alert variant="danger" className="small mt-3 mb-0">{testing.error}</Alert>}
          {testing.result && (
            <Alert variant="success" className="small mt-3 mb-0">
              <div className="fw-semibold mb-1">
                "{testing.result.token.name}" works ({testing.result.token.scopes.join(" and ")}): {testing.result.tools.length} tools
              </div>
              <div className="d-flex flex-wrap gap-1">
                {testing.result.tools.map((name) => <Badge key={name} bg="light" text="dark" className="border fw-normal">{name}</Badge>)}
              </div>
            </Alert>
          )}
        </Card.Body>
      </Card>

      <Card className="border-0 shadow-sm">
        <Card.Header className="bg-transparent fw-semibold">Tools ({data.tools.length})</Card.Header>
        <Card.Body>
          <Row className="g-4">
            {[["Read", readTools, "bi-search"], ["Write", writeTools, "bi-pencil-square"]].map(([label, list, icon]) => (
              <Col md={6} key={label}>
                <div className="fw-semibold small mb-2"><i className={`bi ${icon} me-1`} />{label} ({list.length})</div>
                <div className="d-flex flex-wrap gap-1">
                  {list.map((tool) => (
                    <Badge key={tool.name} bg="light" text="dark" className="border fw-normal" title={tool.needsUser ? "Works on your portfolio" : "No personal data"}>
                      {tool.name} <span className="text-secondary">v{tool.version}</span>
                    </Badge>
                  ))}
                </div>
              </Col>
            ))}
          </Row>
        </Card.Body>
      </Card>
    </div>
  );
}
