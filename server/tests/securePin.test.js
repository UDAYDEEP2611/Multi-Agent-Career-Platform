const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";
process.env.CLIENT_URL = "http://localhost:5173";

const { pinProblem } = require("../services/auth/pinRules");

const password = "a-long-test-password";
const PIN = "4826";
let mongoServer;
let app;
let outbox;

async function signedIn(username) {
  await request(app).post("/api/auth/register").send({ username, email: `${username}@example.com`, password, confirmPassword: password }).expect(201);
  const agent = request.agent(app);
  await agent.post("/api/auth/login").send({ identifier: username, password }).expect(200);
  return agent;
}

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  ({ outbox } = require("../services/mailer"));
  const createApp = require("../app");
  app = createApp({ sessionStore: new session.MemoryStore() });
});

after(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

const LOCKED = [["get", "/api/account/activity"], ["get", "/api/memory"], ["get", "/api/knowledge"], ["get", "/api/mcp"], ["post", "/api/mcp/tokens"], ["delete", "/api/memory"]];

test("PINs are 4 digits, not one digit repeated or a run", () => {
  for (const pin of ["4826", "0713", "1357", "9021"]) assert.equal(pinProblem(pin), null, pin);
  for (const [pin, reason] of [["123", /4 digits/], ["12345", /4 digits/], ["12a4", /4 digits/], [4826, /4 digits/], ["1111", /repeated/], ["1234", /run/], ["6789", /run/], ["9876", /run/]]) {
    assert.match(pinProblem(pin), reason, String(pin));
  }
});

test("the four pages stay locked until the password and a new PIN are given", async () => {
  const agent = await signedIn("pin_setter");
  for (const [method, path] of LOCKED) assert.equal((await agent[method](path).send({}).expect(423)).body.locked, true, path);

  const lock = (await agent.get("/api/account/lock").expect(200)).body;
  assert.equal(lock.hasPin, false);
  assert.deepEqual(lock.areas, ["activity", "memory", "knowledge", "mcp"]);
  assert.equal(lock.pinLength, 4);

  // The password comes first; a weak PIN isn't saved
  await agent.post("/api/account/unlock").send({ password: "wrong-password!!", newPin: PIN }).expect(401);
  assert.match((await agent.post("/api/account/unlock").send({ password, newPin: "1234" }).expect(400)).body.message, /run/);
  assert.equal((await agent.get("/api/account/lock").expect(200)).body.hasPin, false);

  await agent.post("/api/account/unlock").send({ password, newPin: PIN }).expect(200);
  assert.equal((await agent.get("/api/account/lock").expect(200)).body.hasPin, true);
  for (const [method, path] of LOCKED.filter(([method]) => method === "get")) await agent[method](path).expect(200);

  // Locking again closes all four; now the PIN is asked for
  await agent.post("/api/account/lock").expect(200);
  await agent.get("/api/mcp").expect(423);
  await agent.post("/api/account/unlock").send({ password }).expect(400);
  // A new PIN can't be slipped in once one exists
  await agent.post("/api/account/unlock").send({ password, newPin: "9021" }).expect(400);
  await agent.post("/api/account/unlock").send({ password, pin: PIN }).expect(200);
  await agent.get("/api/knowledge").expect(200);

  // Another session of the same account is still locked
  const other = request.agent(app);
  await other.post("/api/auth/login").send({ identifier: "pin_setter", password }).expect(200);
  await other.get("/api/memory").expect(423);
});

test("wrong PINs count down, then the PIN is refused for a while; the log records them", async () => {
  const agent = await signedIn("pin_guesser");
  await agent.post("/api/account/unlock").send({ password, newPin: PIN }).expect(200);
  await agent.post("/api/account/lock").expect(200);

  // (Each user also has 5 failed tries per 15 minutes on the lock screen, so few are used here)
  assert.match((await agent.post("/api/account/unlock").send({ password, pin: "0000" }).expect(401)).body.message, /4 tries left/);
  // The right PIN clears the count
  await agent.post("/api/account/unlock").send({ password, pin: PIN }).expect(200);
  await agent.post("/api/account/lock").expect(200);
  assert.match((await agent.post("/api/account/unlock").send({ password, pin: "0002" }).expect(401)).body.message, /4 tries left/);

  // Straight to the lock-out: the count is at 1, four more wrong ones lock it
  const User = require("../models/User");
  const { _id } = await User.findOne({ username: "pin_guesser" }).lean();
  await User.updateOne({ _id }, { $set: { pinFailures: 4 } });
  assert.match((await agent.post("/api/account/unlock").send({ password, pin: "0003" }).expect(429)).body.message, /Too many wrong PINs/);
  assert.ok((await agent.get("/api/account/lock").expect(200)).body.pinLockedMinutes > 0);

  // Even the right password and PIN wait (checked on a fresh session, past the rate limit)
  const fresh = request.agent(app);
  await fresh.post("/api/auth/login").send({ identifier: "pin_guesser", password }).expect(200);
  assert.match((await fresh.post("/api/account/unlock").send({ password, pin: PIN }).expect(429)).body.message, /Try again in/);

  // The sign-in log shows the PIN was set and the wrong ones
  await User.updateOne({ _id }, { $set: { pinLockedUntil: null } });
  await fresh.post("/api/account/unlock").send({ password, pin: PIN }).expect(200);
  const { entries } = (await fresh.get("/api/account/activity?kind=auth").expect(200)).body;
  const labels = entries.map((entry) => entry.label);
  assert.ok(labels.includes("Set a PIN for the locked pages"));
  assert.ok(labels.some((label) => /Wrong PIN/.test(label)));
});

test("changing the PIN takes the password and the current PIN", async () => {
  // No PIN yet: nothing to change
  const fresh = await signedIn("pin_changer_new");
  assert.match((await fresh.post("/api/account/pin").send({ password, pin: PIN, newPin: "9021" }).expect(400)).body.message, /no PIN yet/);

  const agent = await signedIn("pin_changer");
  await agent.post("/api/account/unlock").send({ password, newPin: PIN }).expect(200);

  await agent.post("/api/account/pin").send({ password: "wrong-password!!", pin: PIN, newPin: "9021" }).expect(401);
  await agent.post("/api/account/pin").send({ password, pin: "0000", newPin: "9021" }).expect(401);
  await agent.post("/api/account/pin").send({ password, pin: PIN, newPin: "5555" }).expect(400);
  await agent.post("/api/account/pin").send({ password, pin: PIN, newPin: PIN }).expect(400);
  await agent.post("/api/account/pin").send({ password, pin: PIN, newPin: "9021" }).expect(200);

  await agent.post("/api/account/lock").expect(200);
  await agent.post("/api/account/unlock").send({ password, pin: "9021" }).expect(200);
});

test("resetting the password by email clears a forgotten PIN", async () => {
  const agent = await signedIn("pin_forgetter");
  await agent.post("/api/account/unlock").send({ password, newPin: PIN }).expect(200);

  await request(app).post("/api/auth/forgot-password").send({ email: "pin_forgetter@example.com" }).expect(200);
  const mail = [...outbox].reverse().find((item) => item.to === "pin_forgetter@example.com");
  const token = mail.text.match(/token=([a-f0-9]{64})/)[1];
  const newPassword = "a-brand-new-password";
  await request(app).post("/api/auth/reset-password").send({ token, password: newPassword, confirmPassword: newPassword }).expect(200);

  const again = request.agent(app);
  await again.post("/api/auth/login").send({ identifier: "pin_forgetter", password: newPassword }).expect(200);
  assert.equal((await again.get("/api/account/lock").expect(200)).body.hasPin, false);
  await again.post("/api/account/unlock").send({ password: newPassword, newPin: "9021" }).expect(200);
});

test("a guest account's pages stay open: it has no password", async () => {
  const guest = request.agent(app);
  await guest.post("/api/auth/guest").send({}).expect(201);
  await guest.get("/api/memory").expect(200);
  await guest.get("/api/mcp").expect(200);
});
