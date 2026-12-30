const { test, before, after, describe } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");
const { PDFParse } = require("pdf-parse");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";
delete process.env.BILLING_MODE;

const plans = require("../services/billing/plans");
const { isStamped } = require("../services/exports/pdfWatermark");
const { isAllowed, closeRenderer } = require("../services/exports/pdfRenderer");
const User = require("../models/User");

const password = "a-long-test-password";
let mongoServer;
let app;
let agent;

// A one-page resume, as the browser would send it
const RESUME = {
  kind: "resume",
  fileName: "Test_User_Resume",
  css: "@page { size: letter; margin: 0; } body { margin: 0; font: 11pt Helvetica, Arial, sans-serif; } .doc { padding: 0.5in; }",
  htmlAttributes: { lang: "en", "data-bs-theme": "light" },
  bodyAttributes: { class: "resume-body" },
  html: "<article class=\"doc\"><h1>Test User</h1><p>Data engineer who builds Spark pipelines.</p></article>"
};

const textOf = async (buffer) => {
  const parser = new PDFParse({ data: buffer });
  try {
    return (await parser.getText()).text;
  } finally {
    await parser.destroy();
  }
};

const exportAs = (body) => agent.post("/api/exports/pdf").send(body).buffer(true).parse((res, done) => {
  const chunks = [];
  res.on("data", (chunk) => chunks.push(chunk));
  res.on("end", () => done(null, Buffer.concat(chunks)));
});

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  const createApp = require("../app");
  app = createApp({ sessionStore: new session.MemoryStore() });

  await request(app).post("/api/auth/register").send({
    username: "plan_tester", email: "plan_tester@example.com", password, confirmPassword: password
  }).expect(201);
  agent = request.agent(app);
  await agent.post("/api/auth/login").send({ identifier: "plan_tester", password }).expect(200);
});

