const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "job-application-uploads-"));
const storedFileExists = (key) => fs.existsSync(path.join(process.env.UPLOAD_DIR, key));

let mongoServer;
let app;
let agentA;
let agentB;
let userA;
let userB;

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());

  const createApp = require("../app");
  app = createApp({ sessionStore: new session.MemoryStore() });

  agentA = request.agent(app);
  agentB = request.agent(app);
  const ids = [];
  for (const [agent, username] of [[agentA, "job_hunter"], [agentB, "someone_else"]]) {
    const password = "a-long-test-password";
    await agent.post("/api/auth/register").send({ username, email: `${username}@example.com`, password, confirmPassword: password }).expect(201);
    await agent.post("/api/auth/login").send({ identifier: username, password }).expect(200);
    ids.push((await agent.get("/api/auth/me").expect(200)).body.user.id);
  }
  [userA, userB] = ids;
});

after(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
  fs.rmSync(process.env.UPLOAD_DIR, { recursive: true, force: true });
});

// A Log Book entry, as JobPilot leaves one
async function matchLog(userId, fields) {
  const { runAsUser, prepareUserDatabase } = require("../utils/userDatabase");
  const ResumeMatchLog = require("../models/ResumeMatchLog");
  await prepareUserDatabase(userId);
  return runAsUser(userId, () => ResumeMatchLog.create({
    userId, fileName: "resume.pdf", fileType: "application/pdf", file: Buffer.from("%PDF"),
    jobDescription: "Build ML systems.", result: { match: {} }, ...fields
  }));
}

test("the tracker requires sign-in", async () => {
  await request(app).get("/api/applications").expect(401);
});

test("cards are added, validated, and dated as they move across the board", async () => {
  const saved = (await agentA.post("/api/applications").send({
    company: "  Acme   AI ", role: "ML Engineer", jobUrl: "https://acme.example/jobs/42", location: "Remote"
  }).expect(201)).body.application;
  assert.equal(saved.company, "Acme AI");
  assert.equal(saved.status, "saved");
  assert.equal(saved.appliedOn, null);

  const invalid = [
    [{ role: "x" }, /Company/],
    [{ company: "A" }, /Job title/],
    [{ company: "A", role: "B", jobUrl: "javascript:alert(1)" }, /http/],
    [{ company: "A", role: "B", status: "ghosted" }, /Status/],
    [{ company: "A", role: "B", appliedOn: "12/01/2026" }, /YYYY-MM-DD/],
    [{ company: "A", role: "B", resume: { designId: "../../etc", name: "x" } }, /resume version/],
    [{ company: "A", role: "B", notes: "x".repeat(2001) }, /2,000/],
    [{ company: "A", role: "B", jobDescription: "x".repeat(20001) }, /20,000/],
    [{ company: "A", role: "B", jobDescription: 42 }, /job description/],
    [{ company: "A", role: "B", salaryMin: 150000, salaryMax: 120000 }, /Salary: the minimum/],
    [{ company: "A", role: "B", rateMin: -5 }, /Hourly rate must be a number/],
    [{ company: "A", role: "B", rateMax: "lots" }, /Hourly rate must be a number/],
    [{ company: "A", role: "B", salaryMax: 20000000 }, /Salary must be a number from 0 to 10,000,000/],
    [{ company: "A", role: "B", userId: userB }, /Unsupported field: userId/]
  ];
  for (const [body, message] of invalid) {
    assert.match((await agentA.post("/api/applications").send(body).expect(400)).body.message, message, JSON.stringify(body));
  }

  // Moving to Applied dates it today; a date set by hand is kept
  const today = new Date().toISOString().slice(0, 10);
  const applied = (await agentA.patch(`/api/applications/${saved._id}`).send({ status: "applied" }).expect(200)).body.application;
  assert.equal(applied.appliedOn, today);
  // Reaching Interview doesn't make up an interview date
  assert.equal((await agentA.patch(`/api/applications/${saved._id}`).send({ status: "interview" }).expect(200)).body.application.interviewOn, null);
  const interview = (await agentA.patch(`/api/applications/${saved._id}`).send({ interviewOn: "2027-01-15" }).expect(200)).body.application;
  assert.equal(interview.interviewOn, "2027-01-15");
  assert.equal(interview.appliedOn, today);
  const offer = (await agentA.patch(`/api/applications/${saved._id}`).send({ status: "offer" }).expect(200)).body.application;
  assert.equal(offer.decidedOn, today);

  // Pay: numbers or "$120,000"-style text, rates to the cent; empty clears it
  const paid = (await agentA.patch(`/api/applications/${saved._id}`).send({ salaryMin: "$120,000", salaryMax: 150000.4, rateMin: 60.256, rateMax: "75" }).expect(200)).body.application;
  assert.deepEqual([paid.salaryMin, paid.salaryMax, paid.rateMin, paid.rateMax], [120000, 150000, 60.26, 75]);
  assert.match((await agentA.patch(`/api/applications/${saved._id}`).send({ salaryMin: 160000 }).expect(400)).body.message, /minimum/, "checked against the kept maximum");
  const cleared = (await agentA.patch(`/api/applications/${saved._id}`).send({ rateMin: "", rateMax: null }).expect(200)).body.application;
  assert.deepEqual([cleared.salaryMin, cleared.rateMin, cleared.rateMax], [120000, null, null]);

  // The resume version sent
  const withResume = (await agentA.patch(`/api/applications/${saved._id}`).send({ resume: { designId: "navy", name: "Navy Pro" } }).expect(200)).body.application;
  assert.deepEqual(withResume.resume, { designId: "navy", name: "Navy Pro" });

  // Each user sees only their own
  assert.equal((await agentB.get("/api/applications").expect(200)).body.applications.length, 0);
  await agentB.patch(`/api/applications/${saved._id}`).send({ status: "rejected" }).expect(404);
});

