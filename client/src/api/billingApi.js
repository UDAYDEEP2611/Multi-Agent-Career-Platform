import axios from "axios";
import { API_URL } from "../staticSite";

const api = axios.create({
  baseURL: `${API_URL}/api/billing`,
  withCredentials: true
});

// { plans, features, billingMode } for anyone
export const getPlans = () => api.get("/plans");
// { plans, features, billingMode, subscription: { plan, name, isDemo, since, entitlements } }
export const getBilling = () => api.get("/");
// The demo checkout: no payment. Refused when real billing is on.
export const activateDemoPro = () => api.post("/demo/pro");
export const returnToFreePlan = () => api.post("/demo/free");
// The creator's account: any plan, never charged
export const setCreatorPlan = (plan) => api.post(`/creator/${plan}`);
// Real billing: a Stripe Checkout page for Pro, and the Customer Portal ({ url })
export const startCheckout = () => api.post("/checkout");
export const openBillingPortal = () => api.post("/portal");
