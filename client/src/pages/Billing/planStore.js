import { useEffect, useSyncExternalStore } from "react";
import { activateDemoPro, getBilling, openBillingPortal, returnToFreePlan, setCreatorPlan, startCheckout } from "../../api/billingApi";
import catalog from "../../../../server/services/billing/planCatalog.json";

const DEFAULT_PLAN = catalog.defaultPlan;

// The signed-in person's plan, shared by every page, so a change shows up
// everywhere at once. The server decides what a plan allows; this only shows it.

const PREFERENCE_KEY = "uuv-remove-watermark";

const readPreference = () => {
  try {
    return localStorage.getItem(PREFERENCE_KEY) === "1";
  } catch {
    return false;
  }
};

let state = {
  status: "idle", // idle, loading, ready, signed-out
  plans: catalog.plans,
  sections: catalog.sections,
  features: catalog.features,
  billingMode: "demo",
  // Whether paying through Stripe is on (BILLING_MODE=live with Stripe set up)
  checkout: false,
  subscription: null,
  // Pro only: leave the mark off exports (the server checks the plan again)
  removeWatermark: readPreference()
};
const listeners = new Set();
let loading = null;

const update = (changes) => {
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener());
};

const fromReply = ({ plans, sections, features, billingMode, checkout, subscription, change }) => ({
  status: "ready",
  plans: plans || state.plans,
  sections: sections || state.sections,
  features: features || state.features,
  billingMode: billingMode || state.billingMode,
  checkout: Boolean(checkout),
  subscription,
  // What the last plan change did: { extended, storage }
  lastChange: change || null
});

// Others that keep plan-dependent data (the storage summary) listen here
const changeListeners = new Set();
export const onPlanChange = (listener) => {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
};
const planChanged = () => changeListeners.forEach((listener) => listener(state));

export function loadPlan({ force = false } = {}) {
  if (loading && !force) return loading;
  if (state.status === "ready" && !force) return Promise.resolve(state);
  if (state.status === "idle") update({ status: "loading" });
  loading = getBilling()
    .then(({ data }) => update(fromReply(data)))
    .catch(() => update({ status: "signed-out", subscription: null }))
    .finally(() => {
      loading = null;
    });
  return loading;
}

// After signing in or out
export const refreshPlan = () => loadPlan({ force: true });

// The creator's account switches for free; everyone else pays through
// Stripe when it's on, or uses the demo upgrade when it isn't
export const isCreatorAccount = (current = state) => current.subscription?.creator === true;
// Paying through Stripe: plan changes happen in the Customer Portal
export const paysThroughStripe = (current = state) => current.subscription?.source === "stripe";

const applied = ({ data }) => {
  update(fromReply(data));
  planChanged();
  return state;
};

// Leaves for a Stripe page. Resolves with { redirecting: true }.
const goTo = (url) => {
  window.location.assign(url);
  return { ...state, redirecting: true };
};

export async function upgradeToPro() {
  if (isCreatorAccount()) return applied(await setCreatorPlan("pro"));
  if (state.checkout) return goTo((await startCheckout()).data.url);
  return applied(await activateDemoPro());
}

export async function switchToFree() {
  if (isCreatorAccount()) return applied(await setCreatorPlan("free"));
  if (paysThroughStripe()) return goTo((await openBillingPortal()).data.url);
  return applied(await returnToFreePlan());
}

// Cards, invoices and canceling, on Stripe
export const manageBilling = async () => goTo((await openBillingPortal()).data.url);

export function setRemoveWatermark(on) {
  try {
    localStorage.setItem(PREFERENCE_KEY, on ? "1" : "0");
  } catch {
    // Kept for this visit only
  }
  update({ removeWatermark: Boolean(on) });
}

export const canRemoveWatermark = (current = state) => Boolean(current.subscription?.entitlements?.removeWatermark);
// Whether the next export asks for no mark (the server has the final say)
export const wantsCleanExport = (current = state) => canRemoveWatermark(current) && current.removeWatermark;
export const currentPlanId = (current = state) => current.subscription?.plan || DEFAULT_PLAN;
export const isPro = (current = state) => currentPlanId(current) !== DEFAULT_PLAN;

// Whether the plan includes a feature (entitlement name from planCatalog.json).
// Only for what the page shows: the server checks every request itself.
export const hasFeature = (name, current = state) => current.subscription?.entitlements?.[name] === true;

const premium = {
  portfolio: new Set(catalog.premiumTemplates.portfolio),
  resume: new Set(catalog.premiumTemplates.resume)
};
// Whether a design is premium: kind "portfolio" or "resume"
export const isPremiumTemplate = (kind, id) => Boolean(premium[kind]?.has(String(id || "")));
// Whether this person can use it: standard designs always, premium on Pro
export const canUseTemplate = (kind, id, current = state) => !isPremiumTemplate(kind, id) || hasFeature("premiumTemplates", current);

// A plan's catalogue entry and limits, signed in or not
export const planById = (id) => catalog.plans.find((plan) => plan.id === id) || catalog.plans[0];
export const PRO_PRICE = planById("pro").priceMonthly;

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function usePlan() {
  const current = useSyncExternalStore(subscribe, () => state, () => state);
  useEffect(() => {
    loadPlan();
  }, []);
  return current;
}
