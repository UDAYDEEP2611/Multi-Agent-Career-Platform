const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";
process.env.OLLAMA_BASE_URL = "http://127.0.0.1:9";
process.env.OLLAMA_EMBED_MODEL = "off";
process.env.A2A_DESIGNER_URL = "off";
process.env.A2A_REVIEWER_URL = "off";
process.env.CLIENT_URL = "http://localhost:5173";

const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = require("@modelcontextprotocol/sdk/client/streamableHttp.js");
const observability = require("../mcp/observability");
const { syncIncidents, updateIncident } = require("../mcp/incidents");
const { TOOLS } = require("../mcp/toolPolicy");

// ---- Incidents, on a store in memory ---------------------------------------

function memoryStore() {
  const items = [];
  let next = 1;
  return {
    items,
    listOpen: async () => items.filter((item) => item.status !== "resolved").map((item) => structuredClone(item)),
    list: async () => structuredClone(items),
    get: async (id) => structuredClone(items.find((item) => item.id === id) || null),
    create: async (doc) => {
      const item = { ...doc, id: String(next++) };
      items.push(item);
      return item;
    },
    update: async (id, set, entry) => {
      const item = items.find((candidate) => candidate.id === id);
      Object.assign(item, set);
      if (entry) item.timeline.push(entry);
    }
  };
}

test("a tool failing too often opens an incident, which resolves itself once quiet, and keeps the root cause analysis", async () => {
  observability.reset();
  const store = memoryStore();
  const start = Date.parse("2026-12-01T12:00:00Z");
  for (let index = 0; index < 6; index += 1) observability.recordCall({ tool: "search_portfolio", transport: "http", ok: index < 2, ms: 40, error: "database timeout", at: start + index * 1000 });

  const active = observability.conditions(start + 6000);
  assert.deepEqual(active.map((item) => item.key), ["error-rate:search_portfolio"]);
  assert.equal(active[0].severity, "critical");
  await syncIncidents(store, active, { now: start + 6000, force: true });
  assert.equal(store.items.length, 1);
  assert.equal(store.items[0].status, "open");
  assert.match(store.items[0].title, /67% of 6 calls failed/);

  // Still failing: the same incident, not a new one
  await syncIncidents(store, active, { now: start + 60000, force: true });
  assert.equal(store.items.length, 1);

  // An admin writes the analysis
  const updated = await updateIncident(store, "1", { status: "acknowledged", rootCause: "Mongo primary failover", note: "Watching" }, "ops_admin");
  assert.equal(updated.status, "acknowledged");
  assert.deepEqual(updated.timeline.map((entry) => entry.type), ["opened", "acknowledged", "rca", "note"]);

  // The window moves past the failures: quiet for 5 minutes resolves it
  const later = start + 6 * 60000;
  assert.deepEqual(observability.conditions(later), []);
  await syncIncidents(store, [], { now: start + 3 * 60000, force: true });
  assert.equal(store.items[0].status, "acknowledged", "not yet: only 2 quiet minutes");
  await syncIncidents(store, [], { now: later, force: true });
  assert.equal(store.items[0].status, "resolved");
  assert.equal(store.items[0].resolvedBy, "monitor");
  assert.equal(store.items[0].rootCause, "Mongo primary failover");

  // Slow, not failing: a latency incident
  for (let index = 0; index < 5; index += 1) observability.recordCall({ tool: "build_resume", ok: true, ms: 9000, at: later + index });
  assert.deepEqual(observability.conditions(later + 10).map((item) => item.kind), ["latency"]);
  observability.reset();
});

// ---- Over HTTP --------------------------------------------------------------

