const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";
// Nothing listens here, so the AI always counts as unavailable in tests
process.env.OLLAMA_BASE_URL = "http://127.0.0.1:9";
process.env.AI_PROXY_URL = "";

const { proofOf, readProof } = require("../services/resume/proof");

let mongoServer;
let app;
let agent;
let userId;
const password = "a-long-test-password";

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  const createApp = require("../app");
  app = createApp({ sessionStore: new session.MemoryStore() });
  await request(app).post("/api/auth/register").send({ username: "proof_keeper", email: "proof_keeper@example.com", password, confirmPassword: password }).expect(201);
  agent = request.agent(app);
  await agent.post("/api/auth/login").send({ identifier: "proof_keeper", password }).expect(200);
  userId = (await agent.get("/api/auth/me").expect(200)).body.user.id;
});

after(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

const REPO = "https://github.com/example/sales-etl";

test("proof rules: links, one-line notes, the three statuses, and proven needs a link", () => {
  assert.deepEqual(proofOf({}), { proofUrl: "", proofNote: "", proofStatus: "none" });
  assert.deepEqual(proofOf({ proofStatus: "made-up" }).proofStatus, "none");
  assert.deepEqual(readProof({ proofUrl: ` ${REPO} `, proofNote: "Pipeline code,\n schedule and tests", proofStatus: "proven" }).fields, { proofUrl: REPO, proofNote: "Pipeline code, schedule and tests", proofStatus: "proven" });
  assert.deepEqual(readProof({}).fields, {});
  for (const [body, reason] of [
    [{ proofUrl: "github.com/me" }, /full web address/],
    [{ proofUrl: "javascript:alert(1)" }, /http/],
    [{ proofUrl: `https://x.example/${"a".repeat(2048)}` }, /2048/],
    [{ proofUrl: 42 }, /text/],
    [{ proofNote: "x".repeat(201) }, /200/],
    [{ proofStatus: "maybe" }, /none, partly, proven/],
    [{ proofStatus: "proven" }, /proof link/]
  ]) assert.match(readProof(body).error, reason);
  // Proven stays allowed when the point already has its link
  assert.deepEqual(readProof({ proofStatus: "proven" }, { proofUrl: REPO }).fields, { proofStatus: "proven" });
  // Taking the link off a proven point isn't
  assert.match(readProof({ proofUrl: "" }, { proofUrl: REPO, proofStatus: "proven" }).error, /proof link/);
});

test("experience points keep their proof through edits, and old points read as no proof", async () => {
  const job = (await agent.post("/api/experiences").send({ jobTitle: "Data Engineer", organization: "Example Co", startYear: 2021, currentlyWorking: true }).expect(201)).body.experience;
  const base = `/api/experiences/${job._id}/tasks`;

  const plain = (await agent.post(base).send({ description: "Wrote Python services for data quality checks" }).expect(201)).body.task;
  assert.equal(plain.proofStatus, "none");
  assert.equal(plain.proofUrl, "");

  const proven = (await agent.post(base).send({ description: "Built a daily ETL pipeline for sales data", proofUrl: REPO, proofNote: "Pipeline code, schedule and tests", proofStatus: "proven" }).expect(201)).body.task;
  assert.equal(proven.proofStatus, "proven");
  assert.ok(proven._id, "every point has a fixed id");

  await agent.post(base).send({ description: "Claimed without proof", proofStatus: "proven" }).expect(400);
  await agent.post(base).send({ description: "Bad link", proofUrl: "ftp://x.example/file" }).expect(400);

  // Rewording keeps the proof; proof can change without resending the wording
  const reworded = (await agent.patch(`${base}/${proven._id}`).send({ description: "Built a daily ETL pipeline for regional sales data" }).expect(200)).body.task;
  assert.equal(reworded.proofUrl, REPO);
  assert.equal(reworded.proofStatus, "proven");
  const partly = (await agent.patch(`${base}/${plain._id}`).send({ proofUrl: "https://example.com/dq-report.pdf", proofStatus: "partly" }).expect(200)).body.task;
  assert.equal(partly.description, "Wrote Python services for data quality checks");
  assert.equal(partly.proofStatus, "partly");
  await agent.patch(`${base}/${plain._id}`).send({}).expect(400);
  await agent.patch(`${base}/${proven._id}`).send({ proofUrl: "" }).expect(400);

  // A point saved before proof existed: the fields aren't in the database at all
  const { runAsUser } = require("../utils/userDatabase");
  const Experience = require("../models/Experience");
  await runAsUser(userId, () => Experience.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(job._id) },
    { $unset: { "tasks.$[].proofUrl": "", "tasks.$[].proofNote": "", "tasks.$[].proofStatus": "" } }
  ));
  const raw = await runAsUser(userId, () => Experience.collection.findOne({ _id: new mongoose.Types.ObjectId(job._id) }));
  assert.ok(raw.tasks.every((task) => task.proofStatus === undefined));

  const tasks = (await agent.get(base).expect(200)).body.tasks;
  assert.equal(tasks.length, 2);
  assert.ok(tasks.every((task) => task.proofStatus === "none" && task.proofUrl === "" && task.proofNote === ""));

  // The resume data has every point with its id and proof, next to the plain bullets
  const { sources } = (await agent.get("/api/resume/sources").expect(200)).body;
  const entry = sources.experiences.find((item) => item.id === job._id);
  assert.deepEqual(entry.bullets, tasks.map((task) => task.description));
  assert.deepEqual(entry.points.map((point) => point.id), tasks.map((task) => task._id));
  assert.ok(entry.points.every((point) => point.proofStatus === "none"));

  // Proof added again after the old point opened
  await agent.patch(`${base}/${proven._id}`).send({ proofUrl: REPO, proofStatus: "proven" }).expect(200);
  const again = (await agent.get("/api/resume/sources").expect(200)).body.sources.experiences.find((item) => item.id === job._id);
  assert.deepEqual(again.points.find((point) => point.id === proven._id), {
    id: proven._id, text: "Built a daily ETL pipeline for regional sales data", proofUrl: REPO, proofNote: "", proofStatus: "proven"
  });
});

