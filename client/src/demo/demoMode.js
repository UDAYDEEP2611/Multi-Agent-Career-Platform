import { AxiosError } from "axios";

import { jobPilotReply } from "./demoJobLogs";
import { GUEST, guestEnded, readReply, resetStore, saveStore, storeFor, writeEntry, writeRecord } from "./demoStore";

// The GitHub Pages build has no server. Its demo accounts answer from
// demoData.json instead: replies recorded from a real server for made-up
// people. Edits are kept in the visitor's browser.
const KEY = "uuv-demo-account";
const NEEDS_SERVER = "This needs the full app with its server, so it isn't available in the demo.";

let openAccount = null;

export const demoAccount = () => {
  try {
    return localStorage.getItem(KEY) || openAccount;
  } catch {
    return openAccount;
  }
};

export const startDemo = (id) => {
  openAccount = id;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Without storage the demo lasts until the page reloads
  }
};

// The Job Tracker's resume files, kept in IndexedDB. Written out so normal
// builds leave it out altogether
const loadFiles = () => (import.meta.env.VITE_STATIC_SITE === "true" ? import("./demoApplicationFiles") : null);
// The Activity Log: changes, sign-ins, sessions and storage, in this browser
const loadActivity = () => (import.meta.env.VITE_STATIC_SITE === "true" ? import("./demoActivity") : null);
// The locked pages' password-and-PIN lock. Written out so normal builds leave it out
const loadLock = () => (import.meta.env.VITE_STATIC_SITE === "true" ? import("./demoLock") : null);
// Opening a demo account in a tab counts as signing in to it, once
const SIGNED_IN_KEY = (account) => `uuv-demo-signed-in-${account}`;
function firstVisitThisTab(account) {
  try {
    if (sessionStorage.getItem(SIGNED_IN_KEY(account))) return false;
    sessionStorage.setItem(SIGNED_IN_KEY(account), "1");
    return true;
  } catch {
    return false;
  }
}

const forgetAccountFiles = (account) => loadFiles()?.then((files) => files.forgetAccountFiles(account)).catch(() => {});

// Leaving the guest account deletes it, as signing out of one does
export const endDemo = () => {
  if (demoAccount() === GUEST) {
    resetStore(GUEST);
    forgetAccountFiles(GUEST);
  }
  openAccount = null;
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored
  }
};

export const resetDemo = () => {
  const account = demoAccount();
  resetStore(account);
  forgetAccountFiles(account);
};

const parseBody = (data) => {
  if (typeof data !== "string") return data ?? {};
  try {
    return JSON.parse(data);
  } catch {
    return {};
  }
};

// The agents (chat, resume chat, buffer zone, custom designs) run the
// server's own code in the browser. Loaded on first use: it's large.
const AGENT_AREAS = ["chat", "resume-chat", "resume-settings", "drafts", "custom-designs", "agent-changes", "memory", "knowledge", "mcp", "admin"];
// CV Maker's calls that aren't streamed, and the Cover Letter Writer
const CV_MAKER_PATHS = ["/api/resume/sources", "/api/resume/summary-fit", "/api/resume/match", "/api/cover-letter"];
// Written out so normal builds leave the agents out altogether
const loadAgents = () => (import.meta.env.VITE_STATIC_SITE === "true" ? import("./agents/agentReplies") : null);

async function agentReply(store, account, method, path, search, data) {
  const cvMaker = CV_MAKER_PATHS.includes(path);
  const careerPrep = path.startsWith("/api/career-prep/");
  if (!cvMaker && !careerPrep && !AGENT_AREAS.includes(path.split("/")[2])) return null;
  const agents = await loadAgents();
  if (!agents) return null;
  try {
    if (cvMaker) return await agents.cvMakerReply(store, account, method, path, parseBody(data));
    if (careerPrep) return await agents.careerPrepReply(store, account, method, path, parseBody(data), Object.fromEntries(new URLSearchParams(search))) || { status: 404, body: { success: false, message: "This isn't included in the demo." } };
    return await agents.agentReply(store, account, method, path, search, parseBody(data));
  } catch (error) {
    console.error("Demo agent error:", error);
    return { status: 500, body: { success: false, message: "Udovra couldn't answer that. Please try again." } };
  }
}