after(async () => {
  await closeRenderer();
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe("plan rules", () => {
  test("a demo Pro counts only in demo mode", () => {
    const demoPro = { plan: "pro", source: "demo", status: "active" };
    assert.equal(plans.effectivePlanId(demoPro, "demo"), "pro");
    assert.equal(plans.effectivePlanId(demoPro, "live"), "free");
  });

  test("a paid Pro counts while active", () => {
    assert.equal(plans.effectivePlanId({ plan: "pro", source: "stripe", status: "active" }, "live"), "pro");
    assert.equal(plans.effectivePlanId({ plan: "pro", source: "stripe", status: "canceled" }, "live"), "free");
    assert.equal(plans.effectivePlanId({ plan: "pro", source: "none", status: "active" }, "demo"), "free");
  });

  test("missing or unknown subscriptions are Free", () => {
    assert.equal(plans.effectivePlanId(undefined), "free");
    assert.equal(plans.effectivePlanId({ plan: "enterprise", source: "demo" }), "free");
  });

  test("the mark comes off only for Pro, and only when asked", () => {
    const pro = { plan: "pro", source: "demo", status: "active" };
    assert.equal(plans.mustWatermark(undefined, true, "demo"), true);
    assert.equal(plans.mustWatermark(pro, false, "demo"), true);
    assert.equal(plans.mustWatermark(pro, "true", "demo"), true);
    assert.equal(plans.mustWatermark(pro, true, "demo"), false);
    assert.equal(plans.mustWatermark(pro, true, "live"), true);
  });
});

describe("billing routes", () => {
  test("anyone can read the plans", async () => {
    const res = await request(app).get("/api/billing/plans").expect(200);
    assert.deepEqual(res.body.plans.map((plan) => [plan.id, plan.priceMonthly]), [["free", 0], ["pro", 15]]);
    assert.equal(res.body.billingMode, "demo");
  });

  test("a new account is on Free", async () => {
    const res = await agent.get("/api/billing").expect(200);
    assert.equal(res.body.subscription.plan, "free");
    assert.equal(res.body.subscription.entitlements.removeWatermark, false);
  });

  test("the plan needs a sign-in", async () => {
    await request(app).get("/api/billing").expect(401);
    await request(app).post("/api/billing/demo/pro").expect(401);
  });

  test("the demo checkout is refused when billing is live", async () => {
    process.env.BILLING_MODE = "live";
    try {
      await agent.post("/api/billing/demo/pro").expect(403);
    } finally {
      delete process.env.BILLING_MODE;
    }
    const res = await agent.get("/api/billing").expect(200);
    assert.equal(res.body.subscription.plan, "free");
  });
});

describe("PDF exports", () => {
  test("only Google Fonts and data URLs may load", () => {
    assert.equal(isAllowed("https://fonts.gstatic.com/s/inter.woff2"), true);
    assert.equal(isAllowed("data:image/png;base64,AAAA"), true);
    assert.equal(isAllowed("http://fonts.gstatic.com/s/inter.woff2"), false);
    assert.equal(isAllowed("http://127.0.0.1:5050/api/auth/me"), false);
    assert.equal(isAllowed("http://169.254.169.254/latest/meta-data"), false);
    assert.equal(isAllowed("file:///etc/passwd"), false);
  });

  test("exports need a sign-in and a known kind", async () => {
    await request(app).post("/api/exports/pdf").send(RESUME).expect(401);
    await agent.post("/api/exports/pdf").send({ ...RESUME, kind: "invoice" }).expect(400);
    await agent.post("/api/exports/pdf").send({ ...RESUME, html: "" }).expect(400);
  });

  test("a Free plan always gets the mark, whatever the request says", async () => {
    const res = await exportAs({ ...RESUME, removeWatermark: true, plan: "pro", entitlements: { removeWatermark: true } }).expect(200);
    assert.equal(res.headers["content-type"], "application/pdf");
    assert.equal(res.headers["x-watermark"], "on");
    assert.deepEqual(await isStamped(res.body), [true]);
  });

  test("the mark stays out of the text, and the text stays selectable", async () => {
    const res = await exportAs(RESUME).expect(200);
    const text = await textOf(res.body);
    assert.match(text, /Test User/);
    assert.match(text, /Spark pipelines/);
    assert.doesNotMatch(text, /UltraUnityVerse/);
  });

  test("the PDF says who made it", async () => {
    const { PDFDocument } = require("pdf-lib");
    const res = await exportAs(RESUME).expect(200);
    const pdf = await PDFDocument.load(res.body, { updateMetadata: false });
    assert.equal(pdf.getTitle(), "Test_User_Resume");
    assert.equal(pdf.getCreator(), "UltraUnityVerse");
    assert.match(pdf.getProducer(), /Skia\/PDF, pdf-lib/);
    assert.match(res.headers["content-disposition"], /Test_User_Resume\.pdf/);
  });

  test("the page can't reach the server's network", async () => {
    let hits = 0;
    const probe = http.createServer((req, res) => {
      hits += 1;
      res.end("secret");
    });
    await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const { port } = probe.address();
    try {
      const html = `${RESUME.html}<img src="http://127.0.0.1:${port}/img"><link rel="stylesheet" href="http://127.0.0.1:${port}/css"><iframe src="http://127.0.0.1:${port}/frame"></iframe><script>fetch("http://127.0.0.1:${port}/js")</script>`;
      const css = `${RESUME.css} body { background: url(http://127.0.0.1:${port}/bg); }`;
      await exportAs({ ...RESUME, html, css }).expect(200);
      assert.equal(hits, 0);
    } finally {
      probe.close();
    }
  });

  test("Pro can choose a clean export, and Free comes back with the mark", async () => {
    const pro = await agent.post("/api/billing/demo/pro").expect(200);
    assert.equal(pro.body.subscription.plan, "pro");
    assert.equal(pro.body.subscription.isDemo, true);

    const clean = await exportAs({ ...RESUME, removeWatermark: true }).expect(200);
    assert.equal(clean.headers["x-watermark"], "off");
    assert.deepEqual(await isStamped(clean.body), [false]);

    const marked = await exportAs({ ...RESUME, removeWatermark: false }).expect(200);
    assert.equal(marked.headers["x-watermark"], "on");

    // Turning billing on retires the demo Pro straight away
    process.env.BILLING_MODE = "live";
    try {
      const live = await exportAs({ ...RESUME, removeWatermark: true }).expect(200);
      assert.equal(live.headers["x-watermark"], "on");
    } finally {
      delete process.env.BILLING_MODE;
    }

    await agent.post("/api/billing/demo/free").expect(200);
    const free = await exportAs({ ...RESUME, removeWatermark: true }).expect(200);
    assert.equal(free.headers["x-watermark"], "on");
    assert.deepEqual(await isStamped(free.body), [true]);
  });

  test("every page of a long document gets the mark", async () => {
    const lines = Array.from({ length: 120 }, (_, i) => `<p>Line ${i + 1} of a long document.</p>`).join("");
    const res = await exportAs({ ...RESUME, html: `<article class="doc">${lines}</article>` }).expect(200);
    const pages = await isStamped(res.body);
    assert.ok(pages.length >= 2);
    assert.ok(pages.every(Boolean));
  });

  test("signing up can't choose a plan", async () => {
    await request(app).post("/api/auth/register").send({
      username: "sneaky_signup", email: "sneaky@example.com", password, confirmPassword: password,
      subscription: { plan: "pro", source: "stripe", status: "active" }
    }).expect(201);
    const user = await User.findOne({ username: "sneaky_signup" }).select("subscription").lean();
    assert.equal(plans.effectivePlanId(user.subscription), "free");
  });
});