test("a card keeps a copy of its Resume Check score after the Log Book entry is gone", async () => {
  const log = await matchLog(userA, { overall: 78, atsScore: 91, jobTitle: "Data Scientist", company: "Globex" });
  const othersLog = await matchLog(userB, { overall: 40 });

  const card = (await agentA.post("/api/applications").send({ company: "Globex", role: "Data Scientist", matchLogId: String(log._id) }).expect(201)).body.application;
  assert.deepEqual({ overall: card.check.overall, atsScore: card.check.atsScore, jobTitle: card.check.jobTitle }, { overall: 78, atsScore: 91, jobTitle: "Data Scientist" });

  // Someone else's log, or one that's gone
  assert.match((await agentA.patch(`/api/applications/${card._id}`).send({ matchLogId: String(othersLog._id) }).expect(400)).body.message, /Log Book/);
  const { runAsUser } = require("../utils/userDatabase");
  const ResumeMatchLog = require("../models/ResumeMatchLog");
  await runAsUser(userA, () => ResumeMatchLog.deleteOne({ _id: log._id }));
  const kept = (await agentA.get("/api/applications").expect(200)).body.applications.find((item) => item._id === card._id);
  assert.equal(kept.check.overall, 78, "the copy outlives the log entry");

  // Unlinking removes the copy; other edits leave it alone
  await agentA.patch(`/api/applications/${card._id}`).send({ notes: "Recruiter: Sam" }).expect(200);
  assert.equal((await agentA.get("/api/applications")).body.applications.find((item) => item._id === card._id).check.overall, 78);
  const unlinked = (await agentA.patch(`/api/applications/${card._id}`).send({ matchLogId: null }).expect(200)).body.application;
  assert.equal(unlinked.check, null);

  // Listed by column, the last moved first
  const list = (await agentA.get("/api/applications").expect(200)).body;
  assert.deepEqual(list.statuses, ["saved", "applied", "interview", "offer", "rejected"]);
  assert.deepEqual(list.applications.map((item) => item.status), ["saved", "offer"]);

  await agentA.delete(`/api/applications/${card._id}`).expect(200);
  await agentA.delete(`/api/applications/${card._id}`).expect(404);
});

