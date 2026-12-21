import { useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Col, Form, Row, Spinner, Table } from "react-bootstrap";

import AdminPage from "./AdminPage";
import StatCard from "./StatCard";
import { formatDuration } from "./adminFormat";
import { getAdminMcp, runAdminMcpProbe, updateAdminMcpIncident } from "../../api/adminApi";

const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const pct = (value) => `${Math.round((value || 0) * 1000) / 10}%`;
const ms = (value) => (value === null || value === undefined ? "–" : `${value} ms`);
const STATUS_COLORS = { open: "danger", acknowledged: "warning", resolved: "success" };
const SEVERITY_COLORS = { critical: "danger", warning: "warning" };

// One incident, with its root cause analysis
function Incident({ incident, onSaved }) {
  const [open, setOpen] = useState(incident.status !== "resolved");
  const [draft, setDraft] = useState({ rootCause: incident.rootCause || "", resolution: incident.resolution || "", note: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async (changes) => {
    setSaving(true);
    setError("");
    try {
      await updateAdminMcpIncident(incident.id, changes);
      setDraft((previous) => ({ ...previous, note: "" }));
      await onSaved();
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border mb-2">
      <Card.Body className="py-2">
        <div className="d-flex align-items-start gap-2 flex-wrap">
          <Badge bg={SEVERITY_COLORS[incident.severity]}>{incident.severity}</Badge>
          <Badge bg={STATUS_COLORS[incident.status]}>{incident.status}</Badge>
          <div className="flex-grow-1 small">
            <div className="fw-semibold">{incident.title}</div>
            <div className="text-secondary">
              Opened {when(incident.openedAt)} · last seen {when(incident.lastSeenAt)}
              {incident.resolvedAt && ` · resolved ${when(incident.resolvedAt)} by ${incident.resolvedBy}`}
            </div>
          </div>
          <Button size="sm" variant="link" onClick={() => setOpen(!open)}>{open ? "Hide" : "Details"}</Button>
        </div>
        {open && (
          <div className="mt-2 small">
            {error && <Alert variant="danger" className="py-1">{error}</Alert>}
            <Row className="g-2">
              <Col md={6}>
                <Form.Label className="small mb-1">Root cause</Form.Label>
                <Form.Control as="textarea" rows={3} size="sm" value={draft.rootCause} maxLength={2000} onChange={(event) => setDraft({ ...draft, rootCause: event.target.value })} placeholder="What failed, and why" />
              </Col>
              <Col md={6}>
                <Form.Label className="small mb-1">Resolution and follow-ups</Form.Label>
                <Form.Control as="textarea" rows={3} size="sm" value={draft.resolution} maxLength={2000} onChange={(event) => setDraft({ ...draft, resolution: event.target.value })} placeholder="What fixed it; what stops it happening again" />
              </Col>
              <Col xs={12}>
                <Form.Control size="sm" value={draft.note} maxLength={1000} onChange={(event) => setDraft({ ...draft, note: event.target.value })} placeholder="Add a timeline note (optional)" />
              </Col>
            </Row>
            <div className="d-flex flex-wrap gap-2 mt-2">
              <Button size="sm" disabled={saving} onClick={() => save({ rootCause: draft.rootCause, resolution: draft.resolution, note: draft.note })}>Save analysis</Button>
              {incident.status === "open" && <Button size="sm" variant="outline-warning" disabled={saving} onClick={() => save({ status: "acknowledged" })}>Acknowledge</Button>}
              {incident.status !== "resolved" && <Button size="sm" variant="outline-success" disabled={saving} onClick={() => save({ status: "resolved", rootCause: draft.rootCause, resolution: draft.resolution })}>Resolve</Button>}
              {incident.status === "resolved" && <Button size="sm" variant="outline-secondary" disabled={saving} onClick={() => save({ status: "open" })}>Reopen</Button>}
            </div>
            <div className="fw-semibold mt-3 mb-1">Timeline</div>
            <ul className="list-unstyled mb-0">
              {[...incident.timeline].reverse().map((entry, index) => (
                <li key={`${entry.at}-${index}`} className="border-start ps-2 mb-1">
                  <span className="text-secondary">{when(entry.at)} · {entry.by}</span> <Badge bg="light" text="dark" className="border">{entry.type}</Badge> {entry.text}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card.Body>
    </Card>
  );
}

// The MCP server's operations page: health and readiness, metrics per tool
// and transport, incidents with their root cause analysis, configuration,
// tokens and versions
export default function AdminMcp() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [probe, setProbe] = useState(null);
  const [probing, setProbing] = useState(false);

  const load = () =>
    getAdminMcp()
      .then(({ data: body }) => setData(body))
      .catch((err) => setError(err.response?.data?.message || "Unable to load the MCP status"));

  useEffect(() => {
    load();
  }, []);

  const runProbe = async () => {
    setProbing(true);
    try {
      const { data: body } = await runAdminMcpProbe();
      setProbe(body.results);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || "The probe failed");
    } finally {
      setProbing(false);
    }
  };

  const versions = Object.fromEntries((data?.tools || []).map((tool) => [tool.name, tool]));
  const openIncidents = data?.incidents.filter((incident) => incident.status !== "resolved") || [];

  return (
    <AdminPage
      title="MCP Status"
      description="The portfolio MCP server: health, tool metrics, incidents and access."
      actions={
        <div className="d-flex gap-2">
          <Button variant="outline-primary" onClick={runProbe} disabled={probing}>
            {probing ? <Spinner size="sm" animation="border" /> : <><i className="bi bi-activity me-1" />Run probe</>}
          </Button>
          <Button variant="outline-secondary" onClick={load}><i className="bi bi-arrow-clockwise me-1" />Refresh</Button>
        </div>
      }
    >
      {error && <Alert variant="danger" dismissible onClose={() => setError("")}>{error}</Alert>}
      {probe && (
        <Alert variant={probe.every((item) => item.ok) ? "success" : "danger"} dismissible onClose={() => setProbe(null)}>
          Probe: {probe.map((item) => `${item.tool} ${item.ok ? "ok" : "failed"} (${item.ms} ms)`).join(" · ")}
        </Alert>
      )}

      {!data ? (
        <div className="text-center py-5"><Spinner animation="border" /></div>
      ) : (
        <>
          <Row className="g-3 mb-4">
            <Col sm={6} xl={3}><StatCard icon="bi-heart-pulse" label="Readiness" value={data.health.ready ? "Ready" : "Not ready"} hint={data.health.checks.map((check) => `${check.name} ${check.ms} ms`).join(" · ")} color={data.health.ready ? "success" : "danger"} /></Col>
            <Col sm={6} xl={3}><StatCard icon="bi-exclamation-octagon" label="Open incidents" value={openIncidents.length} hint={`${data.conditions.length} active condition${data.conditions.length === 1 ? "" : "s"}`} color={openIncidents.length ? "danger" : "success"} /></Col>
            <Col sm={6} xl={3}><StatCard icon="bi-lightning-charge" label={`Calls, last ${data.metrics.windowMinutes} min`} value={data.metrics.window.calls} hint={`${pct(data.metrics.window.errorRate)} errors · p95 ${ms(data.metrics.window.p95)}`} /></Col>
            <Col sm={6} xl={3}><StatCard icon="bi-box-seam" label="Server version" value={data.server.version} hint={`Up ${formatDuration(data.server.uptimeSeconds)} · ${data.tools.length} tools`} color="secondary" /></Col>
          </Row>

          <Row className="g-4 mb-4">
            <Col lg={7}>
              <Card className="border-0 shadow-sm h-100">
                <Card.Header className="bg-transparent fw-semibold">Incidents</Card.Header>
                <Card.Body>
                  {data.conditions.length > 0 && (
                    <Alert variant="warning" className="small py-2">
                      {data.conditions.map((condition) => <div key={condition.key}><i className="bi bi-exclamation-triangle me-1" />{condition.message}</div>)}
                    </Alert>
                  )}
                  {data.incidents.length === 0 ? (
                    <p className="small text-secondary mb-0">
                      No incidents. One opens when a tool's error rate reaches {pct(data.config.thresholds.errorRate)} or its p95 latency {data.config.thresholds.p95Ms} ms
                      (over {data.config.windowMinutes} minutes, at least {data.config.thresholds.minCalls} calls), or the readiness check fails.
                    </p>
                  ) : data.incidents.map((incident) => <Incident key={incident.id} incident={incident} onSaved={load} />)}
                </Card.Body>
              </Card>
            </Col>
            <Col lg={5}>
              <Card className="border-0 shadow-sm mb-4">
                <Card.Header className="bg-transparent fw-semibold">Health checks</Card.Header>
                <Card.Body className="small">
                  {data.health.checks.map((check) => (
                    <div key={check.name} className="d-flex justify-content-between border-bottom py-1">
                      <span><i className={`bi ${check.ok ? "bi-check-circle text-success" : "bi-x-circle text-danger"} me-1`} />{check.name}</span>
                      <span className="text-secondary">{check.detail} · {check.ms} ms</span>
                    </div>
                  ))}
                  <div className="text-secondary mt-2">Containers check <code>/mcp/health</code> (alive) and <code>/mcp/ready</code> (ready).</div>
                </Card.Body>
              </Card>
              <Card className="border-0 shadow-sm">
                <Card.Header className="bg-transparent fw-semibold">Configuration and access</Card.Header>
                <Card.Body className="small">
                  {[
                    ["HTTP endpoint", data.config.httpEnabled ? data.config.path : "off"],
                    ["Rate limit", `${data.config.rateLimitPerMinute} calls a minute per token`],
                    ["Allowed origins", data.config.allowedOrigins.join(", ") || "none (non-browser clients only)"],
                    ["Prometheus metrics", data.config.metricsEndpoint ? "/mcp/metrics" : "off (set MCP_METRICS_TOKEN)"],
                    ["Tokens", `${data.tokens.active} active · ${data.tokens.expired} expired · ${data.tokens.revoked} revoked`],
                    ["Transports seen", Object.entries(data.metrics.transports).map(([name, count]) => `${name} ${count}`).join(" · ") || "no calls yet"]
                  ].map(([label, value]) => (
                    <div key={label} className="d-flex justify-content-between gap-3 border-bottom py-1">
                      <span className="text-secondary">{label}</span><span className="text-end text-break">{value}</span>
                    </div>
                  ))}
                </Card.Body>
              </Card>
            </Col>
          </Row>

          <Card className="border-0 shadow-sm mb-4">
            <Card.Header className="bg-transparent fw-semibold">Tools since {when(data.metrics.since)}</Card.Header>
            <Card.Body className="p-0">
              <Table responsive hover className="mb-0 small align-middle">
                <thead>
                  <tr><th>Tool</th><th>Version</th><th>Scope</th><th className="text-end">Calls</th><th className="text-end">Errors</th><th className="text-end">p50</th><th className="text-end">p95</th><th>Last {data.metrics.windowMinutes} min</th><th>Last call</th></tr>
                </thead>
                <tbody>
                  {data.tools.map((tool) => {
                    const metrics = data.metrics.tools.find((item) => item.tool === tool.name);
                    return (
                      <tr key={tool.name} className={metrics ? "" : "text-secondary"}>
                        <td className="fw-medium">{tool.name}</td>
                        <td>{versions[tool.name]?.version}</td>
                        <td><Badge bg={tool.scope === "write" ? "warning" : "light"} text="dark" className="border">{tool.scope}</Badge></td>
                        <td className="text-end">{metrics?.calls || 0}</td>
                        <td className="text-end">{metrics ? `${metrics.errors} (${pct(metrics.errorRate)})` : "–"}</td>
                        <td className="text-end">{ms(metrics?.p50)}</td>
                        <td className="text-end">{ms(metrics?.p95)}</td>
                        <td>{metrics?.window.calls ? `${metrics.window.calls} calls · ${pct(metrics.window.errorRate)}` : "–"}</td>
                        <td>{when(metrics?.lastCalledAt) || "–"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </Card.Body>
          </Card>

          <Row className="g-4">
            <Col lg={7}>
              <Card className="border-0 shadow-sm h-100">
                <Card.Header className="bg-transparent fw-semibold">Recent errors</Card.Header>
                <Card.Body className="small">
                  {data.metrics.recentErrors.length === 0 ? <span className="text-secondary">None.</span> : (
                    <ul className="list-unstyled mb-0">
                      {data.metrics.recentErrors.map((item, index) => (
                        <li key={`${item.at}-${index}`} className="border-bottom py-1">
                          <span className="text-secondary">{when(item.at)}</span> <code>{item.tool}</code> <Badge bg="light" text="dark" className="border">{item.transport}</Badge> {item.error}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card.Body>
              </Card>
            </Col>
            <Col lg={5}>
              <Card className="border-0 shadow-sm h-100">
                <Card.Header className="bg-transparent fw-semibold">Versions</Card.Header>
                <Card.Body className="small">
                  {data.server.changelog.map((entry) => (
                    <div key={entry.version} className="mb-2"><Badge bg={entry.version === data.server.version ? "primary" : "secondary"} className="me-1">{entry.version}</Badge>{entry.notes}</div>
                  ))}
                </Card.Body>
              </Card>
            </Col>
          </Row>
        </>
      )}
    </AdminPage>
  );
}
