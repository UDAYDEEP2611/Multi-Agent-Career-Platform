const User = require("../../models/User");
const { DEFAULT_PLAN, billingMode, effectivePlanId, limitsFor } = require("./plans");
const { extendRetention } = require("./retention");
const { forgetUsage } = require("./storageUsage");

// Paid plans through Stripe (BILLING_MODE=live). Stripe Checkout takes the
// payment, with whichever methods are switched on in the Stripe Dashboard
// (cards, Apple Pay, Google Pay, Link and so on), and the Customer Portal
// handles cards, invoices and canceling.
//
// Only Stripe's signed webhook changes a paid subscription. The browser
// coming back from checkout changes nothing by itself.
//
// Settings (.env, and on the host):
//   STRIPE_SECRET_KEY       sk_live_... or sk_test_...
//   STRIPE_PRO_PRICE_ID     the Pro plan's monthly price, price_...
//   STRIPE_WEBHOOK_SECRET   whsec_..., from the webhook endpoint
//                           <server>/api/billing/stripe/webhook

let client = null;
let clientKey = null;
let standIn = null;

function stripe() {
  if (standIn) return standIn;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!client || clientKey !== key) {
    const Stripe = require("stripe");
    client = new Stripe(key);
    clientKey = key;
  }
  return client;
}

// Tests swap in a stand-in for Stripe's API
const useStripeClient = (stand) => {
  standIn = stand || null;
};

const stripeConfigured = (env = process.env) =>
  Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PRO_PRICE_ID && env.STRIPE_WEBHOOK_SECRET);

// Whether people can pay right now
const checkoutOpen = (env = process.env) => billingMode(env) === "live" && stripeConfigured(env);

// Where checkout and the portal send people back to
const returnUrl = (outcome) => {
  const base = String(process.env.CLIENT_URL || "http://localhost:5173").replace(/\/$/, "");
  return `${base}/pricing${outcome ? `?checkout=${outcome}` : ""}#manage`;
};

// The person's Stripe customer, made on their first checkout
async function customerFor(userId) {
  const user = await User.findById(userId).select("email username +subscription.providerCustomerId").lean();
  if (!user) return null;
  if (user.subscription?.providerCustomerId) return user.subscription.providerCustomerId;
  const customer = await stripe().customers.create({
    email: user.email,
    name: user.username,
    metadata: { userId: String(userId) }
  });
  await User.updateOne({ _id: userId }, { $set: { "subscription.providerCustomerId": customer.id } });
  return customer.id;
}

// A checkout page for Pro. Returns its URL.
async function createCheckout(userId) {
  const customer = await customerFor(userId);
  if (!customer) return null;
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: String(userId),
    line_items: [{ price: process.env.STRIPE_PRO_PRICE_ID, quantity: 1 }],
    subscription_data: { metadata: { userId: String(userId) } },
    metadata: { userId: String(userId) },
    allow_promotion_codes: true,
    success_url: returnUrl("success"),
    cancel_url: returnUrl("canceled")
  });
  return session.url;
}

// The Customer Portal, for someone who has paid before. Returns its URL.
async function createPortal(userId) {
  const user = await User.findById(userId).select("+subscription.providerCustomerId").lean();
  const customer = user?.subscription?.providerCustomerId;
  if (!customer) return null;
  const session = await stripe().billingPortal.sessions.create({ customer, return_url: returnUrl() });
  return session.url;
}

// Stripe's subscription statuses, as ours
const STATUS = {
  active: "active",
  trialing: "active",
  past_due: "past_due",
  unpaid: "past_due",
  paused: "past_due",
  canceled: "canceled",
  incomplete: "canceled",
  incomplete_expired: "canceled"
};

const toDate = (seconds) => (Number.isFinite(seconds) ? new Date(seconds * 1000) : null);
const idOf = (value) => (typeof value === "string" ? value : value?.id || null);

