// The demo's data: the recorded replies, plus this visitor's edits, kept in
// their browser. Writes change the entries here, and the combined views (the
// portfolio, the resume sources, the overview) are rebuilt from them.
import { openText, sealText } from "./demoCrypto";

const VERSION = 4;
const storageKey = (account) => `uuv-demo-data-${VERSION}-${account}`;
const stores = new Map();

// The guest account starts empty and is deleted after GUEST_HOURS, or when
// the visitor exits the demo (demoMode.js)
export const GUEST = "guest";
const GUEST_HOURS = 24;

// True once a guest account's time is up
export const guestEnded = (store) => {
  const ends = Date.parse(store?.["/api/auth/me"]?.user?.expiresAt);
  return Boolean(store?.["/api/auth/me"]?.user?.isGuest) && !(ends > Date.now());
};

// Accounts made in this browser (demoUsers.js) have ids starting "u-"
export const isBrowserAccount = (account) => /^u-[a-f0-9]{24}$/.test(String(account));

// A sample account with everything taken out: the shapes the pages expect,
// none of the person. Without user, it's a guest account.
function blankStore(data, user = null) {
  const store = structuredClone(data.thessaly || {});
  const now = new Date();
  const listOf = (key) => {
    const section = key.split("?")[0].split("/")[2];
    return Array.isArray(store[`/api/${section}`]?.[section]) ? section : null;
  };

  for (const key of Object.keys(store)) {
    const section = listOf(key);
    // An entry's own replies (/api/projects/<id>/...) and its skill links
    if ((section && key !== `/api/${section}`) || key.startsWith("/api/skill-associations/")) delete store[key];
    else if (section) store[key][section] = [];
    else if (key.startsWith("/api/drafts")) store[key].drafts = [];
  }

  const profile = store["/api/profile"].profile;
  const blank = (value) => (Array.isArray(value) ? [] : typeof value === "string" ? "" : null);
  profile.contact = {};
  profile.personal = Object.fromEntries(Object.entries(profile.personal || {}).map(([key, value]) => [key, blank(value)]));
  profile.roleDetails = Object.fromEntries(Object.entries(profile.roleDetails || {}).map(([key, value]) => [key, blank(value)]));
  Object.assign(store["/api/summary"].summary, { content: "", origin: "", history: [] });
  Object.assign(store["/api/skills"], { total: 0, importantCount: 0 });
  store["/api/portfolio/showcase"].portfolio.heroSummaries = {};
  Object.assign(store["/api/resume-settings"].settings, { rewrites: {}, designs: {}, hiddenFields: [] });
  store["/api/auth/me"].user = user ? {
    id: user.id.slice(2),
    username: user.username,
    email: user.email,
    authProviders: ["local"],
    isEmailVerified: false,
    createdAt: user.createdAt,
    role: "user",
    isGuest: false,
    expiresAt: null
  } : {
    id: newId(),
    username: "guest",
    email: "guest@example.com",
    authProviders: [],
    isEmailVerified: false,
    createdAt: now.toISOString(),
    role: "user",
    isGuest: true,
    expiresAt: new Date(now.getTime() + GUEST_HOURS * 60 * 60 * 1000).toISOString()
  };
  // The guest has no password to confirm, and a browser account is its
  // owner's alone: the activity log is open
  Object.assign(store["/api/account/lock"], { hasPassword: Boolean(user), hasGoogle: false, unlocked: true, unlockedUntil: null, isGuest: !user });
  // No sample jobs in the Log Book: the portfolio is empty
  store.jobLogs = [];
  return store;
}

// The browser accounts' sign-up details, kept by demoUsers.js
const USERS_KEY = "uuv-demo-users";
export function browserUsers() {
  try {
    return JSON.parse(localStorage.getItem(USERS_KEY)) || [];
  } catch {
    return [];
  }
}
export function saveBrowserUsers(users) {
  try {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
    return true;
  } catch {
    return false;
  }
}

// A new browser account's data: empty, with its name
export async function startBrowserStore(user, from = null) {
  const { default: data } = import.meta.env.VITE_STATIC_SITE === "true" ? await import("./demoData.json") : { default: {} };
  const store = from || blankStore(data, user);
  if (from) {
    const blank = blankStore(data, user);
    store["/api/auth/me"].user = blank["/api/auth/me"].user;
    store["/api/account/lock"] = blank["/api/account/lock"];
  }
  stores.set(user.id, store);
  saveStore(user.id);
  return store;
}

