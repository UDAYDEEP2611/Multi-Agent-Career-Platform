const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";
// Nothing listens here: the agents run on rules alone, as without Ollama
process.env.OLLAMA_BASE_URL = "http://127.0.0.1:9";
process.env.OLLAMA_EMBED_MODEL = "off";
process.env.A2A_DESIGNER_URL = "off";

const memory = require("../services/agents/memory");

// ---- The memory rules ------------------------------------------------------

test("long-term facts: stated goals and preferences are kept, one per key", () => {
  const record = memory.emptyMemory();
  assert.deepEqual(memory.extractFacts("I'm targeting machine learning engineer roles in Austin").map((fact) => fact.key), ["target-role"]);
  memory.upsertFacts(record, memory.extractFacts("I'm targeting data scientist roles."));
  memory.upsertFacts(record, memory.extractFacts("Keep answers short please"));
  memory.upsertFacts(record, memory.extractFacts("Actually I'm looking for ML engineer jobs"));
  assert.deepEqual(record.facts.map((fact) => fact.text).sort(), ["Prefers short answers", "Targeting ML engineer roles"]);

  // Nothing to keep in an ordinary request
  assert.deepEqual(memory.extractFacts("Add Kubernetes to my skills"), []);

  const removed = memory.forgetFacts(record, "the ML engineer salary");
  assert.equal(removed.length, 0, "every word must match");
  assert.equal(memory.forgetFacts(record, "short answers").length, 1);
  assert.deepEqual(record.facts.map((fact) => fact.text), ["Targeting ML engineer roles"]);
});

test("memory commands are told apart from ordinary messages", () => {
  assert.deepEqual(memory.memoryCommand("Remember that I prefer Python over Java"), { type: "remember", text: "I prefer Python over Java" });
  assert.deepEqual(memory.memoryCommand("forget that I prefer Python over Java"), { type: "forget", text: "I prefer Python over Java" });
  assert.equal(memory.memoryCommand("Forget everything").type, "forget-all");
  assert.equal(memory.memoryCommand("What do you remember about me?").type, "recall-facts");
  assert.equal(memory.memoryCommand("what did we talk about last time?").type, "recall-episodes");
  assert.equal(memory.memoryCommand("Which projects used LangGraph?"), null);
  assert.equal(memory.memoryCommand("Add my MS in Computer Science"), null);
});

test("episodes: turns 30+ minutes apart start a new conversation; recall blends relevance with recency", () => {
  const record = memory.emptyMemory();
  const day = 86400000;
  const start = Date.parse("2026-11-01T10:00:00Z");
  memory.observeTurn(record, { userText: "Which projects used LangGraph?", agent: "qa", at: start });
  memory.observeTurn(record, { userText: "And which used PyTorch?", agent: "qa", at: start + 5 * 60000 });
  memory.observeTurn(record, { userText: "Make a dark blue Aurora design called Midnight", agent: "design", at: start + 3 * day });
  memory.observeTurn(record, { userText: "Add Kubernetes to my skills", agent: "data-entry", at: start + 10 * day });

  assert.equal(record.episodes.length, 3);
  assert.equal(record.episodes[0].turns.length, 2);
  assert.equal(record.episodes[0].open, false);
  assert.match(record.episodes[0].summary, /2 messages: "Which projects used LangGraph\?"/);
  assert.match(record.episodes[0].summary, /answered questions/);
  assert.ok(record.episodes[0].topics.includes("langgraph"));
  assert.equal(record.episodes[2].open, true);

  const at = start + 11 * day;
  // Relevant beats recent
  assert.equal(memory.recallEpisodes(record, "LangGraph projects", { at })[0].id, record.episodes[0].id);
  // No query: newest closed episode first; the open one is this conversation
  const latest = memory.recallEpisodes(record, "", { at });
  assert.deepEqual(latest.map((item) => item.id), [record.episodes[1].id, record.episodes[0].id]);
  // Nothing matches: nothing recalled
  assert.deepEqual(memory.recallEpisodes(record, "patents", { at }), []);
});

