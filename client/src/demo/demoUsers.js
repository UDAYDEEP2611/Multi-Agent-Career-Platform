import { ACCOUNT_MESSAGES, signUpDetails } from "../../../server/services/auth/accountRules";
import { passwordProblem } from "../../../server/services/auth/resetLinks";
import samples from "./demoAccounts.json";
import { GUEST, browserUsers, isBrowserAccount, newId, resetStore, saveBrowserUsers, startBrowserStore, storeFor } from "./demoStore";

// Accounts made in the demo: the server's sign-up, sign-in, keep-a-guest and
// change-password endpoints (controllers/authController.js,
// passwordResetController.js), by the same rules (server/services/auth/),
// kept in this browser. Passwords are stored as salted PBKDF2 hashes.

// 14 accounts in all, as on the server: the 4 sample people, 1 guest and these
export const MAX_BROWSER_ACCOUNTS = 9;

const ok = (body, status = 200) => ({ status, body: { success: true, ...body } });
const fail = (status, message) => ({ status, body: { success: false, message } });

const hex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 210000 }, key, 256);
  return hex(bits);
}

async function withPassword(user, password) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { ...user, salt, passwordHash: await hashPassword(password, salt) };
}

// Usernames and emails in use: the sample people's and this browser's
async function takenBy(username, email, exceptId = "") {
  for (const { id } of samples) {
    const user = (await storeFor(id))["/api/auth/me"]?.user;
    if (user && !user.isGuest && (user.username === username || user.email?.toLowerCase() === email)) return true;
  }
  return browserUsers().some((user) => user.id !== exceptId && (user.username === username || user.email === email));
}

const publicUser = (store) => {
  const { id, username, email, role, isGuest, expiresAt } = store["/api/auth/me"].user;
  return { id, username, email, role, isGuest, expiresAt };
};

// POST /api/auth/register: like the server, it doesn't sign in
async function register(body) {
  const details = signUpDetails(body);
  if (details.problem) return fail(400, details.problem);
  if (await takenBy(details.username, details.email)) return fail(409, ACCOUNT_MESSAGES.taken);
  const users = browserUsers();
  if (users.length >= MAX_BROWSER_ACCOUNTS) return fail(403, ACCOUNT_MESSAGES.full(MAX_BROWSER_ACCOUNTS));
  const user = await withPassword({ id: `u-${newId()}`, username: details.username, email: details.email, createdAt: new Date().toISOString() }, details.password);
  if (!saveBrowserUsers([...users, user])) return fail(507, "This browser won't store the account. Allow site data, or leave private browsing.");
  await startBrowserStore(user);
  return ok({ message: ACCOUNT_MESSAGES.created }, 201);
}

// POST /api/auth/login: { identifier, password }. signIn names the account to open
async function login(body) {
  const identifier = typeof body?.identifier === "string" ? body.identifier.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!identifier || !password) return fail(400, ACCOUNT_MESSAGES.missingLogin);
  const user = browserUsers().find((item) => item.username === identifier || item.email === identifier);
  if (!user || (await hashPassword(password, user.salt)) !== user.passwordHash) return fail(401, ACCOUNT_MESSAGES.badLogin);
  return { ...ok({ message: ACCOUNT_MESSAGES.signedIn, user: publicUser(await storeFor(user.id)) }), signIn: user.id };
}

// POST /api/auth/guest/keep: the guest's data becomes a browser account
async function keepGuest(account, body) {
  if (account !== GUEST) return fail(400, ACCOUNT_MESSAGES.notGuest);
  const details = signUpDetails(body);
  if (details.problem) return fail(400, details.problem);
  if (await takenBy(details.username, details.email)) return fail(409, ACCOUNT_MESSAGES.taken);
  const users = browserUsers();
  if (users.length >= MAX_BROWSER_ACCOUNTS) return fail(403, ACCOUNT_MESSAGES.full(MAX_BROWSER_ACCOUNTS));
  const user = await withPassword({ id: `u-${newId()}`, username: details.username, email: details.email, createdAt: new Date().toISOString() }, details.password);
  if (!saveBrowserUsers([...users, user])) return fail(507, "This browser won't store the account. Allow site data, or leave private browsing.");
  const store = await startBrowserStore(user, structuredClone(await storeFor(GUEST)));
  resetStore(GUEST);
  return { ...ok({ message: ACCOUNT_MESSAGES.kept, user: publicUser(store) }), signIn: user.id };
}

// POST /api/auth/change-password, for a browser account
async function changePassword(account, body) {
  if (!isBrowserAccount(account)) return fail(403, "Demo sample accounts open without a password. Make your own account to set one.");
  const problem = passwordProblem(body?.password, body?.confirmPassword);
  if (problem) return fail(400, problem);
  const users = browserUsers();
  const index = users.findIndex((user) => user.id === account);
  if (index < 0) return fail(401, "User no longer exists");
  users[index] = await withPassword(users[index], body.password);
  saveBrowserUsers(users);
  return ok({ message: "Your password has been changed. Other devices were signed out." });
}

// A reset link was used: the browser account takes the new password
export async function setBrowserPassword(account, password) {
  const users = browserUsers();
  const index = users.findIndex((user) => user.id === account);
  if (index < 0) return false;
  users[index] = await withPassword(users[index], password);
  return saveBrowserUsers(users);
}

// The browser account's password is right (the locked pages ask for it)
export async function checkBrowserPassword(account, password) {
  const user = browserUsers().find((item) => item.id === account);
  return Boolean(user && typeof password === "string" && password && (await hashPassword(password, user.salt)) === user.passwordHash);
}

// A salted PBKDF2 hash, as passwords are kept (the locked pages' PIN too)
export const hashSecret = hashPassword;

// Deletes a browser account and its data from this browser
export function removeBrowserAccount(account) {
  saveBrowserUsers(browserUsers().filter((user) => user.id !== account));
  resetStore(account);
}

// The reply to an account path, or null if it isn't one. A reply with
// signIn opens that account (demoMode.js).
export async function accountReply(account, path, body) {
  // POST /api/auth/guest: the sign-up page's "Continue as a guest"
  if (path === "/api/auth/guest") return { ...ok({ user: publicUser(await storeFor(GUEST)) }, 201), signIn: GUEST };
  if (path === "/api/auth/register") return register(body);
  if (path === "/api/auth/login") return login(body);
  if (path === "/api/auth/guest/keep") return keepGuest(account, body);
  if (path === "/api/auth/change-password") return changePassword(account, body);
  return null;
}
