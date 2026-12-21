const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";

const password = "a-long-test-password";
let mongoServer;
let agent;
const jobId = "6aebb9cb0e36998999adfbb7";

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  const app = require("../app")({ sessionStore: new session.MemoryStore() });
  await request(app).post("/api/auth/register").send({ username: "edit_owner", email: "edit_owner@example.com", password, confirmPassword: password }).expect(201);
  agent = request.agent(app);
  await agent.post("/api/auth/login").send({ identifier: "edit_owner", password }).expect(200);
});

after(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

const patch = async (body) => (await agent.patch("/api/resume-settings").send(body).expect(200)).body.settings;

test("entries edited, added and removed on the resume page are saved for every resume design", async () => {
  // A design's own wording for the same job gives way to the edit for all
  await patch({ designId: "navy", rewrite: { line: "Navy only" } });
  let settings = await patch({
    rewrite: {
      summary: "  Hand-written summary.  ",
      contact: { phone: "+1 555 0100", email: null },
      line: "AI Engineer",
      entries: {
        [`experience:${jobId}`]: { title: "Principal Engineer", location: "", bullets: ["Shipped it.", "  ", "Led it."], ignored: "x" },
        "unknown:6aebb9cb0e36998999adfbb7": { title: "Dropped" },
        "experience:not-an-id": { title: "Dropped" }
      }
    }
  });
  assert.equal(settings.rewrites.summary, "Hand-written summary.");
  assert.equal(settings.rewrites.line, "AI Engineer");
  assert.deepEqual(settings.rewrites.contact, { phone: "+1 555 0100" });
  assert.deepEqual(settings.rewrites.entries, {
    [`experience:${jobId}`]: { title: "Principal Engineer", location: "", bullets: ["Shipped it.", "Led it."] }
  });
  assert.equal(settings.designs.navy?.rewrites?.line, undefined);

  // null puts back the original
  settings = await patch({ rewrite: { summary: null, contact: { phone: null }, entries: { [`experience:${jobId}`]: null } } });
  assert.equal(settings.rewrites.summary, undefined);
  assert.equal(settings.rewrites.contact, undefined);
  assert.equal(settings.rewrites.entries, undefined);
  assert.equal(settings.rewrites.line, "AI Engineer");

  // Entries added on the resume page need a title; portfolio entries can be removed
  const addedId = "6aebb9cb0e36998999adf001";
  settings = await patch({
    rewrite: {
      entries: {
        [`projects:${addedId}`]: { added: true, title: "Resume-only project", description: "Built for resumes.", removed: "no" },
        "projects:6aebb9cb0e36998999adf002": { added: true, title: "  " },
        [`experience:${jobId}`]: { removed: true, title: "ignored" }
      }
    }
  });
  assert.deepEqual(settings.rewrites.entries, {
    [`projects:${addedId}`]: { title: "Resume-only project", description: "Built for resumes.", added: true },
    [`experience:${jobId}`]: { removed: true }
  });
  // Skills too: a new one needs a name, and only known types are kept
  settings = await patch({
    rewrite: {
      entries: {
        "skills:6aebb9cb0e36998999adf003": { added: true, name: " Rust ", skillType: "technical" },
        "skills:6aebb9cb0e36998999adf004": { name: "Go", skillType: "magic" }
      }
    }
  });
  assert.deepEqual(settings.rewrites.entries["skills:6aebb9cb0e36998999adf003"], { name: "Rust", skillType: "technical", added: true });
  assert.deepEqual(settings.rewrites.entries["skills:6aebb9cb0e36998999adf004"], { name: "Go" });
  settings = await patch({
    rewrite: {
      entries: {
        [`projects:${addedId}`]: null,
        [`experience:${jobId}`]: null,
        "skills:6aebb9cb0e36998999adf003": null,
        "skills:6aebb9cb0e36998999adf004": null
      }
    }
  });
  assert.equal(settings.rewrites.entries, undefined);

  // Skills dragged into a new order; bad ids and repeats are dropped
  const [a, b] = ["6aebb9cb0e36998999adf005", "6aebb9cb0e36998999adf006"];
  settings = await patch({ rewrite: { skillOrder: [b, a, b, "nope", 7] } });
  assert.deepEqual(settings.rewrites.skillOrder, [b, a]);
  settings = await patch({ rewrite: { skillOrder: null } });
  assert.equal(settings.rewrites.skillOrder, undefined);

  // Hand edits never change the portfolio itself
  const experiences = (await agent.get("/api/experiences").expect(200)).body.experiences;
  assert.equal(experiences.length, 0);
});
