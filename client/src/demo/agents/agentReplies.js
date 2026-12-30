import { connectForUser } from "../../../../server/mcp/userToolClient";
import { sanitizePlan } from "../../../../server/services/agents/designPlanner";
import { base, modelFor } from "../../../../server/services/agents/ml/intentEnsemble";
import { runResumeCustomizer } from "../../../../server/services/agents/resumeCustomizer";
import { specOf } from "../../../../server/services/agents/sectionSpecs";
import { runSupervisor } from "../../../../server/services/agents/supervisor";
import * as memoryRules from "../../../../server/services/agents/memory";
import { userKnowledgeIndex } from "../../../../server/services/agents/userKnowledge";
import { documentView, ingestText, LIMITS } from "../../../../server/services/knowledge/ingest";
import { readResume } from "../../../../server/services/resume/resumeParser";
import { textDocumentType } from "../../../../server/utils/fileType";
import { knowledgeDocs } from "./shims/knowledgeStore";
import { checkToolsListed, runProbe } from "../../../../server/mcp/inProcess";
import * as observability from "../../../../server/mcp/observability";
import * as monitor from "../../../../server/mcp/monitor";
import { updateIncident, STATUSES } from "../../../../server/mcp/incidents";
import { CHANGELOG, MCP_SERVER_VERSION, SCOPES, policyFor, toolCatalog } from "../../../../server/mcp/toolPolicy";
import { DAYS, MAX_ACTIVE, MESSAGES as TOKEN_MESSAGES, hashOf, looksLikeToken, newTokenValue, statusOf, tokenRequest, tokenView } from "../../../../server/mcp/tokenRules";
import accounts from "../demoAccounts.json";
import { modelCard } from "../../../../server/services/nlp/trainedModels";
import { createOllamaLlm, ollamaStatus } from "./shims/ollama";
import { newId, storeFor } from "../demoStore";
import { adminDataReply, clearCacheReply, liveOverview } from "../demoAdminData";
import { openAccount } from "./current";
import * as workspace from "./workspace";

export { cvMakerReply, cvMakerStream } from "./cvMakerReplies";
export { careerPrepReply } from "./careerPrepReplies";

// The server's agent endpoints, in the browser: the same LangGraph agents
// and MCP tools, on the demo data. The language model is the AI proxy when
// the build has one (see shims/ollama.js); otherwise the agents use their
// rules and trained models, as the full app does when Ollama isn't running.

const AGENTS = ["entry", "design", "qa"];
const MAX_MESSAGES = 120;
const MAX_TEXT = 2000;

const ok = (body, status = 200) => ({ status, body: { success: true, ...body } });
const fail = (status, message) => ({ status, body: { success: false, message } });

// The user's intent model: the base model, retrained with their corrections
const events = (store) => (store.intentEvents ||= []);
const intentModelFor = (store, account) => modelFor(account, events(store).filter((item) => item.correctedTo).slice(-300).map((item) => ({ text: item.text, label: item.correctedTo })));
const modelSummary = (model) => ({
  version: model.version,
  examples: model.examples,
  corrections: model.feedback,
  accuracy: model.metrics?.ensembleAccuracy ?? base.metrics.ensembleAccuracy
});

const thread = (store) => (store.chatThread ||= { messages: [], pending: null });
const pendingView = (pending) => (pending ? { section: pending.section, asked: pending.asked } : null);
const messageView = (message) => ({ choices: [], links: [], sources: [], steps: [], changeId: "", undone: false, ...message });

// The agents' memory (server/services/agents/memory.js), kept in the demo data
const memoryOf = (store) => (store.agentMemory = memoryRules.normalizeMemory(store.agentMemory));

const toolsFor = (account, store, options) => connectForUser({ id: account, username: store["/api/auth/me"]?.user?.username || account, email: store["/api/auth/me"]?.user?.email || "" }, options);

