const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";
process.env.OLLAMA_BASE_URL = "http://127.0.0.1:9";
process.env.AI_PROXY_URL = "";
process.env.DATA_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");

const fieldCrypto = require("../services/security/fieldCrypto");
const { encryptValue, decryptValue, isEncrypted, resetKeys } = fieldCrypto;
const { runAsUser, userDbName } = require("../utils/userDatabase");

let mongoServer;
let app;
let agent;
let userId;
const password = "a-long-test-password";
const A = "a".repeat(24);
const B = "b".repeat(24);

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  const createApp = require("../app");
  app = createApp({ sessionStore: new session.MemoryStore() });
  await request(app).post("/api/auth/register").send({ username: "vault_owner", email: "vault_owner@example.com", password, confirmPassword: password }).expect(201);
  agent = request.agent(app);
  await agent.post("/api/auth/login").send({ identifier: "vault_owner", password }).expect(200);
  userId = (await agent.get("/api/auth/me").expect(200)).body.user.id;
});

after(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

// The documents as MongoDB holds them, without Mongoose
const raw = (collection, filter = {}) =>
  mongoose.connection.client.db(userDbName(userId)).collection(collection).find(filter).toArray();

test("AES-256-GCM values: round trips, a new IV each time, bound to their user, and tamper-evident", () => {
  for (const value of ["Call me on 555-0100", { section: "skills", data: { name: "Go" } }, [1, "two"], 42, true]) {
    const sealed = encryptValue(A, value);
    assert.ok(isEncrypted(sealed) && /^enc1:[0-9a-f]{8}:[0-9a-f]+$/.test(sealed), "lowercase text, safe from trim and lowercase setters");
    assert.deepEqual(decryptValue(A, sealed), value);
  }
  assert.notEqual(encryptValue(A, "same"), encryptValue(A, "same"), "a fresh IV every time");

  const file = Buffer.from("%PDF-1.7 resume");
  const sealedFile = encryptValue(A, file);
  assert.ok(Buffer.isBuffer(sealedFile) && !sealedFile.includes("resume"));
  assert.deepEqual(decryptValue(A, sealedFile), file);

  // Empty values and data saved before encryption pass through
  for (const value of [null, undefined, ""]) assert.equal(encryptValue(A, value), value);
  assert.equal(encryptValue(A, ""), "");
  assert.equal(decryptValue(A, "saved before encryption"), "saved before encryption");

  // Another user's key can't open it, and a changed byte fails the check
  const sealed = encryptValue(A, "secret");
  assert.throws(() => decryptValue(B, sealed), { code: "DATA_DECRYPT_FAILED" });
  const flipped = sealed.slice(0, -1) + (sealed.endsWith("0") ? "1" : "0");
  assert.throws(() => decryptValue(A, flipped), { code: "DATA_DECRYPT_FAILED" });
});

test("rotating the master key: old values stay readable through DATA_ENCRYPTION_OLD_KEYS", () => {
  const first = process.env.DATA_ENCRYPTION_KEY;
  const sealed = encryptValue(A, "kept across keys");
  try {
    process.env.DATA_ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");
    resetKeys();
    assert.throws(() => decryptValue(A, sealed), /DATA_ENCRYPTION_OLD_KEYS/);
    process.env.DATA_ENCRYPTION_OLD_KEYS = first;
    resetKeys();
    assert.equal(decryptValue(A, sealed), "kept across keys");
    assert.ok(fieldCrypto.usesOldKey(sealed));
    assert.ok(!fieldCrypto.usesOldKey(encryptValue(A, "new")));
    assert.throws(() => fieldCrypto.parseKey("too-short", "KEY"), /32 bytes/);
  } finally {
    process.env.DATA_ENCRYPTION_KEY = first;
    delete process.env.DATA_ENCRYPTION_OLD_KEYS;
    resetKeys();
  }
});

test("contact details, job applications and the activity log are stored encrypted and read back plain", async () => {
  const created = await agent.post("/api/profile").send({ contact: {
    firstName: "Vera", lastName: "Quill", email: "Vera.Quill@Example.com", phoneNumber: "5550100",
    addressLine: "1 Main St", country: "United States", stateProvince: "Texas", city: "Dallas", postalCode: "75001",
    linkedinUrl: "https://linkedin.com/in/example"
  } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  await agent.patch("/api/profile/contact").send({ phoneNumber: "5550199" }).expect(200);
  await agent.patch("/api/profile/personal").send({ gender: "Female" }).expect(200);

  const profile = (await agent.get("/api/profile").expect(200)).body.profile;
  assert.equal(profile.contact.email, "vera.quill@example.com");
  assert.equal(profile.contact.phoneNumber, "5550199");
  assert.equal(profile.contact.city, "Dallas");
  assert.equal(profile.personal.gender, "Female");

  const [stored] = await raw("profiles");
  for (const field of ["email", "phoneNumber", "addressLine", "city", "postalCode", "country"]) {
    assert.ok(isEncrypted(stored.contact[field]), `contact.${field} is encrypted`);
  }
  assert.ok(isEncrypted(stored.personal.gender));
  assert.equal(stored.contact.firstName, "Vera", "names stay readable for the portfolio");
  assert.ok(!JSON.stringify(stored).includes("5550199"));

  const card = (await agent.post("/api/applications").send({
    company: "Hidden Corp", role: "Data Engineer", location: "Remote", notes: "Recruiter: Sam, 555-0123", jobDescription: "Build pipelines"
  }).expect(201)).body.application;
  assert.equal(card.company, "Hidden Corp", "the reply has plain values");
  await agent.patch(`/api/applications/${card._id}`).send({ notes: "Second call booked" }).expect(200);
  const list = (await agent.get("/api/applications").expect(200)).body.applications;
  assert.equal(list[0].notes, "Second call booked");
  assert.equal(list[0].status, "saved");

  const [job] = await raw("job_applications");
  for (const field of ["company", "role", "location", "notes", "jobDescription"]) assert.ok(isEncrypted(job[field]), `${field} is encrypted`);
  assert.equal(job.status, "saved", "the stage stays readable for the board");

  // The sign-in above was logged; its address and browser are encrypted
  const [entry] = await raw("activity_log", { action: "signed_in" });
  assert.ok(isEncrypted(entry.ip));
  assert.ok(entry.userAgent === "" || isEncrypted(entry.userAgent), "empty values stay empty");
  await agent.post("/api/account/unlock").send({ password, newPin: "4826" }).expect(200);
  const activity = (await agent.get("/api/account/activity?kind=auth").expect(200)).body.entries;
  assert.ok(activity.some((item) => item.action === "signed_in" && !isEncrypted(item.ip)), "the log reads back plain");
});

test("agent memory and knowledge docs: updates, lean reads and nested arrays", async () => {
  await agent.post("/api/memory/facts").send({ text: "Targeting staff roles in Austin" }).expect(201);
  const memory = (await agent.get("/api/memory").expect(200)).body.memory;
  assert.ok(JSON.stringify(memory).includes("Targeting staff roles in Austin"));
  const [storedMemory] = await raw("agent_memory");
  assert.ok(storedMemory.facts.length && storedMemory.facts.every((fact) => isEncrypted(fact.text) && isEncrypted(fact.key)));

  await agent.post("/api/knowledge/text").send({ title: "Salary notes", text: "My floor is 180k. ".repeat(40) }).expect(201);
  const docs = (await agent.get("/api/knowledge").expect(200)).body.documents;
  assert.equal(docs[0].title, "Salary notes");
  const [storedDoc] = await raw("knowledge_documents");
  assert.ok(isEncrypted(storedDoc.title));
  assert.ok(storedDoc.chunks.length && storedDoc.chunks.every((chunk) => isEncrypted(chunk.text)));
  assert.ok(!JSON.stringify(storedDoc).includes("180k"));
});

test("models: chat threads, drafts and match logs, including files, $push and positional updates", async () => {
  const ChatThread = require("../models/ChatThread");
  const Draft = require("../models/Draft");
  const ResumeMatchLog = require("../models/ResumeMatchLog");

  await runAsUser(userId, async () => {
    const thread = new ChatThread({ userId, messages: [{ role: "user", text: "My SSN ends 1234", choices: ["Yes", "No"], sources: [{ label: "Profile", detail: "phone" }], changeId: "c1" }], pending: { section: "education", missing: ["school"] } });
    await thread.save();
    assert.equal(thread.messages[0].text, "My SSN ends 1234", "the document keeps plain values after saving");
    assert.ok(!thread.isModified("messages"), "and isn't left marked as changed");

    thread.messages.push({ role: "assistant", text: "Noted privately" });
    await thread.save();
    await ChatThread.updateOne({ userId, "messages.changeId": "c1" }, { $set: { "messages.$.undone": true } });
    await ChatThread.updateOne({ userId }, { $push: { messages: { role: "user", text: "Pushed directly" } } });

    const lean = await ChatThread.findOne({ userId }).lean();
    assert.deepEqual(lean.messages.map((message) => message.text), ["My SSN ends 1234", "Noted privately", "Pushed directly"]);
    assert.deepEqual(lean.messages[0].choices, ["Yes", "No"]);
    assert.equal(lean.messages[0].sources[0].detail, "phone");
    assert.equal(lean.messages[0].undone, true);
    assert.deepEqual(lean.pending, { section: "education", missing: ["school"] });
    const hydrated = await ChatThread.findOne({ userId });
    assert.equal(hydrated.messages[2].text, "Pushed directly");

    await assert.rejects(ChatThread.findOne({ "messages.text": "My SSN ends 1234" }), /Can't filter on the encrypted field/);

    await Draft.create({ userId, section: "skills", data: { name: "Rust" }, sourceText: "add rust", notes: ["You already have Go"] });
    assert.deepEqual((await Draft.find({ userId, section: "skills" }).lean())[0].data, { name: "Rust" });

    const file = Buffer.from("%PDF-1.7 Vera Quill resume");
    const log = await ResumeMatchLog.create({ userId, fileName: "vera.pdf", fileType: "application/pdf", file, text: "Vera Quill, Dallas", jobDescription: "Data role", result: { match: { overall: 71 } }, overall: 71 });
    const back = await ResumeMatchLog.findOne({ _id: log._id }).select("+file +text").lean();
    assert.ok(Buffer.isBuffer(back.file));
    assert.deepEqual(back.file, file);
    assert.equal(back.text, "Vera Quill, Dallas");
    assert.deepEqual(back.result, { match: { overall: 71 } });
    assert.equal(back.overall, 71, "scores stay readable for sorting");
  });

  const [storedThread] = await raw("chat_threads");
  assert.ok(storedThread.messages.every((message) => isEncrypted(message.text)));
  assert.ok(storedThread.messages[0].choices.every(isEncrypted));
  assert.ok(isEncrypted(storedThread.pending));
  const [storedDraft] = await raw("drafts");
  assert.ok(isEncrypted(storedDraft.data) && isEncrypted(storedDraft.sourceText) && storedDraft.notes.every(isEncrypted));
  const [storedLog] = await raw("resume_match_logs");
  assert.ok(!Buffer.from(storedLog.file.buffer).includes("Vera"), "the uploaded file is encrypted");
  assert.ok(isEncrypted(storedLog.result) && isEncrypted(storedLog.jobDescription));
});

test("npm run encrypt-data encrypts data saved before encryption, and skips what's done", async () => {
  const { encryptUserData } = require("../services/security/encryptExisting");
  const db = mongoose.connection.client.db(userDbName(userId));
  await db.collection("intent_events").insertOne({ userId: new mongoose.Types.ObjectId(userId), text: "an old plain message", predicted: "qa" });
  await db.collection("profiles").updateOne({}, { $set: { "contact.county": "Dallas County" } });

  const counts = await encryptUserData(userId);
  assert.equal(counts.IntentEvent, 1);
  assert.equal(counts.Profile, 1);

  const [event] = await raw("intent_events");
  assert.ok(isEncrypted(event.text));
  assert.equal(event.predicted, "qa");
  const IntentEvent = require("../models/IntentEvent");
  assert.equal((await runAsUser(userId, () => IntentEvent.findOne({}).lean())).text, "an old plain message");

  assert.deepEqual(await encryptUserData(userId), {}, "a second run changes nothing");

  // It leaves updatedAt alone: that's how it tells a record the app saved
  // meanwhile, which it then skips until the next run
  const before = (await raw("profiles"))[0].updatedAt;
  await db.collection("profiles").updateOne({}, { $set: { "contact.county": "Collin County" } });
  assert.equal((await encryptUserData(userId)).Profile, 1);
  const [after] = await raw("profiles");
  assert.ok(isEncrypted(after.contact.county));
  assert.equal(after.updatedAt.getTime(), before.getTime());
});
