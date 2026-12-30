const User = require("../../models/User");
const { checkedSubscription, isCreator } = require("./creator");
const { PLANS, effectivePlanId, entitlementsFor, hasEntitlement, limitsFor, planSummary } = require("./plans");

// The signed-in person's plan, read from the database on every request that
// needs it. Nothing the browser sends (local storage, headers, the request
// body) can change it: only the billing controller writes subscriptions.

const FEATURE_NAMES = {
  removeWatermark: "Watermark-free exports",
  premiumTemplates: "Premium templates",
  advancedCustomization: "Advanced customization",
  resumeVersions: "Resume version history",
  advancedMatch: "Advanced job intelligence",
  adaptiveInterview: "Adaptive interview practice",
  careerAnalytics: "Career analytics"
};

// The account's billing details: { subscription, creator }. Every plan check
// reads the subscription through here, so a creator plan is checked each time.
async function billingAccountOf(userId) {
  const user = await User.findById(userId).select("subscription role email isEmailVerified isCreator").lean();
  return { subscription: checkedSubscription(user), creator: isCreator(user) };
}

const subscriptionOf = async (userId) => (await billingAccountOf(userId)).subscription;

// Loads the plan once per request: { subscription, planId, entitlements, limits }
async function planOf(req) {
  if (!req.accountPlan) {
    const subscription = await subscriptionOf(req.session.userId);
    req.accountPlan = {
      subscription,
      planId: effectivePlanId(subscription),
      entitlements: entitlementsFor(subscription),
      limits: limitsFor(subscription)
    };
  }
  return req.accountPlan;
}

// The reply for a Free account asking for a Pro feature
const proRequired = (res, entitlement) => res.status(403).json({
  success: false,
  code: "PRO_REQUIRED",
  entitlement,
  message: `${FEATURE_NAMES[entitlement] || "This feature"} is part of the ${PLANS.pro.name} plan. Upgrade to use it.`
});

// Route guard: lets the request through only if the plan includes it
const requireEntitlement = (entitlement) => async (req, res, next) => {
  try {
    const plan = await planOf(req);
    if (plan.entitlements[entitlement] === true) return next();
    return proRequired(res, entitlement);
  } catch (error) {
    console.error("Plan check error:", error);
    return res.status(500).json({ success: false, message: "We couldn't check your plan. Please try again." });
  }
};

module.exports = {
  FEATURE_NAMES,
  billingAccountOf,
  subscriptionOf,
  planOf,
  proRequired,
  requireEntitlement,
  hasEntitlement,
  planSummary
};
