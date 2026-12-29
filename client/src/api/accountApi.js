import axios from "axios";
import { API_URL } from "../staticSite";
import { watchLocked } from "../pages/Security/lockEvents";

const api = watchLocked(axios.create({
  baseURL: `${API_URL}/api/account`,
  withCredentials: true
}));

// The activity log is locked until unlock() succeeds; locked calls fail
// with status 423
export const getLockStatus = () => api.get("/lock");
// The locked pages (Activity Log, Agent Memory, Knowledge Docs, MCP Access):
// { password } or { credential }, plus { pin }, or { newPin } the first time
// (no PIN yet). A demo sample account sends the PIN alone.
export const unlockPages = (body) => api.post("/unlock", body);
// { password } or { credential }, { pin, newPin }
export const changePin = (body) => api.post("/pin", body);
export const lockActivity = () => api.post("/lock");

// kind: "data" (changes) or "auth" (sign-ins)
export const getActivity = (kind) => api.get("/activity", { params: { kind, limit: 300 } });
export const getMySessions = () => api.get("/sessions");
export const signOutOtherSessions = () => api.post("/sessions/sign-out-others");
export const getMyStorage = () => api.get("/storage");
