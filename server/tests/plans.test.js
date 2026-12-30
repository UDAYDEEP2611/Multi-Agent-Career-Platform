const { test, before, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";
process.env.OLLAMA_BASE_URL = "http://127.0.0.1:9";
delete process.env.BILLING_MODE;

const { runAsUser, userDbName } = require("../utils/userDatabase");
const { forgetUsage } = require("../services/billing/storageUsage");
const { compareLines, documentLines, groupKeyOf } = require("../services/billing/documents");
const { resultForPlan } = require("../services/billing/matchTiers");
const { buildAnalytics } = require("../services/billing/careerAnalytics");
const { classify } = require("../services/billing/storageGuard");
const plans = require("../services/billing/plans");

const password = "a-long-test-password";
const HOUR = 60 * 60 * 1000;
const resumeText = fs.readFileSync(path.join(__dirname, "fixtures", "halvik-resume.txt"));
const jobText = fs.readFileSync(path.join(__dirname, "fixtures", "halvik-job.txt"), "utf8").slice(0, 7900);

let mongoServer;
let app;
let agent;
let userId;
const envBefore = { ...process.env };

const users = () => mongoose.connection.db.collection("users");
const setPlan = (plan) => users().updateOne({ _id: new mongoose.Types.ObjectId(userId) }, {
  $set: { subscription: plan === "pro" ? { plan: "pro", source: "demo", status: "active", startedAt: new Date() } : { plan: "free", source: "none", status: "active", startedAt: null } }
});
const compare = () => agent.post("/api/resume/compare").field("jobDescription", jobText).attach("file", resumeText, "resume.txt");

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  app = require("../app")({ sessionStore: new session.MemoryStore() });
  await request(app).post("/api/auth/register").send({ username: "plan_owner", email: "plan_owner@example.com", password, confirmPassword: password }).expect(201);
  agent = request.agent(app);
  await agent.post("/api/auth/login").send({ identifier: "plan_owner", password }).expect(200);
  userId = String((await users().findOne({ username: "plan_owner" }))._id);
  await agent.post("/api/experiences").send({ jobTitle: "ML Engineer", organization: "Acme", startYear: 2021, currentlyWorking: true }).expect(201);
});

afterEach(async () => {
  for (const key of Object.keys(process.env)) if (!(key in envBefore)) delete process.env[key];
  Object.assign(process.env, envBefore);
  await setPlan("free");
  forgetUsage(userId);
});

