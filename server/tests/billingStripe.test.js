const { test, before, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";
process.env.OLLAMA_BASE_URL = "http://127.0.0.1:9";
delete process.env.BILLING_MODE;
delete process.env.CREATOR_EMAILS;

const Stripe = require("stripe");
const stripeBilling = require("../services/billing/stripeBilling");
const { isCreator, checkedSubscription } = require("../services/billing/creator");

const password = "a-long-test-password";
const PRICE = "price_test_pro";
const WEBHOOK_SECRET = "whsec_test_secret";
const signer = new Stripe("sk_test_signing_only");

let mongoServer;
let app;
const accounts = {};
const envBefore = { ...process.env };
const users = () => mongoose.connection.db.collection("users");
const idOf = (name) => new mongoose.Types.ObjectId(accounts[name].id);

// A stand-in for Stripe's API: records calls, serves subscriptions
const fake = {
  calls: [],
  subscriptions: {},
  customers: { create: async (body) => { fake.calls.push(["customer", body]); return { id: `cus_${fake.calls.length}` }; } },
  checkout: { sessions: { create: async (body) => { fake.calls.push(["checkout", body]); return { url: "https://checkout.stripe.test/session" }; } } },
  billingPortal: { sessions: { create: async (body) => { fake.calls.push(["portal", body]); return { url: "https://billing.stripe.test/portal" }; } } },
  webhooks: signer.webhooks
};
fake.subscriptions.retrieve = async (id) => fake.subscriptions[id];

const liveStripe = () => Object.assign(process.env, {
  BILLING_MODE: "live",
  STRIPE_SECRET_KEY: "sk_test_fake",
  STRIPE_PRO_PRICE_ID: PRICE,
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET
});

const subscription = (overrides = {}) => ({
  id: "sub_1",
  customer: "cus_1",
  status: "active",
  start_date: 1767225600,
  cancel_at_period_end: false,
  metadata: {},
  items: { data: [{ price: { id: PRICE }, current_period_end: 1769904000 }] },
  ...overrides
});

const sendEvent = (event, secret = WEBHOOK_SECRET) => {
  const payload = JSON.stringify(event);
  const header = signer.webhooks.generateTestHeaderString({ payload, secret });
  return request(app).post("/api/billing/stripe/webhook").set("stripe-signature", header).set("Content-Type", "application/json").send(payload);
};

async function signUp(name, email) {
  await request(app).post("/api/auth/register").send({ username: name, email, password, confirmPassword: password }).expect(201);
  const agent = request.agent(app);
  await agent.post("/api/auth/login").send({ identifier: name, password }).expect(200);
  accounts[name] = { agent, id: String((await users().findOne({ username: name }))._id) };
  return agent;
}

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  app = require("../app")({ sessionStore: new session.MemoryStore() });
  await signUp("site_creator", "creator@example.com");
  await signUp("paying_user", "payer@example.com");
  await users().updateOne({ _id: idOf("site_creator") }, { $set: { isEmailVerified: true } });
  await signUp("site_admin", "admin@example.com");
  await users().updateOne({ _id: idOf("site_admin") }, { $set: { role: "admin" } });
  stripeBilling.useStripeClient(fake);
});

afterEach(async () => {
  for (const key of Object.keys(process.env)) if (!(key in envBefore)) delete process.env[key];
  Object.assign(process.env, envBefore);
  stripeBilling.useStripeClient(fake);
  fake.calls = [];
  for (const name of Object.keys(accounts)) {
    await users().updateOne({ _id: idOf(name) }, { $set: { subscription: { plan: "free", source: "none", status: "active", startedAt: null } } });
  }
});