// Loads that are under way: requests made together share one store, so a
// change written by one isn't lost when another's copy replaces it
const loading = new Map();

// A sample account's data. An admin is a user too: an empty portfolio of
// their own, under the admin console's data.
function sampleOf(data, account) {
  const sample = data[account] || {};
  if (sample["/api/auth/me"]?.user?.role !== "admin") return sample;
  return { ...blankStore(data), ...sample };
}

export function storeFor(account) {
  if (stores.has(account)) return Promise.resolve(stores.get(account));
  if (!loading.has(account)) loading.set(account, loadStore(account).finally(() => loading.delete(account)));
  return loading.get(account);
}

async function loadStore(account) {

  // Written out so normal builds leave the sample data out altogether
  const { default: data } = import.meta.env.VITE_STATIC_SITE === "true" ? await import("./demoData.json") : { default: {} };
  let store = null;
  try {
    const saved = localStorage.getItem(storageKey(account));
    if (saved) store = JSON.parse(await openText(account, saved));
  } catch {
    // No saved edits to read, or this browser's key was cleared: start again
  }
  // A guest account whose time is up starts again, empty
  if (!store || (account === GUEST && guestEnded(store))) {
    const browserUser = isBrowserAccount(account) ? browserUsers().find((item) => item.id === account) : null;
    store = account === GUEST ? blankStore(data) : browserUser ? blankStore(data, browserUser) : structuredClone(sampleOf(data, account));
  }
  // Sections recorded after this browser saved its copy (courses,
  // languages): added, without touching the visitor's edits
  for (const [key, value] of Object.entries(sampleOf(data, account))) {
    if (!(key in store)) store[key] = structuredClone(value);
  }
  stores.set(account, store);
  return store;
}

// Saves are encrypted (demoCrypto.js), which takes a moment: one at a time
// per account, and the newest copy is always the last one written
const saving = new Map();

export function saveStore(account) {
  const store = stores.get(account);
  if (!store) return Promise.resolve();
  const text = JSON.stringify(store);
  const previous = saving.get(account) || Promise.resolve();
  const next = previous
    .then(() => sealText(account, text))
    .then((sealed) => {
      // A newer save has been queued, or the account was reset meanwhile
      if (saving.get(account) !== next || !stores.has(account)) return;
      localStorage.setItem(storageKey(account), sealed);
    })
    .catch(() => {
      // Without storage the edits last until the page reloads
    });
  saving.set(account, next);
  return next;
}

// Drops the loaded copies of every account but keep; they're read again from
// browser storage when next used. The number dropped.
export function forgetStores(keep) {
  let dropped = 0;
  for (const account of [...stores.keys()]) {
    if (account === keep) continue;
    stores.delete(account);
    dropped += 1;
  }
  return dropped;
}

// The bytes this account's edits take in browser storage (0 if unedited)
export function savedBytes(account) {
  try {
    const saved = localStorage.getItem(storageKey(account));
    return saved ? new Blob([storageKey(account), saved]).size : 0;
  } catch {
    return 0;
  }
}

export function resetStore(account) {
  stores.delete(account);
  saving.delete(account);
  try {
    localStorage.removeItem(storageKey(account));
  } catch {
    // Nothing was stored
  }
}

export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, "0")).join("");
const idOf = (entry) => String(entry._id ?? entry.id);
const singular = (name) => ({ experiences: "experience", educations: "education", skills: "skill", volunteering: "volunteering", media: "media", patents: "patent" })[name] || name.replace(/s$/, "");
const isId = (text) => /^[a-f0-9]{24}$/i.test(text);

// /api/experiences/1/projects/2/tasks -> the list and entry those name
export function locate(store, path) {
  const [section, ...rest] = path.split("/").slice(2);
  const top = store[`/api/${section}`];
  if (!Array.isArray(top?.[section])) return null;

  let list = top[section];
  let listName = section;
  let parent = null;
  let entry = null;
  for (const part of rest) {
    if (isId(part)) {
      entry = list.find((item) => idOf(item) === part);
      if (!entry) return null;
    } else {
      if (!entry) return null;
      parent = entry;
      entry[part] ||= [];
      list = entry[part];
      listName = part;
      entry = null;
    }
  }
  return { list, listName, entry, parent };
}

