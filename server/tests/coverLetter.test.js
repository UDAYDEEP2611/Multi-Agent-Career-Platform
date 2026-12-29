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

const { writeCoverLetter, parseLetterRequest, letterRejection, LENGTHS } = require("../services/resume/coverLetter");

const password = "a-long-test-password";
let mongoServer;
let app;
let agent;

const JOB = `Senior Data Engineer at Globex
Requirements:
- 3+ years of experience building data pipelines with Spark
- Strong Python skills
- Experience with Airflow orchestration
- Experience with Snowflake`;

// A portfolio, as gatherResumeData gives it
const source = () => ({
  contact: { name: "Test User", email: "t@example.com", phone: "555-0100", location: "Austin, TX" },
  summary: "Data engineer building pipelines.",
  experiences: [{
    id: "a".repeat(24), title: "Data Engineer", organization: "Example Co", location: "",
    start: { month: 1, year: 2021 }, end: null, current: true, summary: "", highlights: "",
    bullets: ["Built Spark pipelines that process 2 TB of events a day", "Reduced nightly load time by 40% with Airflow scheduling", "Wrote Python services for data quality checks"],
    skills: ["Spark", "Airflow"]
  }],
  educations: [],
  projects: [],
  skills: [{ id: "b".repeat(24), name: "Python", skillType: "technical" }, { id: "c".repeat(24), name: "SQL", skillType: "technical" }]
});

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  const createApp = require("../app");
  app = createApp({ sessionStore: new session.MemoryStore() });

  await request(app).post("/api/auth/register").send({
    username: "letter_writer", email: "letter_writer@example.com", password, confirmPassword: password
  }).expect(201);
  agent = request.agent(app);
  await agent.post("/api/auth/login").send({ identifier: "letter_writer", password }).expect(200);

  const job = await agent.post("/api/experiences").send({
    jobTitle: "Data Engineer", organization: "Example Co", startYear: 2021, currentlyWorking: true
  }).expect(201);
  const id = job.body.experience._id;
  await agent.post(`/api/experiences/${id}/tasks`).send({ description: "Built Spark pipelines that process 2 TB of events a day" }).expect(201);
  await agent.post(`/api/experiences/${id}/tasks`).send({ description: "Reduced nightly load time by 40% with Airflow scheduling" }).expect(201);
  await agent.post("/api/skills").send({ name: "Python" }).expect(201);
});