after(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

test("a creator email counts only when listed and verified", () => {
  const env = { CREATOR_EMAILS: " Creator@Example.com , other@example.com" };
  assert.equal(isCreator({ email: "creator@example.com", isEmailVerified: true }, env), true);
  assert.equal(isCreator({ email: "creator@example.com", isEmailVerified: false }, env), false);
  assert.equal(isCreator({ email: "someone@example.com", isEmailVerified: true }, env), false);
  assert.equal(isCreator({ email: "creator@example.com", isEmailVerified: true }, {}), false);
  const held = { email: "gone@example.com", isEmailVerified: true, subscription: { plan: "pro", source: "creator", status: "active" } };
  assert.equal(checkedSubscription(held, env).plan, "free");
});

test("the creator switches plans for free, even with live billing", async () => {
  liveStripe();
  process.env.CREATOR_EMAILS = "creator@example.com";
  const { agent } = accounts.site_creator;

  const pro = await agent.post("/api/billing/creator/pro").expect(200);
  assert.equal(pro.body.subscription.plan, "pro");
  assert.equal(pro.body.subscription.isCreator, true);
  assert.equal(pro.body.subscription.creator, true);
  assert.equal(pro.body.subscription.entitlements.removeWatermark, true);
  assert.equal(fake.calls.length, 0, "nothing was sent to Stripe");

  // Pro features work
  await agent.get("/api/analytics").expect(200);

  const free = await agent.post("/api/billing/creator/free").expect(200);
  assert.equal(free.body.subscription.plan, "free");
  await agent.get("/api/analytics").expect(403);

  // Checkout isn't for the creator
  const checkout = await agent.post("/api/billing/checkout").expect(409);
  assert.equal(checkout.body.code, "CREATOR");
  await agent.post("/api/billing/creator/gold").expect(404);
});

test("nobody else can use the creator switch", async () => {
  process.env.CREATOR_EMAILS = "creator@example.com";
  await accounts.paying_user.agent.post("/api/billing/creator/pro").expect(403);
  // Unverified, the creator's own address doesn't count either
  await users().updateOne({ _id: idOf("site_creator") }, { $set: { isEmailVerified: false } });
  try {
    await accounts.site_creator.agent.post("/api/billing/creator/pro").expect(403);
  } finally {
    await users().updateOne({ _id: idOf("site_creator") }, { $set: { isEmailVerified: true } });
  }
});

test("taking the email off the list ends the creator's Pro", async () => {
  process.env.CREATOR_EMAILS = "creator@example.com";
  const { agent } = accounts.site_creator;
  await agent.post("/api/billing/creator/pro").expect(200);
  delete process.env.CREATOR_EMAILS;
  const billing = await agent.get("/api/billing").expect(200);
  assert.equal(billing.body.subscription.plan, "free");
  assert.equal(billing.body.subscription.creator, false);
  await agent.get("/api/analytics").expect(403);
});

test("checkout opens only with live billing and Stripe set up", async () => {
  const { agent } = accounts.paying_user;
  await agent.post("/api/billing/checkout").expect(403);
  const plans = await request(app).get("/api/billing/plans").expect(200);
  assert.equal(plans.body.checkout, false);

  liveStripe();
  assert.equal((await request(app).get("/api/billing/plans").expect(200)).body.checkout, true);
  const reply = await agent.post("/api/billing/checkout").expect(200);
  assert.equal(reply.body.url, "https://checkout.stripe.test/session");

  const [, customer] = fake.calls.find(([kind]) => kind === "customer");
  assert.equal(customer.metadata.userId, accounts.paying_user.id);
  const [, checkout] = fake.calls.find(([kind]) => kind === "checkout");
  assert.equal(checkout.mode, "subscription");
  assert.deepEqual(checkout.line_items, [{ price: PRICE, quantity: 1 }]);
  assert.equal(checkout.client_reference_id, accounts.paying_user.id);
  assert.equal(checkout.payment_method_types, undefined, "payment methods come from the Stripe Dashboard");

  // Coming back from checkout changes nothing: only the webhook does
  assert.equal((await agent.get("/api/billing").expect(200)).body.subscription.plan, "free");
  // The demo button stays off
  await agent.post("/api/billing/demo/pro").expect(403);
});

test("Stripe's signed webhook sets and ends a paid plan", async () => {
  liveStripe();
  const { agent, id } = accounts.paying_user;
  await users().updateOne({ _id: idOf("paying_user") }, { $set: { "subscription.providerCustomerId": "cus_1" } });

  // Unsigned or wrongly signed: refused
  await request(app).post("/api/billing/stripe/webhook").set("Content-Type", "application/json").send("{}").expect(400);
  await sendEvent({ id: "evt_0", type: "checkout.session.completed", data: { object: {} } }, "whsec_wrong").expect(400);

  fake.subscriptions.sub_1 = subscription();
  await sendEvent({ id: "evt_1", type: "checkout.session.completed", data: { object: { mode: "subscription", subscription: "sub_1", client_reference_id: id } } }).expect(200);
  let billing = (await agent.get("/api/billing").expect(200)).body.subscription;
  assert.equal(billing.plan, "pro");
  assert.equal(billing.source, "stripe");
  assert.equal(new Date(billing.renewsAt).getTime(), 1769904000 * 1000);
  assert.equal(billing.cancelsAtPeriodEnd, false);
  await agent.get("/api/analytics").expect(200);

  // Portal for a paying customer
  assert.equal((await agent.post("/api/billing/portal").expect(200)).body.url, "https://billing.stripe.test/portal");
  // Already paying: no second checkout
  assert.equal((await agent.post("/api/billing/checkout").expect(409)).body.code, "MANAGE_IN_PORTAL");

  // Canceled at period end: still Pro until then
  fake.subscriptions.sub_1 = subscription({ cancel_at_period_end: true });
  await sendEvent({ id: "evt_2", type: "customer.subscription.updated", data: { object: { id: "sub_1" } } }).expect(200);
  billing = (await agent.get("/api/billing").expect(200)).body.subscription;
  assert.equal(billing.plan, "pro");
  assert.equal(billing.cancelsAtPeriodEnd, true);

  // A failed payment: Free until it's paid
  fake.subscriptions.sub_1 = subscription({ status: "past_due" });
  await sendEvent({ id: "evt_3", type: "customer.subscription.updated", data: { object: { id: "sub_1" } } }).expect(200);
  assert.equal((await agent.get("/api/billing").expect(200)).body.subscription.plan, "free");

  // Ended
  fake.subscriptions.sub_1 = subscription({ status: "canceled" });
  await sendEvent({ id: "evt_4", type: "customer.subscription.deleted", data: { object: { id: "sub_1" } } }).expect(200);
  billing = (await agent.get("/api/billing").expect(200)).body.subscription;
  assert.equal(billing.plan, "free");
  const stored = await users().findOne({ _id: idOf("paying_user") });
  assert.equal(stored.subscription.providerCustomerId, "cus_1", "the customer is kept for next time");
  assert.equal(stored.subscription.providerSubscriptionId, null);
});

test("the webhook ignores other prices, stale subscriptions and the creator", async () => {
  liveStripe();
  process.env.CREATOR_EMAILS = "creator@example.com";
  const { id } = accounts.paying_user;
  await users().updateOne({ _id: idOf("paying_user") }, { $set: { "subscription.providerCustomerId": "cus_1" } });

  fake.subscriptions.sub_other = subscription({ id: "sub_other", items: { data: [{ price: { id: "price_something_else" } }] } });
  const other = await sendEvent({ id: "evt_5", type: "customer.subscription.created", data: { object: { id: "sub_other" } } }).expect(200);
  assert.equal(other.body.ignored, "price");

  fake.subscriptions.sub_2 = subscription({ id: "sub_2", metadata: { userId: id } });
  await sendEvent({ id: "evt_6", type: "customer.subscription.created", data: { object: { id: "sub_2" } } }).expect(200);
  fake.subscriptions.sub_old = subscription({ id: "sub_old", status: "canceled", metadata: { userId: id } });
  const stale = await sendEvent({ id: "evt_7", type: "customer.subscription.deleted", data: { object: { id: "sub_old" } } }).expect(200);
  assert.equal(stale.body.ignored, "stale");
  assert.equal((await accounts.paying_user.agent.get("/api/billing").expect(200)).body.subscription.plan, "pro");

  await accounts.site_creator.agent.post("/api/billing/creator/pro").expect(200);
  fake.subscriptions.sub_c = subscription({ id: "sub_c", customer: "cus_c", status: "canceled", metadata: { userId: accounts.site_creator.id } });
  const creator = await sendEvent({ id: "evt_8", type: "customer.subscription.deleted", data: { object: { id: "sub_c" } } }).expect(200);
  assert.equal(creator.body.ignored, "creator");
  assert.equal((await accounts.site_creator.agent.get("/api/billing").expect(200)).body.subscription.plan, "pro");
});

test("an admin makes any account a creator, without its email listed or verified", async () => {
  liveStripe();
  const admin = accounts.site_admin.agent;
  const { agent, id } = accounts.paying_user;
  await agent.post("/api/billing/creator/pro").expect(403);

  const made = await admin.patch(`/api/admin/users/${id}`).send({ isCreator: true }).expect(200);
  assert.equal(made.body.user.isCreator, true);
  assert.equal(made.body.user.plan, "pro", "made a creator: Pro straight away");
  let billing = (await agent.get("/api/billing").expect(200)).body.subscription;
  assert.equal(billing.plan, "pro");
  assert.equal(billing.creator, true);
  assert.equal(billing.isCreator, true);

  // Switches freely, never through Stripe
  assert.equal((await agent.post("/api/billing/creator/free").expect(200)).body.subscription.plan, "free");
  assert.equal((await agent.post("/api/billing/creator/pro").expect(200)).body.subscription.plan, "pro");
  assert.equal((await agent.post("/api/billing/checkout").expect(409)).body.code, "CREATOR");
  assert.equal(fake.calls.length, 0);

  const list = (await admin.get("/api/admin/users").expect(200)).body.users.find((user) => user.id === id);
  assert.equal(list.isCreator, true);
  assert.equal(list.creatorFromEmail, false);

  // Removed: back to Free, and the switch is closed
  await admin.patch(`/api/admin/users/${id}`).send({ isCreator: false }).expect(200);
  billing = (await agent.get("/api/billing").expect(200)).body.subscription;
  assert.equal(billing.plan, "free");
  assert.equal(billing.creator, false);
  await agent.post("/api/billing/creator/pro").expect(403);

  await admin.patch(`/api/admin/users/${id}`).send({ isCreator: "yes" }).expect(400);
  await admin.patch(`/api/admin/users/${accounts.site_admin.id}`).send({ isCreator: true }).expect(400);
  // Not something people can do for themselves
  await agent.patch(`/api/admin/users/${id}`).send({ isCreator: true }).expect(403);
});

test("the webhook is off until Stripe is set up", async () => {
  await sendEvent({ id: "evt_9", type: "checkout.session.completed", data: { object: {} } }).expect(404);
});