// Copies the shape of a sibling, with its lists empty, so detail pages open
function newEntry(list, body) {
  const now = new Date().toISOString();
  const lists = Object.fromEntries(Object.entries(list[0] || {}).filter(([, value]) => Array.isArray(value)).map(([key]) => [key, []]));
  return { ...lists, _id: newId(), showInPortfolio: true, showInResume: true, createdAt: now, updatedAt: now, ...body };
}

// After any skill change: the counts, and the server's star rules
// (important skills 4/5 or more, the first 15 important ones 5/5)
const VERY_IMPORTANT = 15;
const tallySkills = (store) => {
  const reply = store["/api/skills"];
  const important = reply.skills
    .filter((skill) => skill.isImportant)
    .sort((a, b) => (a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity) || b.rating - a.rating);
  important.forEach((skill, index) => {
    skill.rating = Math.max(skill.rating, index < VERY_IMPORTANT ? 5 : 4);
  });
  reply.total = reply.skills.length;
  reply.importantCount = important.length;
};

// Proof on a task point, by the server's rules (server/services/resume/proof.js):
// the proof fields sent, cleaned, or { error }. Missing fields read as "none".
const PROOF_STATUSES = ["none", "partly", "proven"];
export const proofOf = (task = {}) => ({
  proofUrl: typeof task.proofUrl === "string" ? task.proofUrl : "",
  proofNote: typeof task.proofNote === "string" ? task.proofNote : "",
  proofStatus: PROOF_STATUSES.includes(task.proofStatus) ? task.proofStatus : "none"
});
function taskProof(body = {}, existing = {}) {
  const fields = {};
  if (body.proofUrl !== undefined) {
    const url = String(body.proofUrl ?? "").trim();
    if (url.length > 2048) return { error: "The proof link can be up to 2048 characters" };
    if (url) {
      let parsed;
      try {
        parsed = new URL(url);
      } catch {
        return { error: "The proof link must be a full web address (https://...)" };
      }
      if (!["http:", "https:"].includes(parsed.protocol)) return { error: "The proof link must start with http:// or https://" };
    }
    fields.proofUrl = url;
  }
  if (body.proofNote !== undefined) {
    const note = String(body.proofNote ?? "").replace(/\s+/g, " ").trim();
    if (note.length > 200) return { error: "The proof note can be up to 200 characters" };
    fields.proofNote = note;
  }
  if (body.proofStatus !== undefined) {
    if (!PROOF_STATUSES.includes(body.proofStatus)) return { error: `The proof status must be one of: ${PROOF_STATUSES.join(", ")}` };
    fields.proofStatus = body.proofStatus;
  }
  const after = { ...proofOf(existing), ...fields };
  if (after.proofStatus === "proven" && !after.proofUrl) return { error: "Add a proof link to mark this point as proven" };
  return { fields };
}

// A write to a list or an entry. Returns the reply, or null if it isn't one
// ({ success: false, status, message } when it's refused).
export function writeEntry(store, method, path, body) {
  const found = locate(store, path);
  if (!found) return null;
  const { list, listName, entry } = found;
  const name = singular(listName);
  const answer = (item) => ({ success: true, [name]: item, item, entry: item, [listName]: list });
  const extra = path.startsWith("/api/skills") || listName === "interests"
    ? { normalizedName: String(body?.name ?? entry?.name ?? "").trim().toLowerCase() }
    : {};
  let result = null;

  // A task point's proof is checked, and a new point starts with none
  if (listName === "tasks" && (method === "post" || method === "patch" || method === "put")) {
    const proof = taskProof(body || {}, entry || {});
    if (proof.error) return { success: false, status: 400, message: proof.error };
    body = { ...body, ...proof.fields, ...(entry ? {} : { ...proofOf(), ...proof.fields }) };
  }

  if (method === "post" && !entry) {
    const item = newEntry(list, { ...body, ...extra, ...(listName === "skills" ? { sortOrder: body?.isImportant ? Date.now() : null, onResume: Boolean(body?.onResume) } : {}) });
    list.push(item);
    result = answer(item);
  } else if (method === "patch" || method === "put") {
    if (entry) {
      // A skill chosen for the resumes is no longer left off them
      const chosen = listName === "skills" && body?.onResume === true ? { showInResume: true } : {};
      Object.assign(entry, body, extra, chosen, { updatedAt: new Date().toISOString() });
      result = answer(entry);
    }
  } else if (method === "delete" && entry) {
    list.splice(list.indexOf(entry), 1);
    result = { success: true, message: "Deleted" };
  }

  if (result && store["/api/skills"]) tallySkills(store);
  return result;
}