const password = "a-long-test-password";
let mongoServer;
let app;
let listener;
let base;
let owner;
let adminAgent;

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  app = require("../app")({ sessionStore: new session.MemoryStore() });
  listener = app.listen(0);
  base = `http://127.0.0.1:${listener.address().port}`;

  for (const username of ["mcp_owner", "mcp_admin"]) {
    await request(app).post("/api/auth/register").send({ username, email: `${username}@example.com`, password, confirmPassword: password }).expect(201);
  }
  await require("../scripts/makeAdmin").setAdmin("mcp_admin");
  owner = request.agent(app);
  await owner.post("/api/auth/login").send({ identifier: "mcp_owner", password }).expect(200);
  // MCP Access is a locked page: the password and a new PIN open it
  await owner.post("/api/account/unlock").send({ password, newPin: "4826" }).expect(200);
  adminAgent = request.agent(app);
  await adminAgent.post("/api/auth/login").send({ identifier: "mcp_admin", password }).expect(200);
  // Something to search for
  await owner.post("/api/projects").send({ title: "Falcon Search", description: "Semantic search over support tickets with LangGraph", startYear: 2024 });
});

after(async () => {
  listener.close();
  await mongoose.disconnect();
  await mongoServer.stop();
});

async function connect(token) {
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  return client;
}

const rpc = (body, headers = {}) => fetch(`${base}/mcp`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
  body: JSON.stringify(body)
});

test("health and readiness answer for container checks", async () => {
  const health = await request(app).get("/mcp/health").expect(200);
  assert.equal(health.body.status, "ok");
  assert.equal(health.body.version, "2.1.0");
  const ready = await request(app).get("/mcp/ready").expect(200);
  assert.equal(ready.body.ready, true);
  assert.deepEqual(ready.body.checks.map((check) => [check.name, check.ok]), [["database", true], ["tools", true]]);
});

test("tokens: made once, scoped, listed without the secret, and revoked", async () => {
  await owner.post("/api/mcp/tokens").send({ name: "", scopes: ["read"], days: 30 }).expect(400);
  await owner.post("/api/mcp/tokens").send({ name: "x", scopes: ["write"], days: 30 }).expect(400);
  await owner.post("/api/mcp/tokens").send({ name: "x", scopes: ["read"], days: 12 }).expect(400);

  const made = (await owner.post("/api/mcp/tokens").send({ name: "Claude Desktop", scopes: ["read"], days: 30 }).expect(201)).body;
  assert.match(made.token, /^uuv_mcp_[A-Za-z0-9_-]{43}$/);
  assert.equal(made.tokenInfo.status, "active");
  const access = (await owner.get("/api/mcp").expect(200)).body;
  assert.equal(access.tokens.length, 1);
  assert.ok(!JSON.stringify(access.tokens).includes(made.token.slice(12)), "the secret isn't listed");
  assert.equal(access.tools.length, Object.keys(TOOLS).length);

  // Testing connects as a client would: a read token gets the read tools
  const tested = (await owner.post("/api/mcp/tokens/test").send({ token: made.token }).expect(200)).body;
  assert.ok(tested.tools.includes("search_portfolio"));
  assert.ok(!tested.tools.includes("add_to_buffer"));
  assert.equal(tested.token.name, "Claude Desktop");
  await owner.post("/api/mcp/tokens/test").send({ token: "uuv_mcp_not-a-real-token" }).expect(400);

  await owner.delete(`/api/mcp/tokens/${made.tokenInfo.id}`).expect(200);
  await owner.delete(`/api/mcp/tokens/${made.tokenInfo.id}`).expect(404);
  assert.match((await owner.post("/api/mcp/tokens/test").send({ token: made.token }).expect(400)).body.message, /revoked/);
  const refused = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { Authorization: `Bearer ${made.token}` });
  assert.equal(refused.status, 401);
  assert.match((await refused.json()).error.message, /revoked/);
});

