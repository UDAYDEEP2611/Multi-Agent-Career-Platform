// The subscription plans, their prices and what each one unlocks, in one
// place. Shared by the server (billing and PDF exports), the Pricing page and
// the demo, which runs this file in the browser.
//
// Billing modes (BILLING_MODE):
//   "demo" (the default): Pro is switched on with a button, no payment.
//   "live": a payment provider (such as Stripe) sets subscriptions; the demo
//           button is refused, and Pro plans that came from it stop counting.

// The plans, prices and comparison live in planCatalog.json, so the browser
// can read them too (the Pricing page)
const catalog = require("./planCatalog.json");

const DEFAULT_PLAN = catalog.defaultPlan;
const PLANS = Object.fromEntries(catalog.plans.map((plan) => [plan.id, plan]));
const PLAN_IDS = Object.keys(PLANS);
// The comparison on the Pricing page: true, false, or a short note
const FEATURES = catalog.features;

// Where a subscription came from: "none" for the default Free plan, "demo"
// for the demo button, and a provider's name for a paid one
const SOURCES = ["none", "demo", "stripe"];
const STATUSES = ["active", "canceled", "past_due"];

const billingMode = (env = process.env) => (env.BILLING_MODE === "live" ? "live" : "demo");

// The plan that counts right now. A demo Pro only counts in demo mode, so
// switching billing on can never hand out free paid features.
function effectivePlanId(subscription, mode = billingMode()) {
  const plan = subscription?.plan;
  if (!PLAN_IDS.includes(plan) || plan === DEFAULT_PLAN) return DEFAULT_PLAN;
  if ((subscription.status || "active") !== "active") return DEFAULT_PLAN;
  if (subscription.source === "demo") return mode === "demo" ? plan : DEFAULT_PLAN;
  return SOURCES.includes(subscription.source) && subscription.source !== "none" ? plan : DEFAULT_PLAN;
}

const entitlementsFor = (subscription, mode = billingMode()) => ({ ...PLANS[effectivePlanId(subscription, mode)].entitlements });

// Whether an export must carry the trademark: always, unless the plan allows
// removing it and the person asked to
const mustWatermark = (subscription, removeWatermark, mode = billingMode()) =>
  !(entitlementsFor(subscription, mode).removeWatermark && removeWatermark === true);

// What the app shows about someone's plan
function planSummary(subscription, mode = billingMode()) {
  const planId = effectivePlanId(subscription, mode);
  return {
    plan: planId,
    name: PLANS[planId].name,
    source: planId === DEFAULT_PLAN ? "none" : subscription.source,
    isDemo: planId !== DEFAULT_PLAN && subscription.source === "demo",
    since: planId === DEFAULT_PLAN ? null : subscription.startedAt || null,
    entitlements: { ...PLANS[planId].entitlements }
  };
}

module.exports = {
  PLAN_IDS,
  DEFAULT_PLAN,
  SOURCES,
  STATUSES,
  PLANS,
  FEATURES,
  billingMode,
  effectivePlanId,
  entitlementsFor,
  mustWatermark,
  planSummary
};