after(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

test("new accounts start on Free: 8 MB storage, 24-hour retention, Pro features off", async () => {
  const { body } = await agent.get("/api/billing").expect(200);
  assert.equal(body.subscription.plan, "free");
  assert.equal(body.subscription.limits.storageBytes, 8 * 1024 * 1024);
  assert.equal(body.subscription.limits.retentionHours, 24);
  assert.equal(body.subscription.entitlements.careerAnalytics, false);
  const pro = body.plans.find((plan) => plan.id === "pro");
  assert.equal(pro.limits.storageMb, 15);
  assert.equal(pro.limits.retentionHours, 72);
  assert.ok(body.features.some((row) => row.status === "soon"), "unbuilt features say Coming soon");
  assert.ok(body.sections.length > 3);
});

test("storage is measured by BSON size, split into saved and temporary, by category", async () => {
  const { body: before } = await agent.get("/api/saved/storage").expect(200);
  assert.equal(before.storage.limitBytes, 8 * 1024 * 1024);
  assert.ok(before.storage.usedBytes > 0);
  assert.ok(before.storage.categories.some((row) => row.id === "career" && row.records === 1));
  assert.equal(before.storage.level, "ok");

  await agent.post("/api/projects").send({ title: "Fraud model", description: "x".repeat(1500) }).expect(201);
  forgetUsage(userId);
  const { body: after } = await agent.get("/api/saved/storage").expect(200);
  assert.ok(after.storage.usedBytes - before.storage.usedBytes >= 1500, "the new record's bytes are counted");

  // The activity log is the app's own record and isn't counted
  const db = mongoose.connection.client.db(userDbName(userId));
  assert.ok(await db.collection("activity_log").countDocuments() > 0);
  assert.equal(after.storage.categories.some((row) => row.id === "other"), false);
});

test("a full Free quota refuses new data but still allows reading, small edits, export and delete", async () => {
  const project = (await agent.post("/api/projects").send({ title: "Keep me" }).expect(201)).body.project;
  forgetUsage(userId);
  const used = (await agent.get("/api/saved/storage").expect(200)).body.storage.usedBytes;
  process.env.PLAN_FREE_STORAGE_MB = String(used / (1024 * 1024));
  forgetUsage(userId);

  const refused = await agent.post("/api/projects").send({ title: "One more" }).expect(413);
  assert.equal(refused.body.code, "STORAGE_FULL");
  assert.equal(refused.body.storage.overQuota, true);
  assert.equal(refused.body.storage.level, "full");
  await agent.post("/api/chat/message").send({ text: "add a skill: Rust" }).expect(413);
  await agent.patch(`/api/projects/${project._id}`).send({ description: "y".repeat(3000) }).expect(413);

  await agent.get("/api/projects").expect(200);
  await agent.patch(`/api/projects/${project._id}`).send({ title: "Kept" }).expect(200);
  await agent.delete(`/api/projects/${project._id}`).expect(200);

  // Upgrading to Pro's 15 MB makes room again
  await setPlan("pro");
  await agent.post("/api/projects").send({ title: "On Pro" }).expect(201);
});

test("requests sent at the same time can't overfill the quota together", async () => {
  forgetUsage(userId);
  const used = (await agent.get("/api/saved/storage").expect(200)).body.storage.usedBytes;
  // Room for one 12 KB application, not two
  process.env.PLAN_FREE_STORAGE_MB = String((used + 20 * 1024) / (1024 * 1024));
  forgetUsage(userId);
  const send = () => agent.post("/api/applications").send({ company: "Globex", role: "Engineer", jobDescription: "z".repeat(12 * 1024) });
  const replies = await Promise.all([send(), send(), send(), send()]);
  const statuses = replies.map((reply) => reply.status).sort();
  assert.equal(statuses.filter((status) => status === 201).length, 1, statuses.join(","));
  assert.ok(statuses.filter((status) => status === 413).length === 3);
});

test("Free results last 24 hours; saving keeps them, once, if there's room", async () => {
  const { body } = await compare().expect(200);
  const created = Date.now();
  assert.ok(Math.abs(new Date(body.expiresAt) - created - 24 * HOUR) < 5000);
  assert.equal(body.saved, false);

  const { body: list } = await agent.get("/api/saved").expect(200);
  const item = list.items.find((entry) => entry.id === body.logId);
  assert.equal(item.kind, "match-report");
  assert.equal(item.saved, false);
  assert.ok(item.bytes > 1000);
  assert.ok(list.storage.temporary.usedBytes >= item.bytes);

  // No room: refused, and it stays temporary
  forgetUsage(userId);
  const used = (await agent.get("/api/saved/storage").expect(200)).body.storage.usedBytes;
  process.env.PLAN_FREE_STORAGE_MB = String((used + 100) / (1024 * 1024));
  const full = await agent.post(`/api/saved/match-report/${body.logId}`).expect(413);
  assert.equal(full.body.code, "STORAGE_FULL");
  delete process.env.PLAN_FREE_STORAGE_MB;

  const saved = await agent.post(`/api/saved/match-report/${body.logId}`).expect(200);
  assert.equal(saved.body.item.saved, true);
  assert.equal(saved.body.item.expiresAt, null);
  assert.ok(saved.body.storage.usedBytes >= used + item.bytes * 0.9);
  const again = await agent.post(`/api/saved/match-report/${body.logId}`).expect(200);
  assert.equal(again.body.alreadySaved, true);

  const log = await agent.get(`/api/resume/match-logs/${body.logId}`).expect(200);
  assert.equal(log.body.log.saved, true);

  const exported = await agent.get(`/api/saved/match-report/${body.logId}/export`).expect(200);
  assert.match(exported.headers["content-disposition"], /attachment; filename=".+\.json"/);
  assert.equal(JSON.parse(exported.text).type, "Job match report");
  await agent.delete(`/api/saved/match-report/${body.logId}`).expect(200);
  await agent.get(`/api/resume/match-logs/${body.logId}`).expect(404);
});

test("expired results disappear; upgrading extends unsaved ones to 72 hours, downgrading never shortens them", async () => {
  const first = (await compare().expect(200)).body;
  const db = mongoose.connection.client.db(userDbName(userId));
  const logs = db.collection("resume_match_logs");
  await logs.updateOne({ _id: new mongoose.Types.ObjectId(first.logId) }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  await agent.get(`/api/resume/match-logs/${first.logId}`).expect(404);
  assert.equal((await agent.get("/api/saved").expect(200)).body.items.some((item) => item.id === first.logId), false);

  const second = (await compare().expect(200)).body;
  const upgrade = await agent.post("/api/billing/demo/pro").expect(200);
  assert.ok(upgrade.body.change.extended >= 1);
  const extended = await logs.findOne({ _id: new mongoose.Types.ObjectId(second.logId) });
  assert.ok(Math.abs(extended.expiresAt - extended.createdAt - 72 * HOUR) < 1000);

  const third = (await compare().expect(200)).body;
  assert.ok(Math.abs(new Date(third.expiresAt) - Date.now() - 72 * HOUR) < 5000);

  const downgrade = await agent.post("/api/billing/demo/free").expect(200);
  assert.equal(downgrade.body.subscription.plan, "free");
  const kept = await logs.findOne({ _id: new mongoose.Types.ObjectId(second.logId) });
  assert.equal(kept.expiresAt.getTime(), extended.expiresAt.getTime(), "a downgrade leaves existing results their time");
  const fourth = (await compare().expect(200)).body;
  assert.ok(Math.abs(new Date(fourth.expiresAt) - Date.now() - 24 * HOUR) < 5000, "new results get Free's 24 hours");
  for (const id of [second.logId, third.logId, fourth.logId]) await agent.delete(`/api/resume/match-logs/${id}`).expect(200);
});

test("the temporary space has its own limit, so it can't stand in for saved storage", async () => {
  process.env.PLAN_FREE_TEMPORARY_ITEMS = "1";
  const kept = (await compare().expect(200)).body;
  forgetUsage(userId);
  const refused = await compare().expect(413);
  assert.equal(refused.body.code, "TEMPORARY_FULL");
  await agent.delete(`/api/resume/match-logs/${kept.logId}`).expect(200);
});

test("Free sees the standard match; Pro sees the evidence, rewrites and every recommendation", async () => {
  const free = (await compare().expect(200)).body;
  assert.ok(free.limited);
  assert.ok(Object.values(free.match.categories).every((category) => category.locked && !category.items));
  assert.ok(free.recommendations.length <= 3);
  assert.deepEqual(free.rewrites.suggestions, []);
  assert.ok(Array.isArray(free.match.findings.confirmable));

  // Asking for the full result as Free changes nothing
  const asked = await agent.get(`/api/resume/match-logs/${free.logId}?plan=pro`).set("X-Plan", "pro").expect(200);
  assert.ok(asked.body.log.result.limited);

  // The same report after upgrading shows the detail (it was always stored)
  await setPlan("pro");
  const pro = await agent.get(`/api/resume/match-logs/${free.logId}`).expect(200);
  assert.equal(pro.body.log.result.limited, undefined);
  assert.ok(Object.values(pro.body.log.result.match.categories).some((category) => Array.isArray(category.items)));
  await agent.delete(`/api/resume/match-logs/${free.logId}`).expect(200);
});

test("Pro-only features are refused on Free by the server, whatever the request says", async () => {
  const pro = { "X-Plan": "pro" };
  const analytics = await agent.get("/api/analytics").set(pro).expect(403);
  assert.equal(analytics.body.code, "PRO_REQUIRED");
  assert.equal(analytics.body.entitlement, "careerAnalytics");
  await agent.get("/api/documents/versions").expect(403);
  const design = await agent.post("/api/custom-designs").send({ baseId: "slate", changes: { accent: "#123456" }, plan: "pro" }).expect(403);
  assert.equal(design.body.entitlement, "advancedCustomization");
  const accent = await agent.patch("/api/resume-settings").send({ designId: "ivy", accent: "#123456" }).expect(403);
  assert.equal(accent.body.code, "PRO_REQUIRED");
  await agent.patch("/api/resume-settings").send({ designId: "onyx", show: ["interests"] }).expect(403);
  // Basic customization stays on Free
  await agent.patch("/api/resume-settings").send({ show: ["interests"] }).expect(200);
  await agent.patch("/api/resume-settings").send({ designId: "ivy", accent: "" }).expect(200);

  // A premium design can't be exported on Free, named or marked in the page
  const page = { kind: "portfolio", fileName: "P", css: "", html: "<main>Hi</main>" };
  const named = await agent.post("/api/exports/pdf").send({ ...page, template: { kind: "portfolio", id: "aurora" } }).expect(403);
  assert.equal(named.body.entitlement, "premiumTemplates");
  await agent.post("/api/exports/pdf").send({ ...page, html: "<main data-uuv-design=\"portfolio:aurora\">Hi</main>" }).expect(403);

  // Only the billing endpoint changes the plan
  await agent.patch("/api/profile").send({ subscription: { plan: "pro", source: "stripe" } });
  assert.equal((await users().findOne({ _id: new mongoose.Types.ObjectId(userId) })).subscription.plan, "free");

  await setPlan("pro");
  await agent.get("/api/analytics").expect(200);
  await agent.get("/api/documents/versions").expect(200);
  await agent.post("/api/custom-designs").send({ baseId: "slate", changes: { accent: "#123456" } }).expect(201);
});

test("a demo Pro stops counting once live billing is on", async () => {
  await setPlan("pro");
  process.env.BILLING_MODE = "live";
  await agent.get("/api/analytics").expect(403);
  await agent.post("/api/billing/demo/pro").expect(403);
});

test("cover letters are kept as documents; saved versions are compared and restored on Pro", async () => {
  const write = (extra = {}) => agent.post("/api/cover-letter").send({ jobDescription: jobText, company: "Halvik", jobTitle: "AI/ML Engineer", useAi: false, ...extra }).expect(200);
  const first = (await write()).body;
  assert.ok(first.document.id);
  assert.equal(first.document.saved, false);
  assert.ok(Math.abs(new Date(first.document.expiresAt) - Date.now() - 24 * HOUR) < 5000);

  const saved = await agent.post(`/api/saved/document/${first.document.id}`).send({ content: { ...first, letter: { ...first.letter, closing: "Best regards," } } }).expect(200);
  assert.equal(saved.body.document.saved, true);

  // Saving changed content again makes a new version; the same content doesn't
  const edited = { ...first, letter: { ...first.letter, paragraphs: ["A new opening line.", ...first.letter.paragraphs.slice(1)] } };
  const v2 = await agent.post(`/api/saved/document/${first.document.id}`).send({ content: edited }).expect(200);
  assert.equal(v2.body.newVersion, true);
  const same = await agent.post(`/api/saved/document/${first.document.id}`).send({ content: edited }).expect(200);
  assert.equal(same.body.duplicateOf, v2.body.item.id);

  // A new build of the same content for the same job is merged into the saved one
  const rebuilt = (await write()).body;
  const merged = await agent.post(`/api/saved/document/${rebuilt.document.id}`).send({ content: edited }).expect(200);
  assert.equal(merged.body.duplicateOf, v2.body.item.id);

  await agent.get("/api/documents/versions?kind=cover-letter").expect(403);
  await setPlan("pro");
  const { body: versions } = await agent.get("/api/documents/versions?kind=cover-letter").expect(200);
  assert.equal(versions.groups.length, 1);
  assert.equal(versions.groups[0].versions.length, 2);
  const [newer, older] = versions.groups[0].versions;
  const diff = await agent.get(`/api/documents/${newer.id}/compare/${older.id}`).expect(200);
  assert.ok(diff.body.added >= 1 && diff.body.removed >= 1);
  assert.equal(diff.body.before.id, older.id);
  const restored = await agent.post(`/api/documents/${older.id}/restore`).expect(200);
  assert.equal(restored.body.content.letter.closing, "Best regards,");
  const named = await agent.patch(`/api/documents/${newer.id}`).send({ label: "Shorter opening" }).expect(200);
  assert.equal(named.body.document.label, "Shorter opening");
});

test("Pro's interview practice adds a breakdown and one adaptive follow-up", async () => {
  const InterviewPrep = require("../models/InterviewPrep");
  const question = { id: "q1", topic: "Behavioral", kind: "behavioral", question: "Tell me about a hard bug.", answerPoints: ["Describe the bug and its impact", "Explain how you found the cause", "Share the measurable result"], sources: [], attempts: [] };
  const prep = await runAsUser(userId, () => InterviewPrep.create({ userId, title: "Practice", questions: [question], expiresAt: new Date(Date.now() + HOUR) }));
  const answer = { questionId: "q1", answer: "At my last job the team had a memory leak. I found it with a heap profiler and fixed the cache.", useAi: false };

  const free = await agent.post(`/api/career-prep/interview/${prep._id}/answer`).send(answer).expect(200);
  assert.equal(free.body.followUp, null);
  assert.equal(free.body.feedback.detail, undefined);

  await setPlan("pro");
  const pro = await agent.post(`/api/career-prep/interview/${prep._id}/answer`).send(answer).expect(200);
  assert.ok(pro.body.feedback.detail.some((row) => row.id === "structure"));
  assert.equal(pro.body.followUp.followUpOf, "q1");
  const again = await agent.post(`/api/career-prep/interview/${prep._id}/answer`).send(answer).expect(200);
  assert.equal(again.body.followUp, null, "one follow-up per question");
  const { body } = await agent.get(`/api/career-prep/interview/${prep._id}`).expect(200);
  assert.deepEqual(body.prep.questions.map((item) => item.id), ["q1", "q1-follow"]);
  assert.equal(body.prep.saved, false);

  const analytics = (await agent.get("/api/analytics").expect(200)).body.analytics;
  assert.equal(analytics.interview.answered, 3);
});

test("the daily Udovra allowance is counted atomically, even for requests sent at once", async () => {
  process.env.UDOVRA_METER = "on";
  process.env.PLAN_FREE_UDOVRA_DAILY = "2";
  const ask = () => agent.post("/api/career-prep/ask").send({});
  const replies = await Promise.all([ask(), ask(), ask(), ask(), ask()]);
  const limited = replies.filter((reply) => reply.status === 429);
  assert.equal(limited.length, 3, replies.map((reply) => reply.status).join(","));
  assert.equal(limited[0].body.code, "UDOVRA_DAILY_LIMIT");
  const { body } = await agent.get("/api/saved/storage").expect(200);
  assert.equal(body.udovra.used, 2);
  assert.equal(body.udovra.remaining, 0);
});

test("the plan rules on their own", () => {
  assert.equal(classify("GET", "/api/projects"), "free");
  assert.equal(classify("POST", "/api/projects"), "persistent");
  assert.equal(classify("POST", "/api/resume/compare"), "temporary");
  assert.equal(classify("POST", "/api/saved/document/abc"), "free");
  assert.equal(plans.isPremiumTemplate("portfolio", "aurora"), true);
  assert.equal(plans.isPremiumTemplate("portfolio", "mono"), false);
  assert.equal(plans.limitsFor({ plan: "pro", source: "demo" }, "live").storageBytes, 8 * 1024 * 1024);

  const lines = compareLines(["a", "b", "c"], ["a", "c", "d"]);
  assert.deepEqual(lines.lines.map((line) => line.type), ["same", "removed", "same", "added"]);
  assert.deepEqual(documentLines("cover-letter", { letter: { greeting: "Dear team,", paragraphs: ["One.", "Two."] }, match: { gaps: ["x"] } }), ["Dear team,", "One.", "Two."]);
  assert.equal(groupKeyOf("u", "resume", {}), "");
  assert.equal(groupKeyOf("u", "resume", { title: "Engineer" }), groupKeyOf("u", "resume", { title: " engineer " }));
  assert.notEqual(groupKeyOf("u", "resume", { title: "Engineer" }), groupKeyOf("v", "resume", { title: "Engineer" }));

  const full = { match: { categories: { required: { key: "required", label: "Required", weight: 0.5, score: 80, items: [1] } }, findings: { confirmable: [], direct: [1] } }, rewrites: { suggestions: [1, 2] }, recommendations: [1, 2, 3, 4, 5] };
  const limited = resultForPlan(full, false);
  assert.equal(limited.match.categories.required.items, undefined);
  assert.deepEqual(limited.limited, { evidence: true, rewrites: 2, recommendations: 2 });
  assert.equal(resultForPlan(full, true), full);

  const analytics = buildAnalytics({
    applications: [{ status: "applied", createdAt: new Date() }, { status: "interview", createdAt: new Date() }, { status: "rejected", createdAt: new Date() }, { status: "saved", createdAt: new Date() }],
    reports: [60, 62, 70, 75].map((overall, index) => ({ overall, atsScore: 80, createdAt: new Date(Date.now() - (4 - index) * HOUR) }))
  });
  assert.equal(analytics.applications.sent, 3);
  assert.equal(analytics.applications.interviewRate, 33);
  assert.equal(analytics.match.change, 12);
  assert.ok(analytics.insights.some((note) => /up 12 points/.test(note.text)));
});