test("over HTTP a read token lists and calls only read tools; a write token gets the rest", async () => {
  const read = (await owner.post("/api/mcp/tokens").send({ name: "reader", scopes: ["read"], days: 7 }).expect(201)).body.token;
  const write = (await owner.post("/api/mcp/tokens").send({ name: "writer", scopes: ["read", "write"], days: 7 }).expect(201)).body.token;

  let client = await connect(read);
  assert.equal(client.getServerVersion().version, "2.1.0");
  let names = (await client.listTools()).tools.map((tool) => tool.name);
  assert.ok(names.includes("search_portfolio"));
  assert.ok(!names.includes("add_to_buffer"));
  const searched = await client.callTool({ name: "search_portfolio", arguments: { query: "LangGraph semantic search" } });
  assert.equal(searched.structuredContent.results[0].title, "Falcon Search");
  const blocked = await client.callTool({ name: "add_to_buffer", arguments: { section: "skills", data: { name: "Go" } } });
  assert.equal(blocked.isError, true);
  await client.close();

  client = await connect(write);
  names = (await client.listTools()).tools.map((tool) => tool.name);
  assert.ok(names.includes("add_to_buffer") && names.includes("undo_last_change"));
  const tool = (await client.listTools()).tools.find((item) => item.name === "add_to_buffer");
  assert.deepEqual(tool._meta, { version: "1.0.0", scope: "write" });
  assert.equal(tool.annotations.readOnlyHint, false);
  await client.close();

  // Calls are recorded by transport
  const searchMetrics = observability.snapshot().tools.find((item) => item.tool === "search_portfolio");
  assert.ok(searchMetrics.byTransport.http >= 1);
});

test("requests need a token, an allowed origin and POST", async () => {
  let response = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(response.status, 401);
  assert.match(response.headers.get("www-authenticate"), /Bearer/);
  response = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { Authorization: "Bearer uuv_mcp_not-a-real-token" });
  assert.equal(response.status, 401);
  response = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { Authorization: "Bearer x", Origin: "https://evil.example" });
  assert.equal(response.status, 403);
  assert.equal((await fetch(`${base}/mcp`)).status, 405);
  // Metrics stay off without their token
  await request(app).get("/mcp/metrics").expect(404);
  process.env.MCP_METRICS_TOKEN = "metrics-secret";
  await request(app).get("/mcp/metrics").expect(401);
  const metrics = await request(app).get("/mcp/metrics").set("Authorization", "Bearer metrics-secret").expect(200);
  assert.match(metrics.text, /mcp_tool_calls_total\{tool="search_portfolio",transport="http"\} \d+/);
  delete process.env.MCP_METRICS_TOKEN;
});

test("the admin MCP status shows health, metrics, tools, tokens and incidents, runs a probe, and records the analysis", async () => {
  await owner.get("/api/admin/mcp").expect(403);
  const probe = (await adminAgent.post("/api/admin/mcp/probe").expect(200)).body;
  assert.deepEqual(probe.results.map((item) => [item.tool, item.ok]), [["list_section_schemas", true], ["search_skill_catalog", true], ["find_job_keywords", true]]);

  const status = (await adminAgent.get("/api/admin/mcp").expect(200)).body;
  assert.equal(status.server.version, "2.1.0");
  assert.equal(status.health.ready, true);
  assert.ok(status.metrics.transports.probe >= 3);
  assert.equal(status.tokens.active, 2);
  assert.equal(status.tokens.revoked, 1);
  assert.equal(status.config.rateLimitPerMinute, 120);

  // An incident, as the monitor would open it, gets its root cause
  const McpIncident = require("../models/McpIncident");
  const incident = await McpIncident.create({ key: "error-rate:check_ats", kind: "error-rate", tool: "check_ats", severity: "warning", title: "check_ats: 40% failed", status: "open", openedAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(), timeline: [{ at: new Date().toISOString(), type: "opened", by: "monitor", text: "check_ats: 40% failed" }] });
  await adminAgent.patch(`/api/admin/mcp/incidents/${incident._id}`).send({ status: "nope" }).expect(400);
  const { incident: updated } = (await adminAgent.patch(`/api/admin/mcp/incidents/${incident._id}`).send({ status: "resolved", rootCause: "A2A reviewer down after deploy", resolution: "Restarted it; added a readiness probe" }).expect(200)).body;
  assert.equal(updated.status, "resolved");
  assert.equal(updated.resolvedBy, "mcp_admin");
  assert.equal(updated.rootCause, "A2A reviewer down after deploy");
  await adminAgent.patch(`/api/admin/mcp/incidents/${new mongoose.Types.ObjectId()}`).send({ note: "x" }).expect(404);
  const audit = (await adminAgent.get("/api/admin/audit").expect(200)).body;
  assert.ok(JSON.stringify(audit).includes("mcp_incident"));
});