async function chatMessage(store, account, body) {
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  const mode = ["auto", "entry", "design", "qa"].includes(body?.mode) ? body.mode : "auto";
  const path = typeof body?.context?.path === "string" ? body.context.path.slice(0, 200) : "";
  if (!text || text.length > MAX_TEXT) return fail(400, `Write a message of 1–${MAX_TEXT} characters`);

  const chat = thread(store);
  const intentModel = intentModelFor(store, account);
  const ai = await ollamaStatus();
  const tools = await toolsFor(account, store);
  try {
    const memoryRecord = memoryOf(store);
    const memory = { record: memoryRecord, context: memoryRules.contextFor(memoryRecord, text, chat.messages) };
    const result = await runSupervisor({ text, mode, pending: chat.pending, context: { path }, llm: ai.available ? createOllamaLlm() : null, tools, intentModel, memory });
    const observed = memoryRules.observeTurn(memoryRecord, { userText: text, agent: result.agent, reply: result.reply });
    const now = new Date().toISOString();
    const added = [
      { id: newId(), role: "user", agent: "", text: body?.rerunAs ? `↻ ${text}` : text, createdAt: now },
      {
        id: newId(),
        role: "assistant",
        agent: result.agent,
        text: result.reply,
        choices: result.choices.slice(0, 10),
        links: result.links.slice(0, 4),
        sources: result.sources.slice(0, 6),
        steps: result.steps.slice(0, 20),
        changeId: tools.changes.count ? tools.changes.batchId : "",
        undone: false,
        createdAt: now
      }
    ];
    chat.messages.push(...added);
    chat.messages.splice(0, Math.max(0, chat.messages.length - MAX_MESSAGES));
    chat.pending = result.pending || null;

    // Every routing decision is kept, so "Not what I meant" can retrain
    if (result.decision) {
      events(store).push({
        messageId: added[1].id,
        text: (result.routedText || text).slice(0, 2000),
        predicted: result.decision.predicted,
        confidence: Math.max(0, Math.min(1, result.decision.confidence || 0)),
        decidedBy: result.decision.decidedBy,
        modelVersion: result.decision.modelVersion || intentModel.version,
        correctedTo: "",
        createdAt: now
      });
      store.intentEvents = events(store).slice(-300);
    }
    return ok({
      messages: added.map(messageView),
      pending: pendingView(chat.pending),
      changed: {
        buffer: result.agent === "data-entry" && result.links.length > 0,
        designs: result.changed,
        designId: result.designId
      },
      ai: { available: ai.available, model: ai.model },
      intentModel: modelSummary(intentModel),
      memory: { learned: observed.facts.map((fact) => fact.text), changed: result.memoryChanged || observed.facts.length > 0 }
    });
  } finally {
    await tools.close().catch(() => {});
  }
}

async function chatFeedback(store, account, body) {
  const { messageId, agent } = body || {};
  if (typeof messageId !== "string" || !AGENTS.includes(agent)) return fail(400, "Say which message and which agent it was meant for");
  const event = events(store).find((item) => item.messageId === messageId);
  if (!event) return fail(404, "That message can't be corrected");
  if (event.predicted === agent && !event.correctedTo) return fail(400, "That message already went to that agent");
  event.correctedTo = agent;
  thread(store).pending = null;
  return chatMessage(store, account, { text: event.text, mode: agent, context: body.context, rerunAs: agent });
}

function modelMetrics(store, account) {
  const model = intentModelFor(store, account);
  const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const recent = events(store).filter((item) => Date.parse(item.createdAt) >= since);
  const routed = recent.filter((item) => ["ensemble", "language model", "asked"].includes(item.decidedBy));
  const corrected = recent.filter((item) => item.correctedTo);
  return ok({
    model: {
      version: model.version,
      trainedAt: model.trainedAt,
      examples: model.examples,
      corrections: model.feedback,
      crossValidation: model.metrics || base.metrics,
      trained: modelCard()
    },
    live: {
      days: 30,
      decisions: routed.length,
      byDecider: routed.reduce((counts, item) => ({ ...counts, [item.decidedBy]: (counts[item.decidedBy] || 0) + 1 }), {}),
      averageConfidence: routed.length ? routed.reduce((sum, item) => sum + item.confidence, 0) / routed.length : null,
      corrections: corrected.length,
      correctionRate: routed.length ? corrected.length / routed.length : null
    }
  });
}

