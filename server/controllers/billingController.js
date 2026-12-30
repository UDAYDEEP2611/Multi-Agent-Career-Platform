const User = require("../models/User");
const { DEFAULT_PLAN, FEATURES, SECTIONS, PLANS, PREMIUM_TEMPLATES, billingMode, planSummary, planLimits, limitsFor } = require("../services/billing/plans");
const { extendRetention } = require("../services/billing/retention");
const { usageOf, forgetUsage, storageSummary } = require("../services/billing/storageUsage");
const { billingAccountOf } = require("../services/billing/accountPlan");
const { isCreator } = require("../services/billing/creator");
const stripeBilling = require("../services/billing/stripeBilling");

const catalog = () => ({
  plans: Object.values(PLANS).map((plan) => ({ ...plan, limits: { ...plan.limits }, effectiveLimits: planLimits(plan.id) })),
  sections: SECTIONS,
  features: FEATURES,
  premiumTemplates: { portfolio: [...PREMIUM_TEMPLATES.portfolio], resume: [...PREMIUM_TEMPLATES.resume] },
  billingMode: billingMode(),
  // Whether paying through Stripe is switched on
  checkout: stripeBilling.checkoutOpen()
});

// GET /api/billing/plans: the plans and prices, for anyone (the Pricing page)
const getPlans = (req, res) => res.json({ success: true, ...catalog() });

// GET /api/billing: the signed-in person's plan, with the plans
const getBilling = async (req, res) => {
  try {
    const account = await billingAccountOf(req.session.userId);
    return res.json({ success: true, ...catalog(), subscription: { ...planSummary(account.subscription), creator: account.creator } });
  } catch (error) {
    console.error("Billing error:", error);
    return res.status(500).json({ success: false, message: "We couldn't load your plan. Please try again." });
  }
};

// Saves a plan and reports what changed: upgrading extends unsaved results'
// retention; downgrading never deletes anything, and reports how storage
// stands on the new plan
async function savePlan(req, res, planId, source) {
  const subscription = planId === DEFAULT_PLAN
    ? { plan: DEFAULT_PLAN, source: "none", status: "active", startedAt: null }
    : { plan: planId, source, status: "active", startedAt: new Date() };
  await User.updateOne(
    { _id: req.session.userId },
    { $set: Object.fromEntries(Object.entries(subscription).map(([key, value]) => [`subscription.${key}`, value])) },
    { runValidators: true }
  );
  const account = await billingAccountOf(req.session.userId);
  const limits = limitsFor(account.subscription);
  const change = {};
  if (req.accountRole !== "admin") {
    if (planId !== DEFAULT_PLAN) change.extended = await extendRetention(req.session.userId, limits.retentionHours);
    forgetUsage(req.session.userId);
    change.storage = storageSummary(await usageOf(req.session.userId), limits);
  }
  return res.json({ success: true, ...catalog(), subscription: { ...planSummary(account.subscription), creator: account.creator }, change });
}

const failed = (res, error, message = "We couldn't change your plan. Please try again.") => {
  console.error("Billing error:", error);
  return res.status(500).json({ success: false, message });
};

// Someone paying through Stripe changes plans in the Customer Portal
const paidThroughStripe = (subscription) => subscription?.source === "stripe" && subscription.plan !== DEFAULT_PLAN;

// The demo's checkout: switches the plan with no payment. Refused once real
// billing is on (BILLING_MODE=live), so it can never grant a paid plan.
const setDemoPlan = (planId) => async (req, res) => {
  if (billingMode() !== "demo") {
    return res.status(403).json({ success: false, message: "Plans are managed through checkout now. The demo upgrade is switched off." });
  }
  try {
    const account = await billingAccountOf(req.session.userId);
    if (paidThroughStripe(account.subscription)) {
      return res.status(409).json({ success: false, code: "MANAGE_IN_PORTAL", message: "Your plan is billed through Stripe. Change it from Manage billing." });
    }
    return await savePlan(req, res, planId, "demo");
  } catch (error) {
    return failed(res, error);
  }
};

// The creator's switch: any plan, any mode, never charged
const setCreatorPlan = async (req, res) => {
  const planId = req.params.plan;
  if (!PLANS[planId]) return res.status(404).json({ success: false, message: "There's no such plan." });
  try {
    const user = await User.findById(req.session.userId).select("email isEmailVerified isCreator subscription").lean();
    if (!isCreator(user)) {
      return res.status(403).json({ success: false, message: "Only the creator's account can switch plans without paying." });
    }
    if (paidThroughStripe(user.subscription)) {
      return res.status(409).json({ success: false, code: "MANAGE_IN_PORTAL", message: "This account has a Stripe subscription. Cancel it from Manage billing first." });
    }
    return await savePlan(req, res, planId, "creator");
  } catch (error) {
    return failed(res, error);
  }
};

// POST /api/billing/checkout: a Stripe Checkout page for Pro, { url }
const startCheckout = async (req, res) => {
  if (!stripeBilling.checkoutOpen()) {
    return res.status(403).json({ success: false, message: "Payments aren't switched on here. This is a demo, so upgrading is free." });
  }
  if (req.accountIsGuest) {
    return res.status(403).json({ success: false, message: "Guest accounts can't subscribe. Create an account to upgrade." });
  }
  try {
    const user = await User.findById(req.session.userId).select("email isEmailVerified isCreator subscription").lean();
    if (isCreator(user)) {
      return res.status(409).json({ success: false, code: "CREATOR", message: "This is the creator's account: switch plans for free instead." });
    }
    const account = await billingAccountOf(req.session.userId);
    if (paidThroughStripe(account.subscription)) {
      return res.status(409).json({ success: false, code: "MANAGE_IN_PORTAL", message: "You already have Pro. Manage it from Manage billing." });
    }
    const url = await stripeBilling.createCheckout(req.session.userId);
    if (!url) return res.status(404).json({ success: false, message: "Account not found." });
    return res.json({ success: true, url });
  } catch (error) {
    return failed(res, error, "We couldn't open checkout. Please try again.");
  }
};

// POST /api/billing/portal: Stripe's Customer Portal, { url }
const openPortal = async (req, res) => {
  if (!stripeBilling.stripeConfigured()) {
    return res.status(403).json({ success: false, message: "Payments aren't switched on here." });
  }
  try {
    const url = await stripeBilling.createPortal(req.session.userId);
    if (!url) return res.status(404).json({ success: false, message: "There's no billing history for this account yet." });
    return res.json({ success: true, url });
  } catch (error) {
    return failed(res, error, "We couldn't open billing. Please try again.");
  }
};

// POST /api/billing/stripe/webhook: Stripe's events, signed
const stripeWebhook = async (req, res) => {
  if (!stripeBilling.stripeConfigured()) return res.status(404).json({ success: false });
  try {
    const result = await stripeBilling.handleWebhook(req.body, req.get("stripe-signature"));
    return res.json({ received: true, ...(result.ignored ? { ignored: result.ignored } : {}) });
  } catch (error) {
    // A bad signature: not from Stripe
    if (error?.type === "StripeSignatureVerificationError") {
      return res.status(400).json({ success: false, message: "Signature check failed." });
    }
    console.error("Stripe webhook error:", error);
    // Stripe retries on failure
    return res.status(500).json({ success: false });
  }
};

module.exports = {
  getPlans,
  getBilling,
  activateDemoPro: setDemoPlan("pro"),
  returnToFree: setDemoPlan(DEFAULT_PLAN),
  setCreatorPlan,
  startCheckout,
  openPortal,
  stripeWebhook
};
