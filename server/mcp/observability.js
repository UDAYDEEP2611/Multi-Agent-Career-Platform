// The MCP server's metrics: every tool call, from every transport (the
// app's own agents in-process, HTTP clients, stdio, the synthetic probe),
// with its outcome and latency. Kept in memory per process, and plain
// JavaScript so the demo records the calls its in-browser MCP server makes.
//
// Conditions are checked over a sliding window; incidents.js turns them
// into incidents.

const WINDOW_MS = 5 * 60 * 1000;
const MAX_SAMPLES = 2000; // calls kept for the window and percentiles
const MAX_ERRORS = 50;

const DEFAULT_THRESHOLDS = {
  errorRate: 0.2, // share of failed calls in the window, for one tool
  minCalls: 5, // calls needed before the error rate counts
  p95Ms: 5000 // 95th percentile latency in the window, for one tool
};

let state = fresh();
let thresholds = { ...DEFAULT_THRESHOLDS };

function fresh() {
  return { startedAt: new Date().toISOString(), samples: [], totals: {}, errors: [] };
}

function configure(options = {}) {
  thresholds = { ...DEFAULT_THRESHOLDS, ...Object.fromEntries(Object.entries(options).filter(([, value]) => Number.isFinite(value))) };
}

// { tool, transport, ok, ms, error?, at? }
function recordCall({ tool, transport = "in-process", ok, ms, error = "", at = Date.now() }) {
  const total = (state.totals[tool] ||= { calls: 0, errors: 0, totalMs: 0, maxMs: 0, lastAt: 0, byTransport: {} });
  total.calls += 1;
  total.errors += ok ? 0 : 1;
  total.totalMs += ms;
  total.maxMs = Math.max(total.maxMs, ms);
  total.lastAt = at;
  total.byTransport[transport] = (total.byTransport[transport] || 0) + 1;
  state.samples.push({ tool, transport, ok, ms, at });
  state.samples.splice(0, Math.max(0, state.samples.length - MAX_SAMPLES));
  if (!ok) {
    state.errors.push({ tool, transport, error: String(error).slice(0, 300), at });
    state.errors.splice(0, Math.max(0, state.errors.length - MAX_ERRORS));
  }
}

const percentile = (values, p) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]);
};

const inWindow = (now) => state.samples.filter((sample) => now - sample.at <= WINDOW_MS);

function windowStats(samples) {
  const ms = samples.map((sample) => sample.ms);
  const errors = samples.filter((sample) => !sample.ok).length;
  return { calls: samples.length, errors, errorRate: samples.length ? Number((errors / samples.length).toFixed(3)) : 0, p50: percentile(ms, 50), p95: percentile(ms, 95), p99: percentile(ms, 99) };
}

function snapshot(now = Date.now()) {
  const recent = inWindow(now);
  const tools = Object.entries(state.totals).map(([tool, total]) => {
    const toolSamples = state.samples.filter((sample) => sample.tool === tool);
    return {
      tool,
      calls: total.calls,
      errors: total.errors,
      errorRate: Number((total.errors / total.calls).toFixed(3)),
      avgMs: Math.round(total.totalMs / total.calls),
      maxMs: total.maxMs,
      p50: percentile(toolSamples.map((sample) => sample.ms), 50),
      p95: percentile(toolSamples.map((sample) => sample.ms), 95),
      lastCalledAt: new Date(total.lastAt).toISOString(),
      byTransport: total.byTransport,
      window: windowStats(recent.filter((sample) => sample.tool === tool))
    };
  }).sort((a, b) => b.calls - a.calls);
  const transports = {};
  for (const total of Object.values(state.totals)) for (const [name, count] of Object.entries(total.byTransport)) transports[name] = (transports[name] || 0) + count;
  const calls = tools.reduce((sum, tool) => sum + tool.calls, 0);
  const errors = tools.reduce((sum, tool) => sum + tool.errors, 0);
  return {
    since: state.startedAt,
    windowMinutes: WINDOW_MS / 60000,
    thresholds,
    totals: { calls, errors, errorRate: calls ? Number((errors / calls).toFixed(3)) : 0 },
    window: windowStats(recent),
    transports,
    tools,
    recentErrors: [...state.errors].reverse().slice(0, 20).map((item) => ({ ...item, at: new Date(item.at).toISOString() }))
  };
}

// What's wrong right now: [{ key, kind, tool, severity, message, value, threshold }]
function conditions(now = Date.now(), { ready = null } = {}) {
  const found = [];
  const recent = inWindow(now);
  for (const tool of new Set(recent.map((sample) => sample.tool))) {
    const stats = windowStats(recent.filter((sample) => sample.tool === tool));
    if (stats.calls >= thresholds.minCalls && stats.errorRate >= thresholds.errorRate) {
      found.push({ key: `error-rate:${tool}`, kind: "error-rate", tool, severity: stats.errorRate >= 0.5 ? "critical" : "warning", message: `${tool}: ${Math.round(stats.errorRate * 100)}% of ${stats.calls} calls failed in the last ${WINDOW_MS / 60000} minutes`, value: stats.errorRate, threshold: thresholds.errorRate });
    }
    if (stats.calls >= thresholds.minCalls && stats.p95 >= thresholds.p95Ms) {
      found.push({ key: `latency:${tool}`, kind: "latency", tool, severity: "warning", message: `${tool}: p95 latency ${stats.p95} ms over the last ${WINDOW_MS / 60000} minutes`, value: stats.p95, threshold: thresholds.p95Ms });
    }
  }
  if (ready && !ready.ready) {
    found.push({ key: "readiness", kind: "readiness", tool: "", severity: "critical", message: `Readiness check failing: ${ready.checks.filter((check) => !check.ok).map((check) => `${check.name} (${check.detail})`).join(", ")}`, value: 0, threshold: 1 });
  }
  return found;
}

// Prometheus text format, for scraping
function prometheus(now = Date.now()) {
  const snap = snapshot(now);
  const lines = [
    "# HELP mcp_tool_calls_total MCP tool calls since the process started",
    "# TYPE mcp_tool_calls_total counter",
    ...snap.tools.flatMap((tool) => Object.entries(tool.byTransport).map(([transport, count]) => `mcp_tool_calls_total{tool="${tool.tool}",transport="${transport}"} ${count}`)),
    "# HELP mcp_tool_errors_total Failed MCP tool calls since the process started",
    "# TYPE mcp_tool_errors_total counter",
    ...snap.tools.map((tool) => `mcp_tool_errors_total{tool="${tool.tool}"} ${tool.errors}`),
    "# HELP mcp_tool_latency_p95_ms 95th percentile tool latency over recent calls",
    "# TYPE mcp_tool_latency_p95_ms gauge",
    ...snap.tools.filter((tool) => tool.p95 !== null).map((tool) => `mcp_tool_latency_p95_ms{tool="${tool.tool}"} ${tool.p95}`)
  ];
  return `${lines.join("\n")}\n`;
}

// The demo keeps the metrics across page loads
const exportState = () => JSON.parse(JSON.stringify(state));
function importState(saved) {
  if (saved && Array.isArray(saved.samples) && saved.totals && typeof saved.totals === "object") state = { ...fresh(), ...saved };
}
const reset = () => {
  state = fresh();
};

module.exports = { recordCall, snapshot, conditions, prometheus, configure, exportState, importState, reset, WINDOW_MS };