async function resumeChat(store, account, designId, body) {
  const text = typeof body?.message === "string" ? body.message.replace(/\s+/g, " ").trim() : "";
  if (!/^[a-z][a-z0-9-]{0,40}$/.test(designId)) return fail(400, "Unknown resume design");
  if (!text || text.length > 1000) return fail(400, "Send a message of 1–1000 characters");

  const ai = await ollamaStatus();
  const tools = await toolsFor(account, store);
  try {
    const result = await runResumeCustomizer({
      text,
      designId,
      layout: ["left", "right", "single"].includes(body?.layout) ? body.layout : "",
      sideWidth: Number.isFinite(body?.sideWidth) && body.sideWidth >= 10 && body.sideWidth <= 60 ? body.sideWidth : 0,
      llm: ai.available ? createOllamaLlm() : null,
      tools
    });
    return ok({ ...result, changeId: tools.changes.count ? tools.changes.batchId : "", settings: await workspace.getResumeSettings(), ai: { available: ai.available, model: ai.model } });
  } finally {
    await tools.close().catch(() => {});
  }
}

async function customDesignSave(store, account, action, designId, body) {
  const changes = body?.changes;
  if (changes !== undefined && (typeof changes !== "object" || Array.isArray(changes))) return fail(400, "Send the changes as an object");
  const custom = await workspace.listCustomDesigns();
  const plan = sanitizePlan({ action, targetId: designId, baseId: body?.baseId, changes: changes || {} }, custom, designId || "");
  if (action === "update" && plan.targetId !== designId) return fail(404, "Design not found");
  try {
    const result = await workspace.applyDesignPlan(account, plan);
    if (!result.design) return fail(404, "Design not found");
    return ok({ design: result.design, notes: plan.notes }, action === "create" ? 201 : 200);
  } catch (error) {
    return fail(400, error.message);
  }
}

// The server's /api/memory (controllers/memoryController.js)
function memoryReply(store, method, id, itemId, search, body) {
  const record = memoryOf(store);
  const view = () => ok({ memory: memoryRules.memoryView(record) });
  if (method === "get" && !id) return view();
  if (method === "get" && id === "recall") {
    const query = (new URLSearchParams(search).get("q") || "").trim().slice(0, 500);
    return ok({ query, facts: memoryRules.recallFacts(record, query), episodes: memoryRules.recallEpisodes(record, query, { k: 5, excludeOpen: false }) });
  }
  if (method === "post" && id === "facts") {
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (text.length < 3 || text.length > 300) return fail(400, "Write 3–300 characters");
    const stated = memoryRules.extractFacts(text);
    memoryRules.upsertFacts(record, stated.length ? stated : [{ kind: "note", text }], { source: "you" });
    return { ...view(), status: 201 };
  }
  if (method === "delete" && id === "facts" && itemId) return memoryRules.removeFact(record, itemId) ? view() : fail(404, "That fact isn't in the memory");
  if (method === "delete" && id === "episodes" && itemId) return memoryRules.removeEpisode(record, itemId) ? view() : fail(404, "That conversation isn't in the memory");
  if (method === "delete" && !id) {
    store.agentMemory = memoryRules.emptyMemory();
    return view();
  }
  return fail(404, "This isn't included in the demo.");
}

// The server's /api/knowledge (controllers/knowledgeController.js). Files
// are read in the browser with the server's own checks and reader (PDF,
// Word, RTF, text). Smaller limits than the server's: the demo data lives in localStorage
const DEMO_KNOWLEDGE = { documents: 5, characters: 30000 };