test("a card keeps the job description and the resume file sent", async () => {
  const description = "We're hiring an ML Engineer.\n\n- Python\n- PyTorch";
  const card = (await agentA.post("/api/applications").send({ company: "Initech", role: "ML Engineer", jobDescription: `  ${description}  ` }).expect(201)).body.application;
  assert.equal(card.jobDescription, description, "trimmed, line breaks kept");
  assert.equal(card.file, null);

  // Only PDF or DOCX
  const pdf = Buffer.from("%PDF-1.4\n% resume\n%%EOF\n");
  assert.match((await agentA.post(`/api/applications/${card._id}/resume-file`).attach("file", Buffer.from("just some plain text here"), "resume.txt").expect(400)).body.message, /PDF and DOCX/);
  await agentA.get(`/api/applications/${card._id}/resume-file`).expect(404);

  const first = (await agentA.post(`/api/applications/${card._id}/resume-file`).attach("file", pdf, { filename: "Uday Resume.pdf", contentType: "application/pdf" }).expect(200)).body.application;
  assert.equal(first.file.originalName, "Uday Resume.pdf");
  assert.equal(first.file.mimeType, "application/pdf");
  assert.ok(storedFileExists(first.file.key));

  const download = await agentA.get(`/api/applications/${card._id}/resume-file`).buffer(true).parse((res, done) => {
    const chunks = [];
    res.on("data", (chunk) => chunks.push(chunk));
    res.on("end", () => done(null, Buffer.concat(chunks)));
  }).expect(200);
  assert.equal(download.headers["content-type"], "application/pdf");
  assert.deepEqual(download.body, pdf);

  // Someone else can't see or change it
  await agentB.get(`/api/applications/${card._id}/resume-file`).expect(404);
  await agentB.delete(`/api/applications/${card._id}/resume-file`).expect(404);

  // Editing the card keeps the file; a new upload replaces the old one
  const edited = (await agentA.patch(`/api/applications/${card._id}`).send({ status: "applied", jobDescription: "" }).expect(200)).body.application;
  assert.equal(edited.file.key, first.file.key);
  assert.equal(edited.jobDescription, "");
  const second = (await agentA.post(`/api/applications/${card._id}/resume-file`).attach("file", pdf, "v2.pdf").expect(200)).body.application;
  assert.ok(!storedFileExists(first.file.key), "the replaced file is deleted");

  const removed = (await agentA.delete(`/api/applications/${card._id}/resume-file`).expect(200)).body.application;
  assert.equal(removed.file, null);
  assert.ok(!storedFileExists(second.file.key));

  // Deleting the card deletes its file
  const third = (await agentA.post(`/api/applications/${card._id}/resume-file`).attach("file", pdf, "v3.pdf").expect(200)).body.application;
  await agentA.delete(`/api/applications/${card._id}`).expect(200);
  assert.ok(!storedFileExists(third.file.key));
});

test("within a column, the soonest upcoming interview comes first", () => {
  const { byNextInterview } = require("../services/sections/jobApplicationRules");
  const card = (id, interviewOn, movedAt) => ({ id, interviewOn, statusChangedAt: movedAt });
  const cards = [
    card("moved-last", null, "2026-12-20T00:00:00Z"),
    card("in-a-week", "2027-01-04", "2026-12-01T00:00:00Z"),
    card("passed", "2026-12-20", "2026-12-25T00:00:00Z"),
    card("today", "2026-12-28", "2026-11-01T00:00:00Z"),
    card("tomorrow", "2026-12-29", "2026-11-02T00:00:00Z")
  ];
  const order = (today) => [...cards].sort(byNextInterview(today)).map((item) => item.id);

  assert.deepEqual(order("2026-12-28"), ["today", "tomorrow", "in-a-week", "passed", "moved-last"]);
  // A day later, today's interview has passed and drops back by when it moved
  assert.deepEqual(order("2026-12-29"), ["tomorrow", "in-a-week", "passed", "moved-last", "today"]);
});
