import { useEffect, useSyncExternalStore } from "react";
import { activateDemoPro, getBilling, returnToFreePlan } from "../../api/billingApi";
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
  features: catalog.features,
  billingMode: "demo",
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

const fromReply = ({ plans, features, billingMode, subscription }) => ({
  status: "ready",
  plans: plans || state.plans,
  features: features || state.features,
  billingMode: billingMode || state.billingMode,
  subscription
});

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

export async function upgradeToPro() {
  const { data } = await activateDemoPro();
  update(fromReply(data));
  return state;
}

export async function switchToFree() {
  const { data } = await returnToFreePlan();
  update(fromReply(data));
  return state;
}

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