// The profile, the summary and the other single records
export function writeRecord(store, method, path, body) {
  const now = new Date().toISOString();

  if (path === "/api/profile" || path.startsWith("/api/profile/")) {
    const reply = store["/api/profile"];
    if (method === "delete") reply.profile = { ...reply.profile, contact: {}, personal: {}, roleDetails: {} };
    else if (path === "/api/profile") reply.profile.contact = { ...reply.profile.contact, ...body?.contact };
    else {
      const part = { contact: "contact", personal: "personal", roles: "roleDetails" }[path.split("/")[3]];
      if (!part) return null;
      reply.profile[part] = { ...reply.profile[part], ...body };
    }
    return { success: true, profile: reply.profile };
  }

  if (path === "/api/summary" || path.startsWith("/api/summary/history/")) {
    const summary = store["/api/summary"].summary;
    const keep = () => summary.content && summary.history.unshift({ _id: newId(), content: summary.content, origin: summary.origin, createdAt: summary.updatedAt });
    const historyId = path.split("/")[4];
    if (historyId) {
      const version = summary.history.find((item) => item._id === historyId);
      if (!version) return null;
      summary.history = summary.history.filter((item) => item !== version);
      if (method === "post") {
        keep();
        summary.content = version.content;
      }
    } else if (method === "delete") {
      keep();
      summary.content = "";
    } else {
      keep();
      summary.content = body?.content ?? "";
      summary.origin = body?.origin ?? "manual";
    }
    summary.updatedAt = now;
    return { success: true, summary };
  }

  if (path === "/api/skills/order" && method === "put") {
    const skills = store["/api/skills"].skills;
    (body?.skillIds || []).forEach((id, index) => {
      const skill = skills.find((item) => item._id === id);
      if (skill) skill.sortOrder = index + 1;
    });
    skills.sort((a, b) => a.sortOrder - b.sortOrder);
    tallySkills(store);
    return { success: true, ...store["/api/skills"], skills };
  }

  // A group of skills chosen for the resumes, or taken off, at once
  if (path === "/api/skills/resume" && method === "patch") {
    const ids = new Set(body?.ids || []);
    const chosen = store["/api/skills"].skills.filter((skill) => ids.has(skill._id));
    chosen.forEach((skill) => Object.assign(skill, { onResume: Boolean(body?.onResume) }, body?.onResume ? { showInResume: true } : {}));
    return { success: true, updated: chosen.length };
  }

  if (path.startsWith("/api/visibility/")) {
    const [, , , section, id] = path.split("/");
    const list = { experience: "experiences", education: "educations" }[section] || section;
    // Several entries at once: { ids, showInPortfolio?, showInResume? }
    if (!id) {
      const { ids = [], ...flags } = body || {};
      const entries = (store[`/api/${list}`]?.[list] || []).filter((entry) => ids.includes(entry._id));
      entries.forEach((entry) => Object.assign(entry, flags));
      return { success: true, updated: entries.length };
    }
    const found = locate(store, `/api/${list}/${id}`);
    if (!found?.entry) return null;
    Object.assign(found.entry, body);
    return { success: true, entry: found.entry };
  }

  if (path.startsWith("/api/portfolio/hero-summaries")) {
    const designId = path.split("/")[4];
    const saved = (store.heroSummaries ||= {});
    if (method === "put") saved[designId] = { text: body?.text ?? "", origin: "user", stale: false };
    else if (designId) saved[designId] = null;
    else Object.keys(store["/api/portfolio/showcase"].portfolio.heroSummaries).forEach((id) => { saved[id] = null; });
    return { success: true, heroSummaries: derivedHeroSummaries(store) };
  }

  if (path.startsWith("/api/admin/users/") && path.split("/").length === 5) {
    const reply = store["/api/admin/users"];
    const user = reply.users.find((item) => item.id === path.split("/")[4]);
    if (!user) return null;
    if (method === "delete") reply.users = reply.users.filter((item) => item !== user);
    else Object.assign(user, body);
    // Making a creator switches them to Pro, as the server does
    if (typeof body?.isCreator === "boolean") user.plan = body.isCreator ? "pro" : "free";
    reply.summary.total = reply.users.length;
    reply.summary.admins = reply.users.filter((item) => item.role === "admin").length;
    reply.summary.disabled = reply.users.filter((item) => item.isDisabled).length;
    return { success: true, user };
  }

  return null;
}

