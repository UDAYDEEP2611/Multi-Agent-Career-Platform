const express = require("express");
const rateLimit = require("express-rate-limit");
const { StreamableHTTPServerTransport } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const { prepareUserDatabase, runAsUser } = require("../utils/userDatabase");
const { createPortfolioMcpServer } = require("./portfolioMcpServer");
const { policyFor, TOOLS } = require("./toolPolicy");
const { subscriptionOf } = require("../services/billing/accountPlan");
const { limitsFor } = require("../services/billing/plans");
const { usageOf } = require("../services/billing/storageUsage");

// A write tool adds data: refused once the plan's storage is full, as the
// app's own requests are (services/billing/storageGuard.js)
async function storageFullFor(userId, body) {
  const calls = (Array.isArray(body) ? body : [body]).filter((message) => message?.method === "tools/call");
  if (!calls.some((message) => TOOLS[message.params?.name]?.scope === "write")) return false;
  const [subscription, usage] = await Promise.all([subscriptionOf(userId), usageOf(userId)]);
  return usage.persistentBytes >= limitsFor(subscription).storageBytes;
}
const { verifyToken, noteUse, hashOf } = require("./tokens");
const { liveness, readiness } = require("./health");
const observability = require("./observability");
const monitor = require("./monitor");

// The portfolio MCP server over Streamable HTTP, for remote MCP clients
// (Claude Desktop, Claude Code, any agent framework):
//
//   POST /mcp          JSON-RPC, with Authorization: Bearer uuv_mcp_…
//   GET  /mcp/health   liveness, for container health checks
//   GET  /mcp/ready    readiness: database, and the tools list
//   GET  /mcp/metrics  Prometheus text, with Authorization: Bearer $MCP_METRICS_TOKEN
//
// Stateless: each POST gets its own server for the token's user, with the
// tools the token's scopes allow, so any replica can answer any request.
// Requests from a browser page must come from an allowed origin (against DNS
// rebinding); each token has its own rate limit.
//
// Settings: MCP_HTTP_ENABLED=false turns it off; MCP_ALLOWED_ORIGINS
// (comma-separated, plus CLIENT_URL); MCP_RATE_LIMIT calls a minute per
// token (default 120); MCP_METRICS_TOKEN enables /mcp/metrics.

const jsonRpcError = (res, status, code, message) => res.status(status).json({ jsonrpc: "2.0", error: { code, message }, id: null });

function allowedOrigin(origin) {
  if (!origin) return true; // not a browser page
  const allowed = [process.env.CLIENT_URL, ...String(process.env.MCP_ALLOWED_ORIGINS || "").split(",")].map((item) => String(item || "").trim().replace(/\/$/, "")).filter(Boolean);
  return allowed.includes(origin.replace(/\/$/, ""));
}

const bearer = (req) => /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || "")?.[1] || "";

async function authenticate(req, res, next) {
  if (!allowedOrigin(req.headers.origin)) return jsonRpcError(res, 403, -32000, "This origin can't use the MCP server");
  const token = bearer(req);
  if (!token) {
    res.set("WWW-Authenticate", 'Bearer realm="mcp"');
    return jsonRpcError(res, 401, -32001, "Send an MCP access token: Authorization: Bearer uuv_mcp_…");
  }
  try {
    const found = await verifyToken(token);
    if (found.error) {
      res.set("WWW-Authenticate", `Bearer realm="mcp", error="invalid_token"`);
      return jsonRpcError(res, 401, -32001, found.error === "expired" ? "This token has expired" : found.error === "revoked" ? "This token was revoked" : "Unknown token");
    }
    req.mcp = found;
    return next();
  } catch (error) {
    console.error("MCP auth error:", error);
    return jsonRpcError(res, 503, -32603, "The MCP server can't check tokens right now");
  }
}

const perToken = rateLimit({
  windowMs: 60 * 1000,
  limit: () => Number(process.env.MCP_RATE_LIMIT) || 120,
  keyGenerator: (req) => hashOf(bearer(req)),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (req, res) => jsonRpcError(res, 429, -32000, "Too many requests for this token; try again in a minute")
});

async function handle(req, res) {
  const { user, token } = req.mcp;
  const server = createPortfolioMcpServer({ user, run: (fn) => runAsUser(user.id, fn), policy: policyFor(token.scopes), transport: "http" });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });
  try {
    await prepareUserDatabase(user.id);
    if (await storageFullFor(user.id, req.body)) {
      return jsonRpcError(res, 413, -32000, "This account's storage is full. Delete something in UltraUnityVerse, or upgrade to Pro, before adding more.");
    }
    await server.connect(transport);
    noteUse(token._id);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error("MCP request error:", error);
    if (!res.headersSent) jsonRpcError(res, 500, -32603, "Internal error");
  }
}

// Mounts the endpoints on an Express app (the main app, or the standalone
// MCP container in mcp/httpServer.js)
function mountMcp(app, { path = "/mcp" } = {}) {
  if (process.env.MCP_HTTP_ENABLED === "false") return;
  const router = express.Router();

  router.get("/health", (req, res) => res.json(liveness()));
  router.get("/ready", async (req, res) => {
    const result = await readiness();
    monitor.check(result).catch(() => {});
    res.status(result.ready ? 200 : 503).json(result);
  });
  router.get("/metrics", (req, res) => {
    const expected = process.env.MCP_METRICS_TOKEN;
    if (!expected) return res.status(404).json({ success: false, message: "Metrics aren't enabled (set MCP_METRICS_TOKEN)" });
    if (bearer(req) !== expected) return res.status(401).json({ success: false, message: "Send the metrics token" });
    return res.type("text/plain; version=0.0.4").send(observability.prometheus());
  });

  router.post("/", express.json({ limit: "1mb" }), authenticate, perToken, handle);
  // Stateless: no server-sent event streams or sessions to end
  router.all("/", (req, res) => jsonRpcError(res.set("Allow", "POST"), 405, -32000, "Method not allowed: send JSON-RPC with POST"));

  app.use(path, router);
}

module.exports = { mountMcp, allowedOrigin };