// Forgot and reset password, on the demo accounts. Written out so normal
// builds leave it out altogether
const RESET_PATHS = ["/api/auth/forgot-password", "/api/auth/reset-password/check", "/api/auth/reset-password"];
const loadPasswordReset = () => (import.meta.env.VITE_STATIC_SITE === "true" ? import("./demoPasswordReset") : null);

// Sign-up, sign-in, keeping a guest account and changing a password, for
// accounts made in this browser
const ACCOUNT_PATHS = ["/api/auth/register", "/api/auth/login", "/api/auth/guest", "/api/auth/guest/keep", "/api/auth/change-password"];
// Courses and languages, by the server's rules. Written out so normal
// builds leave it out altogether
const loadSections = () => (import.meta.env.VITE_STATIC_SITE === "true" ? import("./demoSections") : null);
const loadUsers = () => (import.meta.env.VITE_STATIC_SITE === "true" ? import("./demoUsers") : null);
const loadBilling = () => (import.meta.env.VITE_STATIC_SITE === "true" ? import("./demoBilling") : null);
// Storage, Saved Items, versions, analytics and Udovra's daily allowance
const loadKeeping = () => (import.meta.env.VITE_STATIC_SITE === "true" ? import("./demoKeeping") : null);

// The server's Udovra-metered routes (POST), and those that make a temporary result
const METERED = [
  /^\/api\/resume\/(generate|revise|compare)$/, /^\/api\/cover-letter$/,
  /^\/api\/career-prep\/(interview|study|ask|plans)$/, /^\/api\/career-prep\/interview\/[a-f0-9]{24}\/answer$/i,
  /^\/api\/chat\/message$/, /^\/api\/resume-chat\//, /^\/api\/portfolio\/hero-summaries\/generate/
];
const TEMPORARY = [/^\/api\/resume\/(generate|revise|compare)$/, /^\/api\/cover-letter$/, /^\/api\/career-prep\/(interview|study|plans)$/];
// A refusal's details the pages read (why, and which feature or limit)
const detailsOf = (body = {}) => Object.fromEntries(["code", "entitlement", "storage", "udovra"].filter((key) => body[key] !== undefined).map((key) => [key, body[key]]));

// Udovra's allowance and the temporary-results allowance, as the server's guards check them
async function demoGuard(store, method, path) {
  if (method !== "post") return null;
  const keeping = await loadKeeping();
  if (!keeping) return null;
  if (TEMPORARY.some((pattern) => pattern.test(path))) {
    const full = keeping.temporaryRoom(store);
    if (full) return full;
  }
  if (METERED.some((pattern) => pattern.test(path))) return keeping.takeUdovra(store);
  return null;
}