async function knowledgeReply(store, account, method, id, body) {
  const docs = knowledgeDocs();
  const limits = { ...LIMITS, ...DEMO_KNOWLEDGE };
  const titleFrom = (value, fallback) => (typeof value === "string" && value.trim() ? value.trim() : fallback).replace(/\s+/g, " ").slice(0, LIMITS.titleLength);
  const save = async ({ title, text, origin, fileName = "", mimeType = "text/plain", bytes = 0 }) => {
    if (docs.length >= limits.documents) return fail(400, `The demo keeps up to ${limits.documents} documents. Delete one first.`);
    const ingested = await ingestText({ title, text: text.slice(0, limits.characters) });
    if (!ingested.chunks.length) return fail(422, "There's no text to keep in that.");
    const doc = { id: newId(), title, origin, fileName, mimeType, bytes, characters: ingested.characters, chunks: ingested.chunks, embeddingModel: ingested.embeddingModel, createdAt: new Date().toISOString() };
    docs.push(doc);
    return ok({ document: documentView(doc), steps: ingested.steps, truncated: ingested.truncated }, 201);
  };

  if (method === "get" && !id) return ok({ documents: [...docs].reverse().map((doc) => documentView(doc)), limits });
  if (method === "get" && id) {
    const doc = docs.find((item) => item.id === id);
    return doc ? ok({ document: documentView(doc, { withChunks: true }) }) : fail(404, "Document not found");
  }
  if (method === "post" && id === "text") {
    const text = typeof body?.text === "string" ? body.text : "";
    if (text.trim().length < 20) return fail(400, "Paste at least a sentence or two");
    if (text.length > limits.characters * 2) return fail(400, `Paste up to ${limits.characters.toLocaleString("en-US")} characters`);
    return save({ title: titleFrom(body?.title, "Pasted notes"), text, origin: "pasted", bytes: new Blob([text]).size });
  }
  if (method === "post" && id === "upload") {
    const file = typeof FormData !== "undefined" && body instanceof FormData ? body.get("file") : null;
    if (!file) return fail(400, "No file uploaded");
    if (file.size > 10 * 1024 * 1024) return fail(400, "File is too large (maximum 10 MB)");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const found = await textDocumentType(bytes, file.name || "");
    if (found.error) return fail(400, found.error);
    let text;
    try {
      ({ text } = await readResume(bytes, found.type));
    } catch (error) {
      console.error("Demo knowledge read error:", error);
      return fail(422, "Couldn't read this file. Try saving it again as PDF or DOCX.");
    }
    if (text.replace(/\s/g, "").length < 20) return fail(422, "This file has almost no text. If it's a scanned PDF, upload the original document instead.");
    return save({ title: titleFrom(body.get("title"), file.name.replace(/\.[a-z0-9]+$/i, "") || "Uploaded document"), text, origin: "upload", fileName: file.name.slice(0, 200), mimeType: found.type, bytes: file.size });
  }
  if (method === "post" && id === "search") {
    const query = typeof body?.query === "string" ? body.query.trim().slice(0, 500) : "";
    if (!query) return fail(400, "Type something to search for");
    const user = store["/api/auth/me"]?.user || {};
    const index = await userKnowledgeIndex({ id: account, username: user.username || account, email: user.email || "" });
    const results = await index.search(query, 5);
    return ok({ mode: index.mode, stats: index.stats, results: results.map((doc) => ({ title: doc.metadata.title, section: doc.metadata.section, chunk: doc.metadata.chunk ?? null, link: doc.metadata.link, text: doc.pageContent.slice(0, 2000) })) });
  }
  if (method === "delete" && id) {
    const index = docs.findIndex((item) => item.id === id);
    if (index < 0) return fail(404, "Document not found");
    docs.splice(index, 1);
    return ok({});
  }
  return fail(404, "This isn't included in the demo.");
}

// ---- MCP --------------------------------------------------------------------

// The MCP server runs in this browser; its metrics are kept across page
// loads, for the demo admin's MCP Status page
const METRICS_KEY = "uuv-demo-mcp-metrics";
try {
  observability.importState(JSON.parse(localStorage.getItem(METRICS_KEY)));
} catch {
  // Fresh metrics
}
const saveMetrics = () => {
  try {
    localStorage.setItem(METRICS_KEY, JSON.stringify(observability.exportState()));
  } catch {
    // They last until the page reloads
  }
};

// The server's /api/mcp (controllers/mcpController.js), by the same token
// rules (server/mcp/tokenRules.js). Tokens are kept in the account's demo
// data. There's no HTTP endpoint for outside clients, so a token is tried
// with Test, which connects this browser's MCP server with its scopes.
const tokensOf = (store) => (store.mcpTokens ||= []);

