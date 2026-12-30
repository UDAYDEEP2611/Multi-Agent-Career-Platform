const User = require("../models/User");
const { DEFAULT_PLAN, FEATURES, SECTIONS, PLANS, PREMIUM_TEMPLATES, billingMode, planSummary, planLimits, limitsFor } = require("../services/billing/plans");
const { extendRetention } = require("../services/billing/retention");
const { usageOf, forgetUsage, storageSummary } = require("../services/billing/storageUsage");

const catalog = () => ({
  plans: Object.values(PLANS).map((plan) => ({ ...plan, limits: { ...plan.limits }, effectiveLimits: planLimits(plan.id) })),
  sections: SECTIONS,
  features: FEATURES,
  premiumTemplates: { portfolio: [...PREMIUM_TEMPLATES.portfolio], resume: [...PREMIUM_TEMPLATES.resume] },
  billingMode: billingMode()
});

// GET /api/billing/plans: the plans and prices, for anyone (the Pricing page)
const getPlans = (req, res) => res.json({ success: true, ...catalog() });

// GET /api/billing: the signed-in person's plan, with the plans
const getBilling = async (req, res) => {
  try {
    const user = await User.findById(req.session.userId).select("subscription").lean();
    return res.json({ success: true, ...catalog(), subscription: planSummary(user?.subscription) });
  } catch (error) {
    console.error("Billing error:", error);
    return res.status(500).json({ success: false, message: "We couldn't load your plan. Please try again." });
  }
};

// The demo's checkout: switches the plan with no payment. Refused once real
// billing is on (BILLING_MODE=live), so it can never grant a paid plan.
const setDemoPlan = (planId) => async (req, res) => {
  if (billingMode() !== "demo") {
    return res.status(403).json({ success: false, message: "Plans are managed through checkout now. The demo upgrade is switched off." });
  }

  try {
    const subscription = planId === DEFAULT_PLAN
      ? { plan: DEFAULT_PLAN, source: "none", status: "active", startedAt: null }
      : { plan: planId, source: "demo", status: "active", startedAt: new Date() };
    const user = await User.findByIdAndUpdate(
      req.session.userId,
      { $set: Object.fromEntries(Object.entries(subscription).map(([key, value]) => [`subscription.${key}`, value])) },
      { returnDocument: "after", runValidators: true }
    ).select("subscription").lean();

    if (!user) return res.status(404).json({ success: false, message: "Account not found." });

    // Upgrading: unsaved results get the longer retention. Downgrading
    // never deletes anything; it reports how storage stands on the new plan.
    const limits = limitsFor(user.subscription);
    const change = {};
    if (req.accountRole !== "admin") {
      if (planId !== DEFAULT_PLAN) change.extended = await extendRetention(req.session.userId, limits.retentionHours);
      forgetUsage(req.session.userId);
      change.storage = storageSummary(await usageOf(req.session.userId), limits);
    }
    return res.json({ success: true, ...catalog(), subscription: planSummary(user.subscription), change });
  } catch (error) {
    console.error("Billing error:", error);
    return res.status(500).json({ success: false, message: "We couldn't change your plan. Please try again." });
  }
};

module.exports = {
  getPlans,
  getBilling,
  activateDemoPro: setDemoPlan("pro"),
  returnToFree: setDemoPlan(DEFAULT_PLAN)
};
