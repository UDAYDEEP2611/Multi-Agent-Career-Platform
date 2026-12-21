const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";
process.env.MAX_USERS = "1";
process.env.MAX_GUESTS = "2";

const password = "a-long-test-password";

let mongoServer;
let app;
let User;

// Each test starts at most a few: the guest route allows 5 per IP address
const startGuest = async () => {
  const agent = request.agent(app);
  const response = await agent.post("/api/auth/guest");
  return { agent, response };
};

const databaseNames = async () =>
  (await mongoose.connection.db.admin().listDatabases({ nameOnly: true })).databases.map((db) => db.name);

const hasDatabase = async (userId) => (await databaseNames()).includes(`user_db_${userId}`);

const expire = (userId) => User.updateOne({ _id: userId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());

  User = require("../models/User");
  const createApp = require("../app");
  app = createApp({ sessionStore: new session.MemoryStore() });

  // The one regular place is taken: guests don't count towards it
  await request(app).post("/api/auth/register").send({
    username: "owner", email: "owner@example.com", password, confirmPassword: password
  }).expect(201);
});

after(async () => {
  delete process.env.MAX_USERS;
  delete process.env.MAX_GUESTS;
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

test("guest accounts: temporary, limited, deleted when their time is up or on sign-out, and can be kept", async () => {
  // A guest starts signed in, with its own database
  const first = await startGuest();
  assert.equal(first.response.status, 201);
  assert.equal(first.response.body.user.isGuest, true);
  assert.match(first.response.body.user.username, /^guest_[a-f0-9]{8}$/);
  const hoursLeft = (Date.parse(first.response.body.user.expiresAt) - Date.now()) / 3600000;
  assert.ok(hoursLeft > 23.9 && hoursLeft <= 24);

  const me = await first.agent.get("/api/auth/me").expect(200);
  assert.equal(me.body.user.isGuest, true);
  await first.agent.post("/api/interests").send({ name: "Chess", category: "Sports & Fitness" }).expect(201);
  const firstId = me.body.user.id;
  assert.equal(await hasDatabase(firstId), true);

  // Guests can't sign in with a password, and their log is open without one
  await request(app).post("/api/auth/login").send({ identifier: me.body.user.username, password }).expect(401);
  const lock = await first.agent.get("/api/account/lock").expect(200);
  assert.equal(lock.body.unlocked, true);
  await first.agent.get("/api/account/activity").expect(200);

  // At most MAX_GUESTS at once
  const second = await startGuest();
  assert.equal(second.response.status, 201);
  const full = await startGuest();
  assert.equal(full.response.status, 403);
  assert.match(full.response.body.message, /All 2 guest accounts are in use/);

  // Time's up: the next request ends it and deletes everything
  await expire(firstId);
  const ended = await first.agent.get("/api/interests").expect(401);
  assert.match(ended.body.message, /guest account has ended/);
  assert.equal(await User.exists({ _id: firstId }), null);
  assert.equal(await hasDatabase(firstId), false);

  // Signing out deletes a guest straight away
  const secondId = second.response.body.user.id;
  await second.agent.post("/api/auth/logout").expect(200);
  assert.equal(await User.exists({ _id: secondId }), null);
  assert.equal(await hasDatabase(secondId), false);

  // Keeping it: refused while the regular accounts are full
  const kept = await startGuest();
  assert.equal(kept.response.status, 201);
  await kept.agent.post("/api/interests").send({ name: "Hiking", category: "Sports & Fitness" }).expect(201);
  const details = { username: "kept_user", email: "kept@example.com", password, confirmPassword: password };
  const refused = await kept.agent.post("/api/auth/guest/keep").send(details).expect(403);
  assert.match(refused.body.message, /limited to 1 accounts/);

  await kept.agent.post("/api/auth/guest/keep").send({ ...details, username: "owner" }).expect(409);
  await kept.agent.post("/api/auth/guest/keep").send({ ...details, username: "guest_mine" }).expect(400);

  process.env.MAX_USERS = "2";
  const saved = await kept.agent.post("/api/auth/guest/keep").send(details).expect(200);
  assert.equal(saved.body.user.isGuest, false);
  const keptMe = await kept.agent.get("/api/auth/me").expect(200);
  assert.equal(keptMe.body.user.isGuest, false);
  assert.equal(keptMe.body.user.expiresAt, null);

  // A regular account now: it signs in with its password and keeps its data
  const again = request.agent(app);
  await again.post("/api/auth/login").send({ identifier: "kept@example.com", password }).expect(200);
  const interests = await again.get("/api/interests").expect(200);
  assert.deepEqual(interests.body.interests.map((interest) => interest.name), ["Hiking"]);
  await again.post("/api/auth/logout").expect(200);
  assert.ok(await User.exists({ username: "kept_user" }));

  // Regular accounts can't use the guest route
  await again.post("/api/auth/guest/keep").send(details).expect(401);
});

test("expired guests are cleaned up by the sweep", async () => {
  const { removeExpiredGuests } = require("../utils/guestAccounts");
  const guest = await startGuest();
  assert.equal(guest.response.status, 201);
  const id = guest.response.body.user.id;

  assert.equal(await removeExpiredGuests(), 0);
  await expire(id);
  assert.equal(await removeExpiredGuests(), 1);
  assert.equal(await User.exists({ _id: id }), null);
  assert.equal(await hasDatabase(id), false);
});