// The forms are kept as JSON by the AI proxy (ai-proxy/src/forms.js)
const PROXY = (import.meta.env.VITE_AI_PROXY_URL || "").replace(/\/$/, "");
const FORM_PATHS = { "/api/contact": "/contact", "/api/contact/subscribe": "/subscribe" };
async function sendForm(path, body, refuse) {
  if (!PROXY) refuse(403, NEEDS_SERVER);
  const response = await fetch(`${PROXY}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const data = await response?.json().catch(() => ({}));
  if (!response?.ok) refuse(response?.status || 503, data?.message || "We couldn't send that. Please try again.");
  return [response.status, data];
}

// Stands in for the network on every API client
export async function demoAdapter(config) {
  const url = config.baseURL ? `${config.baseURL.replace(/\/$/, "")}/${String(config.url || "").replace(/^\//, "")}` : config.url;
  const address = new URL(url);
  new URLSearchParams(config.params || {}).forEach((value, key) => address.searchParams.set(key, value));
  const path = address.pathname.replace(/\/+$/, "");
  const method = (config.method || "get").toLowerCase();
  // A copy, like a reply over the network: the page never shares the store's objects
  const reply = (status, data) => ({ data: structuredClone(data), status, statusText: "", headers: {}, config });
  const refuse = (status, message, extra = {}) => {
    throw new AxiosError(message, "ERR_BAD_REQUEST", config, null, reply(status, { success: false, message, ...extra }));
  };

  // The plans and prices, for anyone (the Pricing page)
  if (method === "get" && path === "/api/billing/plans") {
    const billing = await loadBilling();
    if (!billing) refuse(403, NEEDS_SERVER);
    return reply(200, billing.plansReply().body);
  }

  // The Contact Us form and the newsletter sign-up work without an account
  if (method === "post" && FORM_PATHS[path]) return reply(...(await sendForm(FORM_PATHS[path], parseBody(config.data), refuse)));
  // So do forgot and reset password
  if (method === "post" && RESET_PATHS.includes(path)) {
    const reset = await loadPasswordReset();
    const answer = reset && await reset.passwordResetReply(path, parseBody(config.data));
    if (!answer) refuse(403, NEEDS_SERVER);
    if (answer.status >= 400) refuse(answer.status, answer.body.message, detailsOf(answer.body));
    return reply(answer.status, answer.body);
  }
  if (method === "post" && ACCOUNT_PATHS.includes(path)) {
    const users = await loadUsers();
    const answer = users && await users.accountReply(demoAccount(), path, parseBody(config.data));
    if (!answer) refuse(403, NEEDS_SERVER);
    if (answer.status >= 400) refuse(answer.status, answer.body.message, detailsOf(answer.body));
    if (answer.signIn) startDemo(answer.signIn);
    return reply(answer.status, answer.body);
  }

  const account = demoAccount();
  if (!account) refuse(401, "Choose a demo account first.");

  const store = await storeFor(account);
  if (guestEnded(store)) {
    endDemo();
    refuse(401, "Your guest account has ended, and its data was deleted.");
  }

  // The plan: Free, or Pro through the demo upgrade
  if (path.startsWith("/api/billing")) {
    const billing = await loadBilling();
    const answer = billing?.billingReply(store, method, path);
    if (!answer) refuse(404, "Not found");
    if (answer.changed) saveStore(account);
    return reply(answer.status, answer.body);
  }

  const activity = await loadActivity();
  if (method === "post" && path === "/api/auth/logout") {
    // A guest's store goes with it; the others keep the sign-out
    if (activity && account !== GUEST) {
      activity.recordAuth(store, "signed_out");
      saveStore(account);
    }
    try {
      sessionStorage.removeItem(SIGNED_IN_KEY(account));
    } catch {
      // Nothing was stored
    }
    endDemo();
    return reply(200, { success: true });
  }
  if (activity && firstVisitThisTab(account)) {
    activity.recordAuth(store, "signed_in");
    saveStore(account);
  }

  // The locked pages: the lock itself, then nothing behind it until it's open
  const locks = await loadLock();
  if (locks) {
    const answer = await locks.lockReply(store, account, method, path, parseBody(config.data));
    if (answer) {
      saveStore(account);
      if (answer.status >= 400) refuse(answer.status, answer.body.message, answer.body.needsPin ? { needsPin: true } : {});
      return reply(answer.status, answer.body);
    }
    if (locks.guarded(path) && !locks.isOpen(account)) refuse(423, locks.LOCKED_MESSAGE, { locked: true });
  }

  // The Activity Log, sessions and storage
  if (path.startsWith("/api/account/")) {
    const answer = activity?.accountReply(store, method, path, address.search);
    if (answer) {
      saveStore(account);
      return reply(answer.status, answer.body);
    }
  }

  // Saved Items, storage, resume and letter versions, analytics
  const keeping = await loadKeeping();
  const kept = keeping?.keepingReply(store, method, path, parseBody(config.data), Object.fromEntries(address.searchParams));
  if (kept) {
    saveStore(account);
    if (kept.status >= 400) refuse(kept.status, kept.body.message, detailsOf(kept.body));
    if (kept.file) return { data: new Blob([kept.file.text], { type: "application/json" }), status: 200, statusText: "", headers: { "content-type": "application/json", "content-disposition": `attachment; filename="${kept.file.name}"` }, config };
    return reply(kept.status, kept.body);
  }

  // Udovra's daily allowance and room for unsaved results
  const guarded = await demoGuard(store, method, path);
  if (guarded) {
    saveStore(account);
    refuse(guarded.status, guarded.body.message, detailsOf(guarded.body));
  }

  const agents = await agentReply(store, account, method, path, address.search, config.data);
  if (agents) {
    // Career Prep's changes go in the Activity Log, as on the server
    if (path.startsWith("/api/career-prep/") && agents.status < 400) activity?.recordChange(store, method, path, agents.body);
    saveStore(account);
    if (agents.status >= 400) refuse(agents.status, agents.body.message, detailsOf(agents.body));
    return reply(agents.status, agents.body);
  }

  // A Job Tracker card's resume file
  const resumeFile = path.match(/^\/api\/applications\/([a-f0-9]{24})\/resume-file$/i);
  if (resumeFile) {
    const files = await loadFiles();
    const answer = files && await files.resumeFileReply(store, account, method, resumeFile[1], config.data);
    if (!answer) refuse(403, NEEDS_SERVER);
    if (answer.status >= 400) refuse(answer.status, answer.body.message, detailsOf(answer.body));
    activity?.recordChange(store, method, path, answer.body);
    saveStore(account);
    // A file comes back as itself, not a copy of JSON
    return method === "get" ? { data: answer.body, status: 200, statusText: "", headers: { "content-type": answer.body.type }, config } : reply(answer.status, answer.body);
  }

  if (/^\/api\/(courses|languages|test-scores|applications)(\/|$)/.test(path)) {
    const sections = await loadSections();
    const answer = sections?.sectionReply(store, method, path, parseBody(config.data));
    if (answer) {
      if (answer.status >= 400) refuse(answer.status, answer.body.message, detailsOf(answer.body));
      // A deleted card's resume file goes with it
      if (method === "delete" && path.startsWith("/api/applications/")) (await loadFiles())?.forgetFile(account, path.split("/")[3]);
      activity?.recordChange(store, method, path, answer.body);
      saveStore(account);
      return reply(answer.status, answer.body);
    }
  }

  const jobPilot = await jobPilotReply(store, account, method, path, config.data);
  if (jobPilot) {
    saveStore(account);
    if (jobPilot.status !== 200) refuse(jobPilot.status, jobPilot.body.message, detailsOf(jobPilot.body));
    return reply(200, jobPilot.body);
  }

  if (method === "get") {
    const found = readReply(store, path, address.search);
    if (found === undefined && path.startsWith("/api/skill-associations/")) return reply(200, { success: true, associations: [] });
    if (found === undefined) refuse(404, "This isn't included in the demo.");
    return reply(200, found);
  }

  // The checks a server would run on the side: nothing to report here
  if (method === "post" && path === "/api/summary/review") return reply(200, { success: true, review: [] });
  if (method === "post" && path === "/api/skills/check") {
    const name = String(parseBody(config.data).name || "").trim().toLowerCase();
    const existing = store["/api/skills"]?.skills.find((skill) => skill.normalizedName === name) || null;
    return reply(200, { success: true, existing, similar: [], suggestion: null, skillType: "technical" });
  }

  if (typeof FormData !== "undefined" && config.data instanceof FormData) refuse(403, "File uploads need the full app, so they aren't available in the demo.");

  const body = parseBody(config.data);
  const written = writeRecord(store, method, path, body) ?? writeEntry(store, method, path, body);
  if (!written) refuse(403, NEEDS_SERVER);
  if (written.success === false) refuse(written.status || 400, written.message);
  activity?.recordChange(store, method, path, written);
  saveStore(account);
  return reply(200, written);
}

const refusal = (status, message) => new Response(JSON.stringify({ success: false, message }), { status, headers: { "Content-Type": "application/json" } });

// The streaming calls (CV Maker building and revising) use fetch rather than
// an API client. They run CV Maker's own steps in the browser.
export async function demoFetch(input, init = {}) {
  const path = new URL(String(input?.url ?? input)).pathname.replace(/\/+$/, "");
  if (!["/api/resume/generate", "/api/resume/revise"].includes(path)) return refusal(403, NEEDS_SERVER);
  const account = demoAccount();
  if (!account) return refusal(401, "Choose a demo account first.");
  const agents = await loadAgents();
  if (!agents) return refusal(403, NEEDS_SERVER);
  const store = await storeFor(account);
  const guarded = await demoGuard(store, "post", path);
  if (guarded) {
    saveStore(account);
    return new Response(JSON.stringify(guarded.body), { status: guarded.status, headers: { "Content-Type": "application/json" } });
  }
  return agents.cvMakerStream(store, account, path, parseBody(init.body), init.signal);
}