test("education and project points take proof too", async () => {
  const school = (await agent.post("/api/educations").send({ institution: "Example University", degree: "MS", startYear: 2016, endYear: 2018 }).expect(201)).body.education;
  const schoolPoint = (await agent.post(`/api/educations/${school._id}/tasks`).send({ description: "Thesis on stream processing", proofUrl: "https://example.edu/thesis.pdf", proofStatus: "proven" }).expect(201)).body.task;
  assert.equal(schoolPoint.proofStatus, "proven");
  const edited = (await agent.patch(`/api/educations/${school._id}/tasks/${schoolPoint._id}`).send({ description: "Thesis on stream processing at scale" }).expect(200)).body.task;
  assert.equal(edited.proofUrl, "https://example.edu/thesis.pdf");
  await agent.patch(`/api/educations/${school._id}/tasks/${schoolPoint._id}`).send({ proofStatus: "sure" }).expect(400);

  const project = (await agent.post("/api/projects").send({ title: "StreamLab", startYear: 2024 }).expect(201)).body.project;
  const point = (await agent.post(`/api/projects/${project._id}/tasks`).send({ description: "Built a Kafka streaming demo", proofUrl: "https://github.com/example/streamlab", proofNote: "Demo code", proofStatus: "partly" }).expect(201)).body.task;
  assert.equal(point.proofStatus, "partly");
  const moved = (await agent.patch(`/api/projects/${project._id}/tasks/${point._id}`).send({ order: 3 }).expect(200)).body.task;
  assert.equal(moved.proofNote, "Demo code");
  await agent.patch(`/api/projects/${project._id}/tasks/${point._id}`).send({ proofStatus: "proven", proofUrl: "" }).expect(400);

  const { sources } = (await agent.get("/api/resume/sources").expect(200)).body;
  assert.equal(sources.projects.find((item) => item.id === project._id).points[0].proofStatus, "partly");
  assert.equal(sources.educations.find((item) => item.id === school._id).points[0].proofStatus, "proven");
});

test("the Job Tracker opens and a cover letter still writes", async () => {
  await agent.get("/api/applications").expect(200);
  const letter = (await agent.post("/api/cover-letter").send({
    jobDescription: "Senior Data Engineer at Globex\nRequirements:\n- Experience building ETL pipelines with Python\n- Data quality checks",
    length: "short"
  }).expect(200)).body;
  assert.ok(letter.letter.paragraphs.length >= 3);
  assert.match(letter.letter.paragraphs.join(" "), /ETL pipeline|data quality/i);
});
