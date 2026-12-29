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

const { chunkText } = require("../services/agents/chunking");
const { runRetrievalEval } = require("../eval/retrieval");

test("chunks end on sentences, stay within the size, overlap, and carry the heading", () => {
  const text = Array.from({ length: 40 }, (_, index) => `Fact number ${index} is about subject ${index % 7}.`).join(" ");
  const chunks = chunkText(text, { size: 300, overlap: 80, heading: "Notes" });
  assert.ok(chunks.length > 4);
  for (const chunk of chunks) {
    assert.ok(chunk.text.startsWith("Notes\n"));
    assert.ok(chunk.text.length <= 300);
    assert.match(chunk.text, /\.$/);
  }
  // Each chunk starts with the sentence the one before ended with
  for (let index = 1; index < chunks.length; index += 1) {
    const lastSentence = chunks[index - 1].text.split(". ").at(-1);
    assert.ok(chunks[index].text.includes(lastSentence.replace(/\.$/, "")), `chunk ${index} overlaps`);
  }
  // Every sentence is somewhere
  for (let index = 0; index < 40; index += 1) assert.ok(chunks.some((chunk) => chunk.text.includes(`Fact number ${index} `)));
  assert.deepEqual(chunkText(""), []);
  assert.equal(chunkText("One short line.").length, 1);
  // A run-on sentence is cut on words
  assert.ok(chunkText("word ".repeat(400), { size: 200 }).every((chunk) => chunk.text.length <= 200));
});

test("retrieval evaluation: chunking puts the answer in front of the model; the full keyword pipeline finds every source", async () => {
  const { reports } = await runRetrievalEval();
  const [whole, chunked, full] = reports;
  assert.ok(chunked.metrics["answer-in-context"] > whole.metrics["answer-in-context"], "chunking helps");
  assert.ok(full.metrics["recall@5"] >= 0.95, `recall@5 ${full.metrics["recall@5"]}`);
  assert.ok(full.metrics.MRR >= 0.9, `MRR ${full.metrics.MRR}`);
  assert.ok(full.metrics["answer-in-context"] >= 0.95);
});

const password = "a-long-test-password";
let mongoServer;
let agent;

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  const app = require("../app")({ sessionStore: new session.MemoryStore() });
  await request(app).post("/api/auth/register").send({
    username: "knowledge_owner", email: "knowledge_owner@example.com", password, confirmPassword: password
  }).expect(201);
  agent = request.agent(app);
  await agent.post("/api/auth/login").send({ identifier: "knowledge_owner", password }).expect(200);
  // Knowledge Docs is a locked page: the password and a new PIN open it
  await agent.post("/api/account/unlock").send({ password, newPin: "4826" }).expect(200);
});

after(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

const LONG = [
  "Project Falcon onboarding notes.",
  ...Array.from({ length: 25 }, (_, index) => `Section ${index}: routine details about meetings, tooling and code review number ${index}.`),
  "The staging cluster runs on three m5.xlarge nodes in us-east-2 and is rebuilt every Sunday.",
  ...Array.from({ length: 10 }, (_, index) => `Appendix ${index}: more routine text.`)
].join(" ");

test("documents are chunked when added, searched with the portfolio, answered from in the chat, and deleted", async () => {
  // Pasted
  let body = (await agent.post("/api/knowledge/text").send({ title: "Falcon notes", text: LONG }).expect(201)).body;
  assert.equal(body.document.title, "Falcon notes");
  assert.ok(body.document.chunkCount > 2);
  assert.equal(body.document.embedded, false);
  assert.ok(body.steps.some((step) => /chunks of up to 800 characters, 120 overlapping/.test(step)));
  const pastedId = body.document.id;

  // Uploaded as a text file
  body = (await agent.post("/api/knowledge/upload").attach("file", Buffer.from("Kubernetes runbook. Restart the ingress controller when certificates rotate. Page the platform team after two failed restarts."), "runbook.md").expect(201)).body;
  assert.equal(body.document.title, "runbook");
  assert.equal(body.document.origin, "upload");
  assert.equal(body.document.mimeType, "text/plain");

  const { documents } = (await agent.get("/api/knowledge").expect(200)).body;
  assert.deepEqual(documents.map((doc) => doc.title), ["runbook", "Falcon notes"]);

  const full = (await agent.get(`/api/knowledge/${pastedId}`).expect(200)).body.document;
  assert.equal(full.chunks.length, full.chunkCount);
  assert.ok(full.chunks.every((chunk) => chunk.text.startsWith("Falcon notes\n")));

  // Search finds the chunk with the answer, not the whole document
  const found = (await agent.post("/api/knowledge/search").send({ query: "What nodes does the staging cluster run on?" }).expect(200)).body;
  assert.equal(found.results[0].title, "Falcon notes");
  assert.match(found.results[0].text, /three m5\.xlarge nodes/);
  assert.equal(typeof found.results[0].chunk, "number");
  assert.equal(found.mode, "keyword (BM25)");

  // The Q&A agent answers from it
  const chat = (await agent.post("/api/chat/message").send({ text: "What does my uploaded runbook say about the ingress controller?", mode: "qa" }).expect(200)).body;
  assert.ok(chat.messages[1].sources.some((source) => source.label === "runbook" && source.detail === "documents"));
  assert.match(chat.messages[1].text, /Restart the ingress controller/);

  await agent.delete(`/api/knowledge/${pastedId}`).expect(200);
  await agent.delete(`/api/knowledge/${pastedId}`).expect(404);
  await agent.get("/api/knowledge/not-an-id").expect(404);
  assert.equal((await agent.get("/api/knowledge").expect(200)).body.documents.length, 1);
});

test("documents need text, a readable type, and room", async () => {
  await agent.post("/api/knowledge/text").send({ title: "x", text: "too short" }).expect(400);
  const binary = (await agent.post("/api/knowledge/upload").attach("file", Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), "data.bin").expect(400)).body;
  assert.match(binary.message, /Upload the document as PDF, DOCX, RTF or TXT/);
  await request(require("../app")({ sessionStore: new session.MemoryStore() })).get("/api/knowledge").expect(401);
});
