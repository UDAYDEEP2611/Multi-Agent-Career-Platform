import { DEFAULT_PLAN, FEATURES, PLANS, planSummary } from "../../../server/services/billing/plans";

// The demo's plans, kept in each demo account's browser store, with the
// server's plan rules. Always demo mode: there is no billing here.

const catalog = () => ({ plans: Object.values(PLANS), features: FEATURES, billingMode: "demo" });

export const plansReply = () => ({ status: 200, body: { success: true, ...catalog() } });

export function billingReply(store, method, path) {
  if (method === "get" && path === "/api/billing") {
    return { status: 200, body: { success: true, ...catalog(), subscription: planSummary(store.subscription, "demo") } };
  }
  if (method === "post" && (path === "/api/billing/demo/pro" || path === "/api/billing/demo/free")) {
    store.subscription = path.endsWith("/pro")
      ? { plan: "pro", source: "demo", status: "active", startedAt: new Date().toISOString() }
      : { plan: DEFAULT_PLAN, source: "none", status: "active", startedAt: null };
    return { status: 200, body: { success: true, ...catalog(), subscription: planSummary(store.subscription, "demo") }, changed: true };
  }
  return null;
}
