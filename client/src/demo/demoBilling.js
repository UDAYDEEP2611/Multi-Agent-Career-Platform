import { DEFAULT_PLAN, FEATURES, PLANS, PREMIUM_TEMPLATES, SECTIONS, planLimits, planSummary } from "../../../server/services/billing/plans";
import { extendRetention, storageOf } from "./demoKeeping";

// The demo's plans, kept in each demo account's browser store, with the
// server's plan rules. Always demo mode: there is no billing here.

const catalog = () => ({
  plans: Object.values(PLANS).map((plan) => ({ ...plan, limits: { ...plan.limits }, effectiveLimits: planLimits(plan.id) })),
  sections: SECTIONS,
  features: FEATURES,
  premiumTemplates: { portfolio: [...PREMIUM_TEMPLATES.portfolio], resume: [...PREMIUM_TEMPLATES.resume] },
  billingMode: "demo"
});

export const plansReply = () => ({ status: 200, body: { success: true, ...catalog() } });

export function billingReply(store, method, path) {
  if (method === "get" && path === "/api/billing") {
    return { status: 200, body: { success: true, ...catalog(), subscription: planSummary(store.subscription, "demo") } };
  }
  if (method === "post" && (path === "/api/billing/demo/pro" || path === "/api/billing/demo/free")) {
    const upgrading = path.endsWith("/pro");
    store.subscription = upgrading
      ? { plan: "pro", source: "demo", status: "active", startedAt: new Date().toISOString() }
      : { plan: DEFAULT_PLAN, source: "none", status: "active", startedAt: null };
    // Upgrading lengthens unsaved results' time; downgrading deletes nothing
    const change = { ...(upgrading ? { extended: extendRetention(store) } : {}), storage: storageOf(store) };
    return { status: 200, body: { success: true, ...catalog(), subscription: planSummary(store.subscription, "demo"), change }, changed: true };
  }
  return null;
}
