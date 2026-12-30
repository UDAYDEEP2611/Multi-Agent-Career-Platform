// The subscription plans, their prices and what each one unlocks, in one
// place. Shared by the server (billing and PDF exports), the Pricing page and
// the demo, which runs this file in the browser.
//
// Billing modes (BILLING_MODE):
//   "demo" (the default): Pro is switched on with a button, no payment.
//   "live": Stripe sets subscriptions (services/billing/stripeBilling.js);
//           the demo button is refused, and Pro plans that came from it stop
//           counting.
// In either mode, a creator account (CREATOR_EMAILS, services/billing/
// creator.js) switches plans freely and is never charged.

// The plans, prices and comparison live in planCatalog.json, so the browser
// can read them too (the Pricing page)
const catalog = require("./planCatalog.json");

const DEFAULT_PLAN = catalog.defaultPlan;
const PLANS = Object.fromEntries(catalog.plans.map((plan) => [plan.id, plan]));
const PLAN_IDS = Object.keys(PLANS);
// The comparison on the Pricing page: true, false, or a short note; rows
// with status "soon" aren't built yet and say so
const FEATURES = catalog.features;
const SECTIONS = catalog.sections;
const ENTITLEMENTS = Object.keys(PLANS[DEFAULT_PLAN].entitlements);
const PREMIUM_TEMPLATES = {
  portfolio: new Set(catalog.premiumTemplates.portfolio),
  resume: new Set(catalog.premiumTemplates.resume)
};
const MB = 1024 * 1024;

// Where a subscription came from: "none" for the default Free plan, "demo"
// for the demo button, "creator" for the site's creator (no charge), and
// "stripe" for a paid one
const SOURCES = ["none", "demo", "creator", "stripe"];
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

const hasEntitlement = (subscription, name, mode = billingMode()) => entitlementsFor(subscription, mode)[name] === true;

// A plan's limits. Each can be changed in .env, e.g. PLAN_FREE_STORAGE_MB=8
// or PLAN_PRO_UDOVRA_DAILY=150 (handy for tests and a busy host)
function planLimits(planId, env = typeof process === "undefined" ? {} : process.env) {
  const plan = PLANS[planId] || PLANS[DEFAULT_PLAN];
  const value = (key, name) => {
    const set = Number(env[`PLAN_${plan.id.toUpperCase()}_${name}`]);
    return Number.isFinite(set) && set > 0 ? set : plan.limits[key];
  };
  return {
    storageBytes: Math.round(value("storageMb", "STORAGE_MB") * MB),
    temporaryBytes: Math.round(value("temporaryStorageMb", "TEMPORARY_MB") * MB),
    temporaryItems: value("temporaryItems", "TEMPORARY_ITEMS"),
    retentionHours: value("retentionHours", "RETENTION_HOURS"),
    udovraDaily: value("udovraDaily", "UDOVRA_DAILY")
  };
}

const limitsFor = (subscription, mode = billingMode()) => planLimits(effectivePlanId(subscription, mode));

// Whether a design needs Pro: kind "portfolio" or "resume"
const isPremiumTemplate = (kind, id) => Boolean(PREMIUM_TEMPLATES[kind]?.has(String(id || "")));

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
    isCreator: planId !== DEFAULT_PLAN && subscription.source === "creator",
    since: planId === DEFAULT_PLAN ? null : subscription.startedAt || null,
    // A paid plan: when it renews or, once canceled, when it ends
    renewsAt: planId !== DEFAULT_PLAN && subscription.source === "stripe" ? subscription.currentPeriodEnd || null : null,
    cancelsAtPeriodEnd: planId !== DEFAULT_PLAN && subscription.source === "stripe" && subscription.cancelAtPeriodEnd === true,
    entitlements: { ...PLANS[planId].entitlements },
    limits: planLimits(planId)
  };
}

module.exports = {
  PLAN_IDS,
  DEFAULT_PLAN,
  SOURCES,
  STATUSES,
  PLANS,
  FEATURES,
  SECTIONS,
  ENTITLEMENTS,
  PREMIUM_TEMPLATES,
  billingMode,
  hasEntitlement,
  planLimits,
  limitsFor,
  isPremiumTemplate,
  effectivePlanId,
  entitlementsFor,
  mustWatermark,
  planSummary
};
