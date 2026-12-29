import pinRules from "../../../server/services/auth/pinRules.js";
import { GUEST, isBrowserAccount } from "./demoStore";
import { checkBrowserPassword, hashSecret } from "./demoUsers";
import { recordAuth } from "./demoActivity";

// The locked pages in the demo (Activity Log, Agent Memory, Knowledge Docs,
// MCP Access), by the server's rules (controllers/accountController.js,
// services/auth/pinRules.js). An account made in this browser gives its
// password, then the PIN; a sample account opens with one click and has no
// password, so it gives the PIN alone; the guest's pages are open, as a
// server guest's are. The PIN is kept as a salted hash with the account's
// data; an unlock lasts for this tab.

const { PIN_LENGTH, MAX_PIN_FAILURES, PIN_LOCK_MINUTES, LOCKED_AREAS, pinProblem, isPinShaped } = pinRules;
const UNLOCK_MINUTES = 10;
const UNLOCKED_KEY = (account) => `uuv-demo-unlocked-${account}`;
export const LOCKED_MESSAGE = "This page is locked. Confirm it's you with your PIN to open it.";

const ok = (body) => ({ status: 200, body: { success: true, ...body } });
const fail = (status, message, extra = {}) => ({ status, body: { success: false, message, ...extra } });
const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

const unlockedUntil = (account) => {
  try {
    return Number(sessionStorage.getItem(UNLOCKED_KEY(account))) || 0;
  } catch {
    return 0;
  }
};
const status = (account) => {
  if (account === GUEST) return { unlocked: true, unlockedUntil: null, isGuest: true };
  const until = unlockedUntil(account);
  return until > Date.now() ? { unlocked: true, unlockedUntil: new Date(until).toISOString() } : { unlocked: false, unlockedUntil: null };
};
const pinLockedFor = (security) => (security?.lockedUntil > Date.now() ? Math.ceil((security.lockedUntil - Date.now()) / 60000) : 0);

// Requests to the locked pages' data
export const guarded = (path) => /^\/api\/account\/(activity|sessions|storage)/.test(path) || /^\/api\/(memory|knowledge|mcp)(\/|$)/.test(path);
export const isOpen = (account) => status(account).unlocked;

async function confirmPassword(account, body) {
  if (!isBrowserAccount(account)) return null;
  if (typeof body.password !== "string" || !body.password) return fail(400, "Enter your password");
  return (await checkBrowserPassword(account, body.password)) ? null : fail(401, "Incorrect password");
}

async function checkPin(store, pin) {
  const security = store.security;
  if (!isPinShaped(pin)) return fail(400, `Enter your ${PIN_LENGTH}-digit PIN`);
  if ((await hashSecret(pin, security.salt)) === security.pinHash) {
    security.failures = 0;
    security.lockedUntil = 0;
    return null;
  }
  security.failures = (security.failures || 0) + 1;
  recordAuth(store, "unlock_failed", "Wrong PIN on the locked pages");
  if (security.failures >= MAX_PIN_FAILURES) {
    security.failures = 0;
    security.lockedUntil = Date.now() + PIN_LOCK_MINUTES * 60 * 1000;
    return fail(429, `Too many wrong PINs. Try again in ${PIN_LOCK_MINUTES} minutes.`);
  }
  const left = MAX_PIN_FAILURES - security.failures;
  return fail(401, `Incorrect PIN (${left} ${left === 1 ? "try" : "tries"} left)`);
}

// { status, body } for /api/account/lock, /unlock, /pin (and POST /lock), or null
export async function lockReply(store, account, method, path, body = {}) {
  const route = path.replace(/^\/api\/account/, "");
  const passwordStep = isBrowserAccount(account);

  if (route === "/lock" && method === "get") {
    return ok({
      unlockMinutes: UNLOCK_MINUTES,
      areas: LOCKED_AREAS,
      hasPassword: passwordStep,
      hasGoogle: false,
      passwordStep,
      hasPin: Boolean(store.security?.pinHash),
      pinLength: PIN_LENGTH,
      pinLockedMinutes: pinLockedFor(store.security),
      ...status(account)
    });
  }
  if (route === "/lock" && method === "post") {
    try {
      sessionStorage.removeItem(UNLOCKED_KEY(account));
    } catch {
      // Nothing was stored
    }
    return ok({ unlocked: false, unlockedUntil: null });
  }

  if (route === "/unlock" && method === "post") {
    const waiting = pinLockedFor(store.security);
    if (waiting) return fail(429, `Too many wrong PINs. Try again in ${waiting} minute${waiting === 1 ? "" : "s"}.`);
    const wrongPassword = await confirmPassword(account, body);
    if (wrongPassword) {
      if (wrongPassword.status === 401) recordAuth(store, "unlock_failed", "Wrong password on the locked pages");
      return wrongPassword;
    }
    if (!store.security?.pinHash) {
      if (body.newPin === undefined) return fail(428, `Create a ${PIN_LENGTH}-digit PIN to finish`, { needsPin: true });
      const problem = pinProblem(body.newPin);
      if (problem) return fail(400, problem, { needsPin: true });
      const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
      store.security = { salt, pinHash: await hashSecret(body.newPin, salt), failures: 0, lockedUntil: 0 };
      recordAuth(store, "pin_set", "Set a PIN for the locked pages");
    } else {
      const wrong = await checkPin(store, body.pin);
      if (wrong) return wrong;
    }
    const until = Date.now() + UNLOCK_MINUTES * 60 * 1000;
    try {
      sessionStorage.setItem(UNLOCKED_KEY(account), String(until));
    } catch {
      // Private browsing: open for this page only
    }
    recordAuth(store, "unlocked", "Opened the locked pages");
    return ok({ unlocked: true, unlockedUntil: new Date(until).toISOString() });
  }

  if (route === "/pin" && method === "post") {
    const wrongPassword = await confirmPassword(account, body);
    if (wrongPassword) return wrongPassword;
    if (!store.security?.pinHash) return fail(400, "There's no PIN yet. Open a locked page to create one.");
    if (pinLockedFor(store.security)) return fail(429, "Too many wrong PINs. Try again later.");
    const wrong = await checkPin(store, body.pin);
    if (wrong) return wrong;
    const problem = pinProblem(body.newPin);
    if (problem) return fail(400, problem);
    if (body.newPin === body.pin) return fail(400, "Pick a new PIN that's different from the current one");
    store.security.pinHash = await hashSecret(body.newPin, store.security.salt);
    recordAuth(store, "pin_changed", "Changed the PIN for the locked pages");
    return ok({ message: "Your PIN is changed" });
  }
  return null;
}
