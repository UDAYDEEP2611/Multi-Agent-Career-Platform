const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";

let mongoServer;
let app;
let agentA;
let agentB;

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());

  const createApp = require("../app");
  app = createApp({ enableTestAuth: true, sessionStore: new session.MemoryStore() });

  // Real accounts: the portfolio showcase reads the user's name
  agentA = request.agent(app);
  agentB = request.agent(app);
  for (const [agent, username] of [[agentA, "course_taker"], [agentB, "other_person"]]) {
    const password = "a-long-test-password";
    await agent.post("/api/auth/register").send({ username, email: `${username}@example.com`, password, confirmPassword: password }).expect(201);
    await agent.post("/api/auth/login").send({ identifier: username, password }).expect(200);
  }
});

after(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

test("courses and languages require sign-in", async () => {
  await request(app).get("/api/courses").expect(401);
  await request(app).get("/api/languages").expect(401);
});

test("courses are created, listed newest first, updated, validated and deleted", async () => {
  const created = await agentA.post("/api/courses").send({
    name: "  Machine   Learning ",
    provider: "Coursera",
    completedMonth: 3,
    completedYear: 2024,
    certificateUrl: "https://coursera.org/verify/ABC123",
    skills: ["Python", " python ", "Scikit-learn", ""],
    description: "Supervised learning, regularization and model evaluation."
  }).expect(201);
  const course = created.body.course;
  assert.equal(course.name, "Machine Learning");
  assert.deepEqual(course.skills, ["Python", "Scikit-learn"], "duplicates and blanks are dropped, the first spelling kept");

  await agentA.post("/api/courses").send({ name: "Docker Mastery", provider: "Udemy", completedYear: 2025 }).expect(201);
  await agentA.post("/api/courses").send({ name: "Undated workshop" }).expect(201);
  const list = (await agentA.get("/api/courses").expect(200)).body;
  assert.deepEqual(list.courses.map((item) => item.name), ["Docker Mastery", "Machine Learning", "Undated workshop"]);
  assert.equal(list.max, 50);

  // Each user sees only their own
  assert.equal((await agentB.get("/api/courses").expect(200)).body.courses.length, 0);
  await agentB.patch(`/api/courses/${course._id}`).send({ name: "Mine now" }).expect(404);

  const invalid = [
    [{}, /1–150/],
    [{ name: "x".repeat(151) }, /1–150/],
    [{ name: "A", completedMonth: 13, completedYear: 2024 }, /month/],
    [{ name: "A", completedMonth: 4 }, /year/],
    [{ name: "A", completedYear: 1800 }, /1900/],
    [{ name: "A", certificateUrl: "javascript:alert(1)" }, /http/],
    [{ name: "A", skills: "Python" }, /list/],
    [{ name: "A", skills: Array.from({ length: 16 }, (_, i) => `S${i}`) }, /15 skills/],
    [{ name: "A", description: "x".repeat(501) }, /500/],
    [{ name: "A", userId: "someone" }, /Unsupported field: userId/]
  ];
  for (const [body, message] of invalid) {
    const response = await agentA.post("/api/courses").send(body).expect(400);
    assert.match(response.body.message, message, JSON.stringify(body));
  }

  // PATCH keeps the fields it isn't sent
  const updated = (await agentA.patch(`/api/courses/${course._id}`).send({ provider: "DeepLearning.AI" }).expect(200)).body.course;
  assert.equal(updated.provider, "DeepLearning.AI");
  assert.equal(updated.completedYear, 2024);

  await agentA.delete(`/api/courses/${course._id}`).expect(200);
  await agentA.delete(`/api/courses/${course._id}`).expect(404);
  await agentA.delete("/api/courses/not-an-id").expect(400);
});

test("languages are unique per user, sorted strongest first, and validated", async () => {
  await agentA.post("/api/languages").send({ name: "Spanish", proficiency: "Intermediate", note: "DELE B1" }).expect(201);
  const english = (await agentA.post("/api/languages").send({ name: " English ", proficiency: "Native" }).expect(201)).body.language;
  await agentA.post("/api/languages").send({ name: "Telugu" }).expect(201);

  const duplicate = await agentA.post("/api/languages").send({ name: "english" }).expect(409);
  assert.match(duplicate.body.message, /already added/);
  await agentB.post("/api/languages").send({ name: "English" }).expect(201);

  const list = (await agentA.get("/api/languages").expect(200)).body;
  assert.deepEqual(list.languages.map((item) => `${item.name}:${item.proficiency}`), ["English:Native", "Telugu:Professional", "Spanish:Intermediate"]);
  assert.deepEqual(list.proficiencies, ["Native", "Fluent", "Professional", "Intermediate", "Basic"]);

  await agentA.post("/api/languages").send({ name: "French", proficiency: "Expert" }).expect(400);
  await agentA.post("/api/languages").send({ name: "" }).expect(400);
  await agentA.post("/api/languages").send({ name: "French", note: "x".repeat(121) }).expect(400);

  const updated = (await agentA.patch(`/api/languages/${english._id}`).send({ proficiency: "Fluent" }).expect(200)).body.language;
  assert.equal(updated.proficiency, "Fluent");
  await agentA.delete(`/api/languages/${english._id}`).expect(200);
});

test("they reach the portfolio and resumes, and follow Show in portfolio / Show in resume", async () => {
  const course = (await agentA.post("/api/courses").send({ name: "Kubernetes Fundamentals", provider: "Linux Foundation", completedMonth: 6, completedYear: 2025 }).expect(201)).body.course;
  const spanish = (await agentA.get("/api/languages").expect(200)).body.languages.find((item) => item.name === "Spanish");

  let showcase = (await agentA.get("/api/portfolio/showcase").expect(200)).body.portfolio;
  const shownCourse = showcase.courses.find((item) => item.title === "Kubernetes Fundamentals");
  assert.deepEqual({ subtitle: shownCourse.subtitle, date: shownCourse.date }, { subtitle: "Linux Foundation", date: { month: 6, year: 2025 } });
  assert.deepEqual(showcase.languages.find((item) => item.title === "Spanish"), { id: spanish._id, title: "Spanish", subtitle: "Intermediate", detail: "DELE B1" });

  // Hidden from resumes, still on the portfolio
  await agentA.patch(`/api/visibility/courses/${course._id}`).send({ showInResume: false }).expect(200);
  const resume = (await agentA.get("/api/portfolio/showcase?for=resume").expect(200)).body.portfolio;
  assert.ok(!resume.courses.some((item) => item.title === "Kubernetes Fundamentals"));
  showcase = (await agentA.get("/api/portfolio/showcase").expect(200)).body.portfolio;
  assert.ok(showcase.courses.some((item) => item.title === "Kubernetes Fundamentals"));

  // Counted on the home page
  const overview = (await agentA.get("/api/portfolio/overview").expect(200)).body;
  assert.ok(overview.sections.courses >= 1 && overview.sections.languages >= 1);

  // A resume can show them as optional sections
  const settings = (await agentA.patch("/api/resume-settings").send({ show: ["courses", "languages"] }).expect(200)).body.settings;
  assert.deepEqual(settings.extras, ["courses", "languages"]);
});

test("test scores: required title and score, an optional degree or job of your own, newest first", async () => {
  const school = (await agentA.post("/api/educations").send({ institution: "Example University", degree: "Master of Science", startYear: 2022 }).expect(201)).body.education;
  const othersSchool = (await agentB.post("/api/educations").send({ institution: "Other University", degree: "BSc", startYear: 2015 }).expect(201)).body.education;

  const gre = (await agentA.post("/api/test-scores").send({
    title: "  GRE   General Test ", score: "332/340", associatedKind: "education", associatedId: school._id,
    testMonth: 8, testYear: 2021, description: "Quant 170, Verbal 162."
  }).expect(201)).body.testScore;
  assert.equal(gre.title, "GRE General Test");
  await agentA.post("/api/test-scores").send({ title: "IELTS Academic", score: "8.0", testYear: 2023 }).expect(201);

  const list = (await agentA.get("/api/test-scores").expect(200)).body;
  assert.deepEqual(list.testScores.map((item) => item.title), ["IELTS Academic", "GRE General Test"]);
  assert.equal(list.max, 30);

  const invalid = [
    [{ score: "300" }, /Title/],
    [{ title: "x".repeat(256), score: "1" }, /Title/],
    [{ title: "SAT" }, /Score/],
    [{ title: "SAT", score: "x".repeat(21) }, /Score/],
    [{ title: "SAT", score: "1500", testMonth: 3 }, /year/],
    [{ title: "SAT", score: "1500", associatedKind: "education" }, /associate/i],
    [{ title: "SAT", score: "1500", associatedKind: "hobby", associatedId: school._id }, /degrees or jobs/],
    // Someone else's degree
    [{ title: "SAT", score: "1500", associatedKind: "education", associatedId: othersSchool._id }, /degrees or jobs/],
    [{ title: "SAT", score: "1500", description: "x".repeat(2001) }, /2,000/]
  ];
  for (const [body, message] of invalid) {
    assert.match((await agentA.post("/api/test-scores").send(body).expect(400)).body.message, message, JSON.stringify(body));
  }

  // Unlinking keeps the rest
  const unlinked = (await agentA.patch(`/api/test-scores/${gre._id}`).send({ associatedKind: null, associatedId: null }).expect(200)).body.testScore;
  assert.equal(unlinked.associatedKind, null);
  assert.equal(unlinked.score, "332/340");
  await agentA.patch(`/api/test-scores/${gre._id}`).send({ associatedKind: "education", associatedId: school._id }).expect(200);

  // On the portfolio, named with the degree
  const shown = (await agentA.get("/api/portfolio/showcase").expect(200)).body.portfolio.testScores.find((item) => item.title === "GRE General Test");
  assert.deepEqual({ subtitle: shown.subtitle, detail: shown.detail, date: shown.date }, { subtitle: "332/340", detail: "Master of Science, Example University", date: { month: 8, year: 2021 } });

  await agentB.delete(`/api/test-scores/${gre._id}`).expect(404);
  await agentA.delete(`/api/test-scores/${gre._id}`).expect(200);
});
