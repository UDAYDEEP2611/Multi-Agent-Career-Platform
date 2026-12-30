import { useSyncExternalStore } from "react";
import { canUseTemplate } from "./planStore";

// One upgrade prompt for the whole app (UpgradeHost in App.jsx). Any page
// opens it with the feature it's about: openUpgrade("careerAnalytics").

let state = { open: false, feature: "removeWatermark" };
const listeners = new Set();
const update = (next) => {
  state = next;
  listeners.forEach((listener) => listener());
};

export const openUpgrade = (feature = "removeWatermark") => update({ open: true, feature });
export const closeUpgrade = () => update({ ...state, open: false });

// A server reply that a feature needs Pro opens the prompt; returns whether it did
export function promptIfProRequired(error) {
  const body = error?.response?.data;
  if (error?.response?.status === 403 && body?.code === "PRO_REQUIRED") {
    openUpgrade(body.entitlement || "removeWatermark");
    return true;
  }
  if (error?.response?.status === 429 && body?.code === "UDOVRA_DAILY_LIMIT") {
    openUpgrade("udovra");
    return true;
  }
  return false;
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useUpgradePrompt = () => useSyncExternalStore(subscribe, () => state, () => state);

// Udovra's daily limit can be reached from any page (chat, CV Maker, Career
// Prep…), so every axios client opens the prompt for it. All instances share
// Axios.prototype. "Needs Pro" replies stay with each page, so loading a page
// on Free never pops a dialog the user didn't ask for.
let installed = false;
export function installUdovraLimitPrompt(axios) {
  if (installed || !axios?.Axios?.prototype?.request) return;
  installed = true;
  const request = axios.Axios.prototype.request;
  axios.Axios.prototype.request = function requestWithPrompt(...args) {
    return request.apply(this, args).catch((error) => {
      if (error?.response?.status === 429 && error.response.data?.code === "UDOVRA_DAILY_LIMIT") openUpgrade("udovra");
      throw error;
    });
  };
}

// An export button's click: run it, or the upgrade prompt on a Pro design
export const exportOrUpgrade = (kind, id, plan, run) => () => (canUseTemplate(kind, id, plan) ? run() : openUpgrade("premiumTemplates"));
