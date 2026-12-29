import { actionFor, labelFrom, sectionFromPath } from "../../../server/utils/activityText";

// The Activity Log in the demo: the server's /api/account routes
// (controllers/accountController.js) on the data in this browser. Changes
// are worded by the server's own rules (server/utils/activityText.js).
// A demo account's data is the visitor's own browser's, so the log is open:
// there's no password to confirm.

const MAX_ENTRIES = 300;
// What a browser lets one site keep in localStorage, roughly
const LIMIT_BYTES = 5 * 1024 * 1024;

const entriesOf = (store) => (store.activity ||= []);
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, "0")).join("");
const userAgent = () => (typeof navigator === "undefined" ? "" : navigator.userAgent);

function add(store, entry) {
  const entries = entriesOf(store);
  entries.unshift({ _id: newId(), ip: "", userAgent: userAgent(), createdAt: new Date().toISOString(), section: "", label: "", ...entry });
  entries.length = Math.min(entries.length, MAX_ENTRIES);
}

// After a change succeeds, as the server's trackChanges does. Checks,
// building a resume and the account area aren't changes.
export function recordChange(store, method, path, replyBody) {
  if (!["post", "put", "patch", "delete"].includes(method)) return;
  if (/\/api\/skills\/check$/.test(path) || path.startsWith("/api/account") || path.startsWith("/api/resume") || path.startsWith("/api/cover-letter")) return;
  const upper = method.toUpperCase();
  add(store, {
    kind: "data",
    action: actionFor(upper, path),
    section: sectionFromPath(path),
    label: upper === "DELETE" ? "" : labelFrom(replyBody),
    method: upper,
    path
  });
}

export const recordAuth = (store, action, label = "") => add(store, { kind: "auth", action, label });

const ok = (body) => ({ status: 200, body: { success: true, ...body } });

// The demo's data, as the Storage tab's "tables": each list it keeps
function storageOf(store) {
  const collections = Object.entries(store)
    .filter(([key]) => key.startsWith("/api/") || key === "activity" || key === "jobLogs")
    .map(([key, value]) => {
      const list = Array.isArray(value) ? value : Object.values(value || {}).find(Array.isArray);
      const bytes = new Blob([JSON.stringify(value)]).size;
      const name = key.replace(/^\/api\//, "").replace(/[/-]/g, "_");
      return { name, records: list ? list.length : 1, dataBytes: bytes, storageBytes: bytes, indexBytes: 0, totalBytes: bytes };
    })
    .filter((item) => item.totalBytes > 2)
    .sort((a, b) => b.totalBytes - a.totalBytes);

  return {
    name: "this browser",
    totalBytes: collections.reduce((sum, item) => sum + item.totalBytes, 0),
    records: collections.reduce((sum, item) => sum + item.records, 0),
    collections
  };
}

// { status, body } for /api/account/..., or null
export function accountReply(store, method, path, search) {
  const route = path.replace(/^\/api\/account/, "");
  const lock = () => ok({ ...store["/api/account/lock"], unlocked: true, unlockedUntil: null, unlockMinutes: 10 });

  if (route === "/lock") return lock();
  if (route === "/unlock" && method === "post") return ok({ unlocked: true, unlockedUntil: null });

  if (route === "/activity" && method === "get") {
    const params = new URLSearchParams(search);
    const kind = params.get("kind") === "auth" ? "auth" : "data";
    const limit = Math.min(Number(params.get("limit")) || 100, MAX_ENTRIES);
    return ok({ entries: entriesOf(store).filter((entry) => entry.kind === kind).slice(0, limit) });
  }

  if (route === "/sessions" && method === "get") {
    const signedIn = entriesOf(store).find((entry) => entry.action === "signed_in")?.createdAt || new Date().toISOString();
    return ok({
      sessions: [{ handle: "this-browser", isCurrent: true, userAgent: userAgent(), ip: "", signedInAt: signedIn, expires: new Date(Date.now() + 7 * 86400000).toISOString() }]
    });
  }
  if (route === "/sessions/sign-out-others" && method === "post") return ok({ ended: 0 });

  if (route === "/storage" && method === "get") return ok({ limitBytes: LIMIT_BYTES, database: storageOf(store) });

  return null;
}