test("short-term context keeps the newest turns inside the budget and summarizes the rest", () => {
  const messages = [];
  for (let index = 0; index < 20; index += 1) {
    messages.push({ role: "user", text: `Question ${index} about Kubernetes clusters` }, { role: "assistant", text: "x".repeat(300) });
  }
  const short = memory.shortTermContext(messages, { turns: 6, budget: 1500 });
  assert.ok(short.chars <= 1500);
  assert.equal(short.recent.at(-1).role, "assistant");
  assert.match(short.recent.at(-2).text, /Question 19/);
  assert.match(short.summary, /kubernetes/);

  const followUp = memory.resolveFollowUp("which of those used Python?", [{ role: "user", text: "Which projects used LangGraph?" }, { role: "assistant", text: "UltraUnityVerse [1]" }]);
  assert.equal(followUp.rewritten, true);
  assert.match(followUp.text, /projects/);
  assert.match(followUp.text, /langgraph/);
  assert.equal(memory.resolveFollowUp("Which certifications do I have?", []).rewritten, false);
});

// ---- Through the chat and the memory API -----------------------------------

const password = "a-long-test-password";
let mongoServer;
let agent;

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  const app = require("../app")({ sessionStore: new session.MemoryStore() });
  await request(app).post("/api/auth/register").send({
    username: "memory_owner", email: "memory_owner@example.com", password, confirmPassword: password
  }).expect(201);
  agent = request.agent(app);
  await agent.post("/api/auth/login").send({ identifier: "memory_owner", password }).expect(200);
  // Agent Memory is a locked page: the password and a new PIN open it
  await agent.post("/api/account/unlock").send({ password, newPin: "4826" }).expect(200);
});

after(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

const say = async (text) => (await agent.post("/api/chat/message").send({ text }).expect(200)).body;

test("the chat remembers, recalls and forgets; past chats become episodes; the user can see and delete it all", async () => {
  let body = await say("Remember that I'm targeting machine learning engineer roles");
  assert.equal(body.messages[1].agent, "memory");
  assert.match(body.messages[1].text, /I'll remember: Targeting machine learning engineer roles/);
  assert.equal(body.memory.changed, true);

  body = await say("Remember that my portfolio should mention open source work");
  assert.match(body.messages[1].text, /I'll remember: my portfolio should mention open source work/);

  // A fact stated in passing is kept too
  body = await say("Keep answers short, thanks");
  assert.deepEqual(body.memory.learned, ["Prefers short answers"]);

  body = await say("What do you remember about me?");
  assert.match(body.messages[1].text, /Targeting machine learning engineer roles/);
  assert.match(body.messages[1].text, /Prefers short answers/);
  assert.deepEqual(body.messages[1].links, [{ label: "Open Memory", to: "/dashboard/memory" }]);

  body = await say("forget open source work");
  assert.match(body.messages[1].text, /Forgotten: my portfolio should mention open source work/);

  let { memory: view } = (await agent.get("/api/memory").expect(200)).body;
  assert.deepEqual(view.facts.map((fact) => fact.text).sort(), ["Prefers short answers", "Targeting machine learning engineer roles"]);
  assert.equal(view.episodes.length, 1);
  assert.equal(view.episodes[0].open, true);
  assert.equal(view.episodes[0].turns, 5);

  // Clearing the chat ends the conversation: it's recalled next time
  await agent.delete("/api/chat").expect(200);
  body = await say("What did we talk about last time?");
  assert.match(body.messages[1].text, /Our recent conversations:\n• .*5 messages: "Remember that I'm targeting/);

  const recalled = (await agent.get("/api/memory/recall").query({ q: "machine learning roles" }).expect(200)).body;
  assert.equal(recalled.episodes.length, 1);
  assert.ok(recalled.facts.some((fact) => fact.text === "Targeting machine learning engineer roles"));

  // Managed on the Memory page
  view = (await agent.post("/api/memory/facts").send({ text: "Use British spelling" }).expect(201)).body.memory;
  assert.ok(view.facts.some((fact) => fact.text === "Uses British spelling" && fact.source === "you"));
  const fact = view.facts.find((item) => item.text === "Prefers short answers");
  view = (await agent.delete(`/api/memory/facts/${fact.id}`).expect(200)).body.memory;
  assert.ok(!view.facts.some((item) => item.id === fact.id));
  await agent.delete(`/api/memory/facts/${fact.id}`).expect(404);
  view = (await agent.delete(`/api/memory/episodes/${view.episodes.at(-1).id}`).expect(200)).body.memory;
  assert.equal(view.episodes.length, 1);

  await agent.delete("/api/memory").expect(200);
  view = (await agent.get("/api/memory").expect(200)).body.memory;
  assert.deepEqual([view.facts.length, view.episodes.length], [0, 0]);
  await agent.post("/api/memory/facts").send({ text: "x" }).expect(400);
});

test("the memory API needs a signed-in user", async () => {
  const app = require("../app")({ sessionStore: new session.MemoryStore() });
  await request(app).get("/api/memory").expect(401);
});