after(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

test("requests are checked: a real job description, a known length", () => {
  assert.match(parseLetterRequest({ jobDescription: "too short" }).error, /at least 50/);
  assert.match(parseLetterRequest({ jobDescription: "x".repeat(8001) }).error, /8,000/);
  const parsed = parseLetterRequest({ jobDescription: JOB, length: "huge", company: "  Globex   Corp ", useAi: false });
  assert.equal(parsed.length, "medium");
  assert.equal(parsed.company, "Globex Corp");
  assert.equal(parsed.useAi, false);
});

test("without the AI, the letter is built from the bullets the match backs, at each length", async () => {
  for (const length of Object.keys(LENGTHS)) {
    const result = await writeCoverLetter({ source: source(), request: parseLetterRequest({ jobDescription: JOB, length }) });
    assert.equal(result.aiUsed, false);
    assert.equal(result.job.company, "Globex");
    assert.equal(result.job.jobTitle, "Senior Data Engineer");
    assert.equal(result.letter.greeting, "Dear Globex Hiring Team,");
    assert.equal(result.letter.signature, "Test User");
    assert.ok(result.letter.paragraphs.length >= 3 && result.letter.paragraphs.length <= LENGTHS[length].paragraphs);
    const text = result.letter.paragraphs.join(" ");
    assert.match(text, /process 2 TB of events a day/);
    assert.ok(result.match.used.some((item) => item.requirement === "Spark"));
    assert.deepEqual(result.match.gaps, ["Snowflake"]);
    // Snowflake isn't in the portfolio, so the letter doesn't claim it
    assert.doesNotMatch(text, /Snowflake/);
  }
});

test("the AI's letter is used when it passes the checks, and a made-up one is not", async () => {
  const good = [
    "I'm applying for the Senior Data Engineer role at Globex. I work as a data engineer at Example Co, building the kind of pipelines this team runs. Most of my days go into making data arrive on time, complete and easy for analysts to trust.",
    "At Example Co I built Spark pipelines that process 2 TB of events a day, and I reduced nightly load time by 40% by moving our batch work to Airflow scheduling. Both are the core of what this role describes, from ingestion through to reliable daily delivery.",
    "I also wrote Python services for data quality checks, so problems in the data surface before anyone downstream depends on it. That habit of building checks into the pipeline itself is something I'd bring to Globex from the first week.",
    "I'd welcome a conversation about how this experience fits your team's plans for its data platform. Thank you for taking the time to read my letter and consider my application. I'm happy to walk through any of the pipelines above in more detail, including the tradeoffs I made along the way and what I would do differently next time."
  ];
  const calls = [];
  // The match asks the model too; only the letter's call gets paragraphs
  const llm = { invokeJson: async (system, payload) => { calls.push(payload); return { paragraphs: good }; } };
  const result = await writeCoverLetter({ source: source(), request: parseLetterRequest({ jobDescription: JOB, length: "medium" }), llm });
  assert.equal(result.aiUsed, true);
  assert.deepEqual(result.letter.paragraphs, good);
  const letterCall = calls.find((payload) => payload.paragraphCount);
  assert.equal(letterCall.paragraphCount, 4);
  assert.ok(letterCall.points.every((point) => point.evidence && point.from));

  // A tool the portfolio doesn't show, twice: the rules write it instead
  const invented = good.map((text, index) => (index === 1 ? `${text} I also ran Snowflake for 3 years.` : text));
  const rejecting = { invokeJson: async () => ({ paragraphs: invented }) };
  const fallback = await writeCoverLetter({ source: source(), request: parseLetterRequest({ jobDescription: JOB, length: "medium" }), llm: rejecting });
  assert.equal(fallback.aiUsed, false);
  assert.ok(fallback.notes.some((note) => /by rules/.test(note)));
  assert.doesNotMatch(fallback.letter.paragraphs.join(" "), /Snowflake/);
});

test("drafts are rejected for invented numbers, generic phrases, greetings and the wrong length", () => {
  const spec = LENGTHS.short;
  const allowedText = "Built Spark pipelines that process 2 TB of events a day. Python.";
  const checks = { allowedText, spec, jobText: JOB, missingText: "Snowflake" };
  const filler = "I build data pipelines in Spark and Python for analytics teams who need reliable daily data. ".repeat(3).trim();
  const ok = [filler, filler, filler];
  assert.equal(letterRejection(ok, checks), null);
  assert.match(letterRejection([...ok.slice(0, 2), `${filler} I cut costs by 65%.`], checks), /number/);
  assert.match(letterRejection([`${filler} I'm passionate about data.`, filler, filler], checks), /generic/);
  assert.match(letterRejection([`Dear team, ${filler}`, filler, filler], checks), /greeting/);
  assert.match(letterRejection(["Too short."], checks), /paragraphs|words/);
  assert.match(letterRejection([], checks), /empty/);
  // The job's own words are fine; a requirement the portfolio lacks is not
  assert.match(letterRejection([`${filler} I use Snowflake.`, filler, filler], checks), /Snowflake/);
  assert.match(letterRejection([`${filler} I use Kubernetes.`, filler, filler], checks), /Kubernetes/);
});

test("POST /api/cover-letter writes a letter from the signed-in user's portfolio", async () => {
  await request(app).post("/api/cover-letter").send({ jobDescription: JOB }).expect(401);
  await agent.post("/api/cover-letter").send({ jobDescription: "short" }).expect(400);

  const { body } = await agent.post("/api/cover-letter").send({ jobDescription: JOB, length: "short", hiringManager: "Ms. Rivera" }).expect(200);
  assert.equal(body.aiUsed, false);
  assert.equal(body.ai.available, false);
  assert.equal(body.letter.greeting, "Dear Ms. Rivera,");
  assert.deepEqual(body.letter.recipient, ["Ms. Rivera", "Globex"]);
  assert.match(body.letter.paragraphs.join(" "), /2 TB of events a day/);

  // Writing a letter isn't a change to the portfolio
  await agent.post("/api/account/unlock").send({ password, newPin: "4826" }).expect(200);
  const activity = (await agent.get("/api/account/activity").expect(200)).body;
  const entries = JSON.stringify(activity);
  assert.doesNotMatch(entries, /cover-letter|cover letter/i);
});