async function mcpAccessReply(store, account, method, id, action, body) {
  const tokens = tokensOf(store);
  if (method === "get" && !id) {
    return ok({
      server: { name: "ultraunityverse-portfolio", version: MCP_SERVER_VERSION, transport: "in-browser", path: "/mcp", enabled: true },
      tools: toolCatalog(),
      tokens: [...tokens].reverse().slice(0, 30).map((doc) => tokenView(doc)),
      options: { scopes: SCOPES, days: DAYS, maxActive: MAX_ACTIVE }
    });
  }
  if (id !== "tokens") return fail(404, "This isn't included in the demo.");

  if (method === "post" && !action) {
    const { error, name, scopes, days } = tokenRequest(body);
    if (error) return fail(400, error);
    if (store["/api/auth/me"]?.user?.isGuest) return fail(403, TOKEN_MESSAGES.guest);
    if (tokens.filter((doc) => statusOf(doc) === "active").length >= MAX_ACTIVE) return fail(400, TOKEN_MESSAGES.tooMany);
    const { token, hash, prefix } = newTokenValue();
    const doc = { id: newId(), name, prefix, hash, scopes, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + days * 86400000).toISOString(), lastUsedAt: null, calls: 0, revokedAt: null };
    tokens.push(doc);
    return ok({ token, tokenInfo: tokenView(doc) }, 201);
  }
  if (method === "post" && action === "test") {
    const doc = looksLikeToken(body?.token) ? tokens.find((item) => item.hash === hashOf(body.token)) : null;
    const status = doc ? statusOf(doc) : "invalid";
    if (status !== "active") return fail(400, TOKEN_MESSAGES[status]);
    const client = await toolsFor(account, store, { policy: policyFor(doc.scopes) });
    try {
      const tools = await client.tools();
      Object.assign(doc, { lastUsedAt: new Date().toISOString(), calls: (doc.calls || 0) + 1 });
      return ok({ token: tokenView(doc), tools });
    } finally {
      await client.close();
    }
  }
  if (method === "delete" && action) {
    const doc = tokens.find((item) => item.id === action && !item.revokedAt);
    if (!doc) return fail(404, "Token not found");
    doc.revokedAt = new Date().toISOString();
    return ok({});
  }
  return fail(404, "This isn't included in the demo.");
}

// Every demo account's tokens, for the admin's MCP Status page
async function tokenCounts() {
  const counts = { active: 0, revoked: 0, expired: 0 };
  for (const { id, role } of accounts) {
    if (role === "admin") continue;
    for (const doc of tokensOf(await storeFor(id))) counts[statusOf(doc)] += 1;
  }
  return counts;
}

const startedAt = Date.now();

// The demo's readiness: the browser's storage, and the tools list
async function demoReadiness() {
  const checks = [];
  let started = Date.now();
  try {
    localStorage.setItem("uuv-demo-ready", "1");
    localStorage.removeItem("uuv-demo-ready");
    checks.push({ name: "browser storage", ok: true, ms: Date.now() - started, detail: "writable" });
  } catch {
    checks.push({ name: "browser storage", ok: false, ms: Date.now() - started, detail: "not writable" });
  }
  started = Date.now();
  try {
    checks.push({ name: "tools", ok: true, ms: Date.now() - started, detail: await checkToolsListed() });
  } catch (error) {
    checks.push({ name: "tools", ok: false, ms: Date.now() - started, detail: error.message });
  }
  return { ready: checks.every((check) => check.ok), version: MCP_SERVER_VERSION, checks };
}

// The server's /api/admin/mcp, on what this browser's MCP server recorded
async function mcpAdminReply(method, action, itemId, body) {
  if (method === "get" && !action) {
    const ready = await demoReadiness();
    await monitor.check(ready);
    saveMetrics();
    return ok({
      server: { name: "ultraunityverse-portfolio", version: MCP_SERVER_VERSION, changelog: CHANGELOG, status: "ok", uptimeSeconds: Math.round((Date.now() - startedAt) / 1000) },
      health: ready,
      config: { httpEnabled: false, path: "/mcp (full app only)", rateLimitPerMinute: 120, allowedOrigins: [], metricsEndpoint: false, thresholds: observability.snapshot().thresholds, windowMinutes: observability.WINDOW_MS / 60000 },
      metrics: observability.snapshot(),
      conditions: observability.conditions(Date.now(), { ready }),
      tools: toolCatalog(),
      tokens: await tokenCounts(),
      incidents: await monitor.incidentStore.list(50)
    });
  }
  if (method === "post" && action === "probe") {
    const results = await runProbe();
    await monitor.check();
    saveMetrics();
    return ok({ results });
  }
  if (method === "patch" && action === "incidents" && itemId) {
    if (body?.status !== undefined && !STATUSES.includes(body.status)) return fail(400, `Status is one of ${STATUSES.join(", ")}`);
    const incident = await updateIncident(monitor.incidentStore, itemId, body || {}, "demo admin");
    return incident ? ok({ incident }) : fail(404, "Incident not found");
  }
  return fail(404, "This isn't included in the demo.");
}

// The reply to an agent endpoint, or null if the path isn't one.
// { status, body }; the caller saves the demo data afterwards.
export async function agentReply(store, account, method, path, search, body) {
  try {
    return await routeAgentReply(store, account, method, path, search, body);
  } finally {
    saveMetrics();
  }
}

