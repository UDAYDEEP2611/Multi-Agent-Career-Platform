const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";
process.env.CLIENT_URL = "http://localhost:5173";

const password = "a-long-test-password";
const newPassword = "a-brand-new-password";

let mongoServer;
let app;
let outbox;

// Reset emails are limited per address, so these run apart from
// passwordReset.test.js with their own limiter

const lastMailTo = (email) => [...outbox].reverse().find((mail) => mail.to === email);
const tokenIn = (mail) => mail.text.match(/token=([a-f0-9]{64})/)[1];

async function register(username) {
  await request(app).post("/api/auth/register").send({
    username, email: `${username}@example.com`, password, confirmPassword: password
  }).expect(201);
}

async function signIn(identifier, pass = password) {
  const agent = request.agent(app);
  await agent.post("/api/auth/login").send({ identifier, password: pass }).expect(200);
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

test("asking again keeps earlier links working; using one ends them all", async () => {
  await register("asks_twice");
  const links = [];
  for (let i = 0; i < 4; i += 1) {
    await request(app).post("/api/auth/forgot-password").send({ email: "asks_twice@example.com" }).expect(200);
    links.push(tokenIn(lastMailTo("asks_twice@example.com")));
  }

  // The latest 3 work; the oldest has been replaced
  await request(app).post("/api/auth/reset-password/check").send({ token: links[0] }).expect(400);
  for (const token of links.slice(1)) {
    await request(app).post("/api/auth/reset-password/check").send({ token }).expect(200);
  }

  // The first email the user opens works, not only the newest
  await request(app).post("/api/auth/reset-password")
    .send({ token: links[1], password: newPassword, confirmPassword: newPassword }).expect(200);
  await signIn("asks_twice", newPassword);

  for (const token of links) {
    await request(app).post("/api/auth/reset-password/check").send({ token }).expect(400);
  }
});

test("changing the password ends any reset links", async () => {
  await register("changes_mind");
  await request(app).post("/api/auth/forgot-password").send({ email: "changes_mind@example.com" }).expect(200);
  const token = tokenIn(lastMailTo("changes_mind@example.com"));

  const agent = await signIn("changes_mind");
  await agent.post("/api/auth/change-password")
    .send({ password: newPassword, confirmPassword: newPassword }).expect(200);

  await request(app).post("/api/auth/reset-password/check").send({ token }).expect(400);
});
