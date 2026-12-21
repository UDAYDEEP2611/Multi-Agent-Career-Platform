const McpToken = require("../models/McpToken");
const observability = require("../mcp/observability");
const monitor = require("../mcp/monitor");
const { updateIncident, STATUSES } = require("../mcp/incidents");
const { readiness, liveness } = require("../mcp/health");
const { MCP_SERVER_VERSION, CHANGELOG, toolCatalog } = require("../mcp/toolPolicy");
const { logAdminAction } = require("../utils/adminAudit");
const { runProbe } = require("../mcp/inProcess");

// Admin MCP Status page: health, metrics, configuration, tokens, and the
// incidents with their root cause analysis.

const config = () => ({
  httpEnabled: process.env.MCP_HTTP_ENABLED !== "false",
  path: "/mcp",
  rateLimitPerMinute: Number(process.env.MCP_RATE_LIMIT) || 120,
  allowedOrigins: [process.env.CLIENT_URL, ...String(process.env.MCP_ALLOWED_ORIGINS || "").split(",")].map((item) => String(item || "").trim()).filter(Boolean),
  metricsEndpoint: Boolean(process.env.MCP_METRICS_TOKEN),
  thresholds: observability.snapshot().thresholds,
  windowMinutes: observability.WINDOW_MS / 60000
});

// GET /api/admin/mcp
exports.getStatus = async (req, res) => {
  try {
    const ready = await readiness();
    await monitor.check(ready);
    const now = new Date();
    const [active, revoked, expired, incidents] = await Promise.all([
      McpToken.countDocuments({ revokedAt: null, expiresAt: { $gt: now } }),
      McpToken.countDocuments({ revokedAt: { $ne: null } }),
      McpToken.countDocuments({ revokedAt: null, expiresAt: { $lte: now } }),
      monitor.incidentStore.list(50)
    ]);
    res.json({
      success: true,
      server: { name: "ultraunityverse-portfolio", version: MCP_SERVER_VERSION, changelog: CHANGELOG, ...liveness() },
      health: ready,
      config: config(),
      metrics: observability.snapshot(),
      conditions: observability.conditions(Date.now(), { ready }),
      tools: toolCatalog(),
      tokens: { active, revoked, expired },
      incidents
    });
  } catch (error) {
    console.error("MCP status error:", error);
    res.status(500).json({ success: false, message: "Unable to load the MCP status" });
  }
};

// POST /api/admin/mcp/probe: a synthetic check that calls read tools
// in-process, recorded as transport "probe"
exports.runProbe = async (req, res) => {
  try {
    const results = await runProbe();
    await monitor.check();
    await logAdminAction(req, "mcp_probe", "", results.map((item) => `${item.tool}: ${item.ok ? "ok" : "failed"} ${item.ms} ms`).join("; "));
    res.json({ success: true, results });
  } catch (error) {
    console.error("MCP probe error:", error);
    res.status(500).json({ success: false, message: "The probe couldn't start an MCP server" });
  }
};

// PATCH /api/admin/mcp/incidents/:id { status?, rootCause?, resolution?, note? }
exports.updateIncident = async (req, res) => {
  const body = req.body || {};
  if (body.status !== undefined && !STATUSES.includes(body.status)) return res.status(400).json({ success: false, message: `Status is one of ${STATUSES.join(", ")}` });
  for (const field of ["rootCause", "resolution", "note"]) {
    if (body[field] !== undefined && typeof body[field] !== "string") return res.status(400).json({ success: false, message: `${field} must be text` });
  }
  try {
    const incident = await updateIncident(monitor.incidentStore, req.params.id, body, req.adminUser?.username || "admin");
    if (!incident) return res.status(404).json({ success: false, message: "Incident not found" });
    await logAdminAction(req, "mcp_incident", incident.key, [body.status && `status ${body.status}`, body.rootCause !== undefined && "root cause", body.resolution !== undefined && "resolution", body.note && "note"].filter(Boolean).join(", "));
    res.json({ success: true, incident });
  } catch (error) {
    console.error("MCP incident error:", error);
    res.status(500).json({ success: false, message: "Unable to update the incident" });
  }
};