async function routeAgentReply(store, account, method, path, search, body) {
  openAccount(account, store);
  const parts = path.split("/").slice(2);
  const [area, id, action] = parts;

  if (area === "chat") {
    if (method === "get" && !id) {
      const chat = thread(store);
      const ai = await ollamaStatus();
      return ok({ messages: chat.messages.map(messageView), pending: pendingView(chat.pending), ai: { available: ai.available, model: ai.model, message: ai.message }, intentModel: modelSummary(intentModelFor(store, account)) });
    }
    if (method === "get" && id === "model") return modelMetrics(store, account);
    if (method === "post" && id === "message") return chatMessage(store, account, body);
    if (method === "post" && id === "feedback") return chatFeedback(store, account, body);
    if (method === "delete" && !id) {
      store.chatThread = { messages: [], pending: null };
      memoryRules.endEpisode(memoryOf(store));
      return ok({});
    }
  }

  if (area === "memory") return memoryReply(store, method, id, action, search, body);
  if (area === "knowledge") return knowledgeReply(store, account, method, id, body);
  if (area === "mcp") return mcpAccessReply(store, account, method, id, action, body);
  if (area === "admin" && id === "mcp") return mcpAdminReply(method, action, parts[3], body);
  // The admin's database pages, from the demo data as it is now
  if (area === "admin" && method === "get" && id === "overview" && !action) return ok(await liveOverview(store["/api/admin/overview"]));
  if (area === "admin" && method === "post" && id === "system" && action === "clear-cache") return ok(clearCacheReply(account, store));
  if (area === "admin" && !action) {
    const live = await adminDataReply(method, id);
    if (live) return ok(live);
  }
  if (area === "admin") return null;

  if (area === "resume-chat") {
    if (method === "get" && id === "status") {
      const ai = await ollamaStatus();
      return ok({ ai: { available: ai.available, model: ai.model } });
    }
    if (method === "post" && id) return resumeChat(store, account, id, body);
  }

  if (area === "resume-settings") {
    if (method === "get") return ok({ settings: await workspace.getResumeSettings() });
    if (method === "patch") {
      const { designId = "", ...changes } = body || {};
      try {
        return ok({ settings: await workspace.updateResumeSettings(account, changes, designId) });
      } catch (error) {
        return fail(400, error.message);
      }
    }
  }

  if (area === "drafts") {
    if (method === "get" && !id) {
      const section = new URLSearchParams(search).get("section") || "";
      if (section && !specOf(section)) return fail(400, "Unknown section");
      return ok({ drafts: await workspace.listDrafts(account, section || undefined) });
    }
    if (method === "patch" && id) {
      const data = body?.data;
      if (!data || typeof data !== "object" || Array.isArray(data)) return fail(400, "Send the fields to change");
      const draft = await workspace.updateDraft(account, id, data);
      return draft ? ok({ draft }) : fail(404, "That entry isn't in the buffer");
    }
    if (method === "post" && id && action === "confirm") {
      const result = await workspace.confirmDraft({ userId: account }, id);
      return { status: result.status, body: { success: result.status < 400, ...result } };
    }
    if (method === "delete" && id) return (await workspace.discardDraft(account, id)) ? ok({}) : fail(404, "That entry isn't in the buffer");
  }

  if (area === "agent-changes" && method === "post" && id === "undo") {
    const changeId = typeof body?.changeId === "string" ? body.changeId : "";
    if (!changeId) return fail(400, "Say which change to undo");
    const result = await workspace.undoChanges(account, changeId);
    if (result.status !== 200) return fail(result.status, result.message);
    for (const message of thread(store).messages) if (message.changeId === changeId) message.undone = true;
    return ok({ undone: result.undone, message: result.message });
  }

  if (area === "custom-designs") {
    if (method === "get" && !id) return ok({ designs: await workspace.listCustomDesigns() });
    if (method === "get") {
      const design = await workspace.getCustomDesign(account, id);
      return design ? ok({ design }) : fail(404, "Design not found");
    }
    if (method === "post" && !id) return customDesignSave(store, account, "create", "", body);
    if (method === "patch" && id) return customDesignSave(store, account, "update", id, body);
    if (method === "delete" && id) return (await workspace.deleteCustomDesign(account, id)) ? ok({}) : fail(404, "Design not found");
  }

  return null;
}