// Sets the account's plan from a Stripe subscription. Ignores subscriptions
// for other prices, and stale news about an older subscription.
async function applySubscription(subscription) {
  const items = subscription?.items?.data || [];
  const item = items.find((entry) => entry.price?.id === process.env.STRIPE_PRO_PRICE_ID);
  if (!item) return { ignored: "price" };

  const customerId = idOf(subscription.customer);
  const userId = subscription.metadata?.userId;
  const user = (userId && await User.findById(userId).select("+subscription.providerCustomerId +subscription.providerSubscriptionId").lean().catch(() => null)) ||
    await User.findOne({ "subscription.providerCustomerId": customerId }).select("+subscription.providerCustomerId +subscription.providerSubscriptionId").lean();
  if (!user) return { ignored: "account" };

  const current = user.subscription || {};
  // The creator's plan isn't billed; Stripe can't change it
  if (current.source === "creator") return { ignored: "creator" };
  // Stripe customers belong to one account
  if (current.providerCustomerId && customerId && current.providerCustomerId !== customerId) return { ignored: "customer" };

  const status = STATUS[subscription.status] || "canceled";
  const sameSubscription = !current.providerSubscriptionId || current.providerSubscriptionId === subscription.id;
  // News that an old subscription ended doesn't touch a newer one
  if (!sameSubscription && status !== "active") return { ignored: "stale" };

  const wasPlan = effectivePlanId(current);
  const next = status === "canceled"
    ? { plan: DEFAULT_PLAN, source: "none", status: "active", startedAt: null, currentPeriodEnd: null, cancelAtPeriodEnd: false }
    : {
        plan: "pro",
        source: "stripe",
        status,
        startedAt: toDate(subscription.start_date) || current.startedAt || new Date(),
        currentPeriodEnd: toDate(item.current_period_end ?? subscription.current_period_end),
        cancelAtPeriodEnd: subscription.cancel_at_period_end === true || Boolean(subscription.cancel_at)
      };

  const set = Object.fromEntries(Object.entries(next).map(([key, value]) => [`subscription.${key}`, value]));
  set["subscription.providerSubscriptionId"] = status === "canceled" ? null : subscription.id;
  if (customerId) set["subscription.providerCustomerId"] = customerId;
  const updated = await User.findByIdAndUpdate(user._id, { $set: set }, { returnDocument: "after", runValidators: true }).select("subscription").lean();

  // Becoming Pro: unsaved results get the longer retention. Leaving Pro
  // never deletes anything.
  const nowPlan = effectivePlanId(updated.subscription);
  if (nowPlan !== wasPlan) {
    if (nowPlan !== DEFAULT_PLAN) await extendRetention(String(user._id), limitsFor(updated.subscription).retentionHours);
    forgetUsage(String(user._id));
  }
  return { userId: String(user._id), plan: nowPlan, status };
}

// The webhook: checks Stripe's signature, then reads the subscription fresh
// from Stripe, so events arriving out of order still end on the latest state
async function handleWebhook(rawBody, signature) {
  const event = stripe().webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET);
  const object = event.data?.object || {};

  let subscriptionId = null;
  if (event.type === "checkout.session.completed" && object.mode === "subscription") subscriptionId = idOf(object.subscription);
  if (event.type.startsWith("customer.subscription.")) subscriptionId = object.id;
  if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
    subscriptionId = idOf(object.subscription) || idOf(object.parent?.subscription_details?.subscription);
  }
  if (!subscriptionId) return { type: event.type, ignored: "event" };

  const subscription = await stripe().subscriptions.retrieve(subscriptionId);
  // A checkout can arrive before the subscription carries the account id
  if (!subscription.metadata?.userId && object.client_reference_id) {
    subscription.metadata = { ...subscription.metadata, userId: object.client_reference_id };
  }
  return { type: event.type, ...(await applySubscription(subscription)) };
}

module.exports = {
  stripeConfigured,
  checkoutOpen,
  createCheckout,
  createPortal,
  applySubscription,
  handleWebhook,
  useStripeClient
};
