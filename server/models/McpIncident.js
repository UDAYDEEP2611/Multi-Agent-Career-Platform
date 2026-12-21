const mongoose = require("mongoose");

// An incident on the MCP server (mcp/incidents.js): opened by the monitor
// when a tool's error rate or latency crosses its threshold or the
// readiness check fails, closed when it clears or by an admin, with the
// root cause analysis kept here. In the main database: incidents are about
// the platform, not one user.
const timelineSchema = new mongoose.Schema(
  {
    at: { type: String, maxlength: 40 },
    type: { type: String, maxlength: 20 },
    by: { type: String, maxlength: 80 },
    text: { type: String, maxlength: 1000 }
  },
  { _id: false }
);

const mcpIncidentSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, maxlength: 120, index: true },
    kind: { type: String, maxlength: 20 },
    tool: { type: String, maxlength: 60, default: "" },
    severity: { type: String, enum: ["warning", "critical"], default: "warning" },
    title: { type: String, maxlength: 300 },
    status: { type: String, enum: ["open", "acknowledged", "resolved"], default: "open", index: true },
    openedAt: { type: String, maxlength: 40 },
    lastSeenAt: { type: String, maxlength: 40 },
    resolvedAt: { type: String, maxlength: 40, default: null },
    resolvedBy: { type: String, maxlength: 80, default: "" },
    rootCause: { type: String, maxlength: 2000, default: "" },
    resolution: { type: String, maxlength: 2000, default: "" },
    timeline: { type: [timelineSchema], default: [] }
  },
  { timestamps: true, collection: "mcp_incidents" }
);

module.exports = mongoose.model("McpIncident", mcpIncidentSchema);
