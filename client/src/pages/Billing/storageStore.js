import { useEffect, useSyncExternalStore } from "react";
import { getStorage } from "../../api/savedApi";
import { onPlanChange } from "./planStore";

// The signed-in person's storage against their plan, shared by the Storage
// page, the warning banner and Save for review. The server measures it.

let state = { status: "idle", storage: null, udovra: null };
const listeners = new Set();
let loading = null;

const update = (changes) => {
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener());
};

export function loadStorage({ force = false } = {}) {
  if (loading && !force) return loading;
  if (state.status === "ready" && !force) return Promise.resolve(state);
  loading = getStorage()
    .then(({ data }) => update({ status: "ready", storage: data.storage, udovra: data.udovra }))
    .catch(() => update({ status: "error" }))
    .finally(() => {
      loading = null;
    });
  return loading;
}

export const refreshStorage = () => loadStorage({ force: true });

// A reply that carries the new storage (saving, deleting) updates it here
export const setStorage = (storage) => storage && update({ status: "ready", storage });

// Another account signed in (or out): forget the last one's numbers. The
// first account seen this visit keeps what was already loaded for it, and
// anything on screen loads the new account's at once.
let knownAccount;
export function resetStorage(accountId = null) {
  const first = knownAccount === undefined;
  const changed = !first && knownAccount !== accountId;
  knownAccount = accountId;
  if (!changed && !(first && !accountId)) return;
  loading = null;
  update({ status: "idle", storage: null, udovra: null });
  if (accountId && listeners.size) loadStorage();
}

onPlanChange(() => {
  if (state.status !== "idle") refreshStorage();
});

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useStorage({ load = true } = {}) {
  const current = useSyncExternalStore(subscribe, () => state, () => state);
  useEffect(() => {
    if (load) loadStorage();
  }, [load]);
  return current;
}

export const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes)) return "–";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 2 : 1)} MB`;
};

// "23 h left", "45 min left", "Expired"
export function timeLeft(expiresAt, now = Date.now()) {
  if (!expiresAt) return "";
  const ms = new Date(expiresAt).getTime() - now;
  if (ms <= 0) return "Expired";
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)} min left`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h left`;
  return `${Math.round(hours / 24)} days left`;
}

export const expiryDate = (expiresAt) => (expiresAt
  ? new Date(expiresAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
  : "");