// The combined views: the same shapes the server's resume data builder makes
const when = (month, year) => (year ? { month: month || null, year } : null);
const byOrder = (list = []) => [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
// Each point with its fixed id and proof, as the server's resume data has them
const pointsOf = (tasks) => byOrder(tasks).map((task) => ({ id: String(task._id ?? task.id), text: task.description, ...proofOf(task) }));
const dateValue = (date) => (date ? date.year * 12 + (date.month || 12) : 0);
const newestFirst = (a, b) => (b.current - a.current) || (dateValue(b.end) - dateValue(a.end)) || (dateValue(b.start) - dateValue(a.start));
const newestDateFirst = (a, b) => dateValue(b.date) - dateValue(a.date);
const fromCalendar = (value) => (typeof value === "string" && /^\d{4}-\d{2}/.test(value) ? { month: Number(value.slice(5, 7)), year: Number(value.slice(0, 4)) } : null);

const nestedProject = (project, source) => ({
  id: project._id,
  title: project.title,
  role: "",
  source,
  start: when(project.startMonth, project.startYear),
  end: when(project.endMonth, project.endYear),
  current: false,
  description: project.description || "",
  bullets: byOrder(project.tasks).map((task) => task.description),
  points: pointsOf(project.tasks),
  skills: byOrder(project.skills).map((skill) => skill.name),
  link: ""
});

const LANGUAGE_ORDER = ["Native", "Fluent", "Professional", "Intermediate", "Basic"];

// "Master of Science, Example University" (as testScoreRules.associationLabel)
function associatedName(store, item) {
  if (!item.associatedKind) return "";
  const list = item.associatedKind === "education" ? store["/api/educations"]?.educations : store["/api/experiences"]?.experiences;
  const entry = (list || []).find((candidate) => candidate._id === item.associatedId);
  if (!entry) return "";
  return item.associatedKind === "education"
    ? [entry.degree, entry.institution].filter(Boolean).join(", ") || entry.institution || ""
    : [entry.jobTitle || entry.title, entry.organization].filter(Boolean).join(" at ");
}

export function gather(store, audience) {
  // Left out, the audience keeps every entry
  const shown = (entry) => (audience === "portfolio" ? entry?.showInPortfolio !== false : audience === "resume" ? entry?.showInResume !== false : true);
  const list = (name) => (store[`/api/${name}`]?.[name] || []).filter(shown);
  const contact = store["/api/profile"]?.profile?.contact || {};
  const account = store["/api/auth/me"].user;
  const allProjects = [];

  const experiences = list("experiences").map((item) => {
    const projects = (item.projects || []).filter(shown);
    projects.forEach((project) => allProjects.push(nestedProject(project, `${item.jobTitle} · ${item.organization}`)));
    return {
      id: item._id,
      title: item.jobTitle,
      organization: item.organization,
      location: item.location || "",
      employmentType: item.employmentType || "",
      start: when(item.startMonth, item.startYear),
      end: item.currentlyWorking ? null : when(item.endMonth, item.endYear),
      current: Boolean(item.currentlyWorking),
      summary: item.summary || "",
      highlights: item.highlights || "",
      bullets: byOrder(item.tasks).map((task) => task.description),
      points: pointsOf(item.tasks),
      skills: byOrder(item.skills).map((skill) => skill.name),
      projects: projects.map((project) => ({ title: project.title, description: project.description || "", tasks: byOrder(project.tasks).map((task) => task.description) }))
    };
  }).sort(newestFirst);

  const educations = list("educations").map((item) => {
    (item.projects || []).filter(shown).forEach((project) => allProjects.push(nestedProject(project, `${item.degree || "Education"} · ${item.institution}`)));
    return {
      id: item._id,
      institution: item.institution,
      degree: item.degree || "",
      fieldOfStudy: item.fieldOfStudy || "",
      location: item.location || "",
      start: when(item.startMonth, item.startYear),
      end: item.currentlyStudying ? null : when(item.endMonth, item.endYear),
      current: Boolean(item.currentlyStudying),
      grade: item.grade || "",
      description: item.description || "",
      bullets: byOrder(item.tasks).map((task) => task.description),
      points: pointsOf(item.tasks),
      courses: byOrder(item.courses).map((course) => course.name)
    };
  }).sort(newestFirst);

  list("projects").forEach((project) => {
    const links = byOrder(project.links);
    allProjects.push({
      id: project._id,
      title: project.title,
      role: project.role || "Creator/Developer",
      source: `${project.projectType || "Personal"} project`,
      start: when(project.startMonth, project.startYear),
      end: project.ongoing ? null : when(project.endMonth, project.endYear),
      current: Boolean(project.ongoing),
      description: project.description || "",
      bullets: byOrder(project.tasks).map((task) => task.description),
      points: pointsOf(project.tasks),
      skills: [],
      link: (links.find((link) => ["GitHub", "Demo"].includes(link.linkType)) || links[0])?.url || "",
      featured: Boolean(project.featured)
    });
  });

  return {
    contact: {
      name: [contact.firstName, contact.middleName, contact.lastName, contact.suffix].filter(Boolean).join(" ") || account.username,
      email: contact.email || account.email,
      phone: contact.phoneNumber || "",
      location: [contact.city, contact.stateProvince, contact.country].filter(Boolean).join(", "),
      linkedin: contact.linkedinUrl || "",
      github: contact.githubUrl || "",
      portfolio: contact.portfolioUrl || ""
    },
    summary: store["/api/summary"]?.summary?.content || "",
    experiences,
    educations,
    projects: allProjects.sort((a, b) => (Boolean(b.featured) - Boolean(a.featured)) || newestFirst(a, b)),
    skills: list("skills")
      .sort((a, b) => (Boolean(b.isImportant) - Boolean(a.isImportant)) || ((a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity)) || (b.rating - a.rating))
      .map((skill) => ({ id: skill._id, name: skill.name, skillType: skill.skillType, rating: skill.rating, isImportant: Boolean(skill.isImportant), onResume: Boolean(skill.onResume) })),
    certifications: list("certifications").map((item) => ({ id: item._id, title: item.name, subtitle: item.issuingOrganization || "", date: when(item.issueMonth, item.issueYear), detail: item.credentialId ? `Credential ID ${item.credentialId}` : "" })).sort(newestDateFirst),
    achievements: list("achievements").map((item) => ({ id: item._id, title: item.title, subtitle: [item.issuer, item.result].filter(Boolean).join(", "), date: when(item.month, item.year), description: item.description || "", featured: Boolean(item.featured) })).sort((a, b) => (b.featured - a.featured) || newestDateFirst(a, b)),
    volunteering: list("volunteering").map((item) => ({ id: item._id, title: item.role, subtitle: item.organization, cause: item.cause || "", start: when(item.startMonth, item.startYear), end: item.currentlyVolunteering ? null : when(item.endMonth, item.endYear), current: Boolean(item.currentlyVolunteering), description: item.description || "" })).sort(newestFirst),
    publications: list("publications").map((item) => ({ id: item._id, title: item.title, subtitle: item.publisher || "", date: fromCalendar(item.publishedOn), detail: item.url || "" })).sort(newestDateFirst),
    patents: list("patents").map((item) => ({ id: item._id, title: item.title, subtitle: [item.patentNumber, item.status].filter(Boolean).join(", "), date: fromCalendar(item.date), detail: item.url || "" })).sort(newestDateFirst),
    interests: list("interests").map((item) => ({ id: item._id, title: item.name, subtitle: item.category || "" })),
    courses: list("courses").map((item) => ({ id: item._id, title: item.name, subtitle: item.provider || "", date: when(item.completedMonth, item.completedYear), detail: item.certificateUrl || "", skills: item.skills || [], description: item.description || "" })).sort(newestDateFirst),
    // Strongest first: "Spanish – Fluent"
    languages: list("languages").map((item) => ({ id: item._id, title: item.name, subtitle: item.proficiency || "", detail: item.note || "" }))
      .sort((a, b) => LANGUAGE_ORDER.indexOf(a.subtitle) - LANGUAGE_ORDER.indexOf(b.subtitle)),
    // "GRE General Test" – "332/340", with the degree or job it belongs to
    testScores: list("testScores").map((item) => ({ id: item._id, title: item.title, subtitle: item.score, date: when(item.testMonth, item.testYear), detail: associatedName(store, item), description: item.description || "" })).sort(newestDateFirst)
  };
}

function derivedHeroSummaries(store) {
  const recorded = store["/api/portfolio/showcase"].portfolio.heroSummaries || {};
  const merged = { ...recorded, ...store.heroSummaries };
  return Object.fromEntries(Object.entries(merged).filter(([, value]) => value));
}

function showcase(store, audience) {
  const portfolio = gather(store, audience);
  const roles = store["/api/profile"]?.profile?.roleDetails || {};
  const contact = store["/api/profile"]?.profile?.contact || {};
  const shown = (item) => (audience === "portfolio" ? item.showInPortfolio !== false : item.showInResume !== false);

  return {
    success: true,
    portfolio: {
      ...portfolio,
      hasProfile: Boolean(contact.firstName || contact.lastName || contact.phoneNumber || contact.city || contact.linkedinUrl || contact.githubUrl || contact.portfolioUrl),
      headline: roles.headline?.trim() || portfolio.experiences[0]?.title || "",
      heroSummaries: derivedHeroSummaries(store),
      openTo: {
        roleTargeting: roles.roleTargeting || "",
        employmentTypes: roles.employmentTypes || [],
        workplaceTypes: roles.workplaceTypes || [],
        industries: roles.industries || [],
        services: roles.services || [],
        locations: roles.locations || []
      },
      recommendations: (store["/api/recommendations"]?.recommendations || [])
        .filter((item) => item.visibility !== "Private" && shown(item))
        .map((item) => ({
          id: item._id,
          kind: item.kind,
          name: [item.firstName, item.lastName].filter(Boolean).join(" "),
          relationship: item.relationship,
          title: item.recommenderTitle || "",
          organization: item.recommenderOrganization || "",
          text: item.text || "",
          date: item.year ? { month: item.month || null, year: item.year } : null,
          featured: Boolean(item.featured)
        }))
        .sort((a, b) => (b.featured - a.featured) || ((b.date?.year || 0) - (a.date?.year || 0)))
    }
  };
}

function overview(store) {
  const count = (name) => store[`/api/${name}`]?.[name]?.length || 0;
  const profile = store["/api/profile"]?.profile;
  const hasValue = (value) => (value && typeof value === "object" ? Object.values(value).some(hasValue) : Boolean(value));
  const sections = {
    experience: count("experiences"),
    education: count("educations"),
    projects: count("projects"),
    skills: count("skills"),
    certifications: count("certifications"),
    recommendations: count("recommendations"),
    volunteering: count("volunteering"),
    achievements: count("achievements"),
    interests: count("interests"),
    courses: count("courses"),
    languages: count("languages"),
    testScores: count("testScores"),
    publications: count("publications"),
    patents: count("patents"),
    profile: hasValue({ contact: profile?.contact, personal: profile?.personal }) ? 1 : 0,
    summary: store["/api/summary"]?.summary?.content?.trim() ? 1 : 0
  };
  const core = ["profile", "summary", "experience", "education", "skills", "projects"];
  const filled = core.filter((key) => sections[key] > 0);
  return { success: true, sections, completeness: { filled: filled.length, total: core.length, missing: core.filter((key) => !sections[key]) } };
}

// A GET: a combined view, a list or entry from the store, or a recorded reply
export function readReply(store, path, search) {
  if (store["/api/portfolio/overview"]) {
    if (path === "/api/portfolio/overview") return overview(store);
    if (path === "/api/portfolio/showcase") return showcase(store, search.includes("for=resume") ? "resume" : "portfolio");
    if (path === "/api/resume/sources") return { ...store[path], sources: gather(store, "resume") };

    const found = locate(store, path);
    if (found && !isId(path.split("/").at(-1))) return { ...store[path], success: true, [found.listName]: found.list };
    if (found?.entry) return { success: true, [singular(found.listName)]: found.entry };
  }
  return store[`${path}${search}`] ?? store[path];
}
