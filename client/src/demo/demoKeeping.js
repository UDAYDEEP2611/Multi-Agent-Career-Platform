import { hasEntitlement, limitsFor, planSummary } from "../../../server/services/billing/plans";
import { compareLines, contentHashOf, byteLength, documentLines, documentSummary, documentTitle, groupKeyOf, groupVersions, jobOf } from "../../../server/services/billing/documents";
import { buildAnalytics } from "../../../server/services/billing/careerAnalytics";
import { newId } from "./demoStore";

// Storage, temporary results and Save for future review in the demo, by the
// server's rules (server/services/billing/): the plan's storage and retention,
// saved items that never expire, resume and letter versions, and career
// analytics. Sizes are estimated from the demo's own records (as JSON); the
// full app measures them in MongoDB.

const HOUR = 60 * 60 * 1000;
const MB = 1024 * 1024;
const MAX_DOCUMENTS = 200;
const iso = (value) => (value ? new Date(value).toISOString() : null);
const forJob = (title, company) => [title, company && `at ${company}`].filter(Boolean).join(" ");
const ok = (body, status = 200) => ({ status, body: { success: true, ...body } });
const fail = (status, message, extra = {}) => ({ status, body: { success: false, message, ...extra } });
const ID = /^[a-f0-9]{24}$/i;

export const limitsOf = (store) => limitsFor(store.subscription, "demo");
export const entitled = (store, name) => hasEntitlement(store.subscription, name, "demo");
// A new temporary result's expiry, from the plan
export const expiryFor = (store, now = Date.now()) => new Date(now + limitsOf(store).retentionHours * HOUR).toISOString();
const live = (item, now = Date.now()) => !item.expiresAt || new Date(item.expiresAt).getTime() > now;

// ---- The demo's records ----------------------------------------------------

// Match reports: the sample jobs count as saved; the rest are kept for the plan's
// retention unless saved (older entries without an expiry: from when they were made)
const reportsOf = (store) => {
  for (const log of store.jobLogs || []) {
    if (log.sample) log.expiresAt = null;
    else if (log.expiresAt === undefined) log.expiresAt = new Date(new Date(log.createdAt).getTime() + 72 * HOUR).toISOString();
  }
  store.jobLogs = (store.jobLogs || []).filter((log) => live(log));
  return store.jobLogs;
};
const prepsOf = (store) => {
  const reply = (store["/api/career-prep/interview"] ||= { preps: [] });
  reply.preps = reply.preps.filter((item) => live(item));
  return reply.preps;
};
const plansOf = (store) => {
  const reply = (store["/api/career-prep/plans"] ||= { plans: [] });
  reply.plans = reply.plans.filter((item) => live(item));
  return reply.plans;
};
const documentsOf = (store) => {
  store.documents = (store.documents || []).filter((item) => live(item));
  return store.documents;
};

// Cleared on read, as the TTL index does on the server
export const sweep = (store) => {
  reportsOf(store);
  prepsOf(store);
  plansOf(store);
  documentsOf(store);
};

const KINDS = {
  "match-report": {
    label: "Job match report",
    list: reportsOf,
    idOf: (doc) => doc.id,
    title: (doc) => forJob(doc.jobTitle, doc.company) || doc.fileName,
    detail: (doc) => `${doc.overall ?? "–"}% match · ATS ${doc.atsScore ?? "–"} · ${doc.sample ? "Sample job" : doc.fileName}`,
    link: (doc) => `/dashboard/resume-match/logs/${doc.id}`,
    category: "reports"
  },
  interview: {
    label: "Interview session",
    list: prepsOf,
    idOf: (doc) => doc._id,
    title: (doc) => doc.title,
    detail: (doc) => (doc.mode === "study" ? "Study questions" : doc.role ? `Interview set · ${doc.role}` : "Interview set"),
    link: (doc) => `/dashboard/career-prep?${doc.mode === "study" ? "tab=study&" : ""}prep=${doc._id}`,
    category: "interviews"
  },
  "skill-plan": {
    label: "Skill gap plan",
    list: plansOf,
    idOf: (doc) => doc._id,
    title: (doc) => doc.title,
    detail: (doc) => (doc.target ? `For ${doc.target}` : "Skill gap plan"),
    link: (doc) => `/dashboard/career-prep?tab=skills&plan=${doc._id}`,
    category: "interviews"
  },
  document: {
    label: "Document",
    list: documentsOf,
    idOf: (doc) => doc._id,
    title: (doc) => doc.label || doc.title || (doc.kind === "resume" ? "Resume" : "Cover letter"),
    detail: (doc) => [doc.kind === "resume" ? "Resume" : "Cover letter", forJob(doc.job?.title, doc.job?.company)].filter(Boolean).join(" · "),
    link: (doc) => (doc.kind === "resume" ? `/dashboard/resume?document=${doc._id}` : `/dashboard/cover-letter?document=${doc._id}`),
    category: "documents"
  }
};

const sizeOf = (value) => byteLength(value);

// The portfolio's own records, by the store's list replies (each record
// once: entries' sub-lists and page views are left out)
const CATEGORY_OF = {
  profile: "profile", summary: "profile", "hero-summaries": "profile",
  experiences: "career", educations: "career",
  skills: "skills", certifications: "skills", courses: "skills", languages: "skills", "test-scores": "skills",
  projects: "work", achievements: "work", volunteering: "work", recommendations: "work", publications: "work", patents: "work", interests: "work",
  "resume-settings": "documents", "custom-designs": "documents",
  applications: "applications",
  chat: "udovra", memory: "udovra", knowledge: "udovra"
};
const CATEGORY_LABELS = {
  profile: "Profile and summary",
  career: "Experience and education",
  skills: "Skills and certifications",
  work: "Projects, achievements and volunteering",
  documents: "Resumes, CVs and cover letters",
  applications: "Job applications",
  reports: "Job match and ATS reports",
  interviews: "Interview sessions and skill plans",
  udovra: "Udovra content"
};

// -> { persistentBytes, temporaryBytes, temporaryItems, records, categories }
export function measure(store) {
  sweep(store);
  const rows = new Map(Object.entries(CATEGORY_LABELS).map(([id, label]) => [id, { id, label, bytes: 0, records: 0, temporaryBytes: 0, temporaryRecords: 0 }]));
  let persistentBytes = 0;
  let temporaryBytes = 0;
  let temporaryItems = 0;
  let records = 0;

  for (const [key, value] of Object.entries(store)) {
    const match = key.match(/^\/api\/([a-z-]+)$/);
    const category = match && CATEGORY_OF[match[1]];
    if (!category || !value || typeof value !== "object") continue;
    const list = Object.values(value).find(Array.isArray);
    const count = list ? list.length : 1;
    const bytes = sizeOf(value);
    const row = rows.get(category);
    row.bytes += bytes;
    row.records += count;
    persistentBytes += bytes;
    records += count;
  }

  for (const spec of Object.values(KINDS)) {
    for (const doc of spec.list(store)) {
      const bytes = sizeOf(doc);
      const row = rows.get(spec.category);
      if (doc.expiresAt) {
        row.temporaryBytes += bytes;
        row.temporaryRecords += 1;
        temporaryBytes += bytes;
        temporaryItems += 1;
      } else {
        row.bytes += bytes;
        row.records += 1;
        persistentBytes += bytes;
        records += 1;
      }
    }
  }
  return { persistentBytes, temporaryBytes, temporaryItems, records, categories: [...rows.values()].filter((row) => row.records || row.temporaryRecords) };
}

const warningLevel = (ratio) => (ratio >= 1 ? "full" : ratio >= 0.9 ? "critical" : ratio >= 0.75 ? "warning" : "ok");

export function storageOf(store) {
  const usage = measure(store);
  const limits = limitsOf(store);
  const ratio = limits.storageBytes ? usage.persistentBytes / limits.storageBytes : 0;
  return {
    usedBytes: usage.persistentBytes,
    limitBytes: limits.storageBytes,
    remainingBytes: Math.max(0, limits.storageBytes - usage.persistentBytes),
    percent: Math.round(ratio * 1000) / 10,
    level: warningLevel(ratio),
    overQuota: usage.persistentBytes >= limits.storageBytes,
    records: usage.records,
    temporary: { usedBytes: usage.temporaryBytes, limitBytes: limits.temporaryBytes, items: usage.temporaryItems, maxItems: limits.temporaryItems, retentionHours: limits.retentionHours },
    categories: usage.categories
  };
}

// Whether a new temporary result fits the plan's temporary allowance
export function temporaryRoom(store, estimate = 32 * 1024) {
  const usage = measure(store);
  const limits = limitsOf(store);
  if (usage.temporaryItems >= limits.temporaryItems || usage.temporaryBytes + estimate > limits.temporaryBytes) {
    return fail(413, `Your unsaved results are full (${limits.temporaryItems} items or ${Math.round(limits.temporaryBytes / MB)} MB). Save the ones you want to keep, or delete some, then try again.`, { code: "TEMPORARY_FULL", storage: storageOf(store) });
  }
  return null;
}

// Udovra's daily allowance in the demo: counted in this browser
const today = (now = new Date()) => now.toISOString().slice(0, 10);
const resetsAt = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
export function udovraOf(store) {
  const limit = limitsOf(store).udovraDaily;
  const used = store.usage?.day === today() ? store.usage.udovra : 0;
  return { used, limit, remaining: Math.max(0, limit - used), resetsAt: resetsAt() };
}
// Takes one request, or the 429 reply when the day's allowance is used
export function takeUdovra(store) {
  const { used, limit } = udovraOf(store);
  if (used >= limit) {
    return fail(429, `You've used today's ${limit} Udovra requests on your plan. They reset at midnight UTC${planSummary(store.subscription, "demo").plan === "pro" ? "" : ", or upgrade to Pro for more"}.`, { code: "UDOVRA_DAILY_LIMIT", udovra: udovraOf(store) });
  }
  store.usage = { day: today(), udovra: used + 1 };
  return null;
}

// ---- Documents -------------------------------------------------------------

// A built resume or letter, kept as a temporary document -> its summary
export function recordGenerated(store, account, kind, content, job) {
  const list = documentsOf(store);
  const cleanJob = jobOf(job);
  const now = new Date().toISOString();
  const doc = {
    _id: newId(),
    kind,
    title: documentTitle(kind, content, cleanJob),
    job: cleanJob,
    groupKey: groupKeyOf(account, kind, cleanJob),
    label: "",
    content,
    contentHash: contentHashOf(content),
    restoredFrom: "",
    createdAt: now,
    expiresAt: expiryFor(store),
    savedAt: null
  };
  list.push(doc);
  // The oldest unsaved ones give way first
  while (list.length > MAX_DOCUMENTS) {
    const oldest = list.findIndex((item) => item.expiresAt);
    list.splice(oldest >= 0 ? oldest : 0, 1);
  }
  return documentSummary(doc);
}

const itemView = (kind, doc) => ({
  kind,
  id: String(KINDS[kind].idOf(doc)),
  type: KINDS[kind].label,
  ...(kind === "document" ? { documentKind: doc.kind } : {}),
  title: KINDS[kind].title(doc) || KINDS[kind].label,
  detail: KINDS[kind].detail(doc),
  link: KINDS[kind].link(doc),
  createdAt: iso(doc.createdAt),
  expiresAt: iso(doc.expiresAt),
  savedAt: iso(doc.savedAt),
  saved: !doc.expiresAt,
  bytes: sizeOf(doc)
});

const fullReply = (store) => {
  const storage = storageOf(store);
  const limits = limitsOf(store);
  return fail(413, `This doesn't fit: your ${Math.round(limits.storageBytes / MB)} MB of storage is full. Delete something you no longer need, or upgrade for more space.`, { code: "STORAGE_FULL", storage });
};
const fits = (store, size) => {
  const { usedBytes, limitBytes } = storageOf(store);
  return usedBytes + size <= limitBytes;
};

function saveDocument(store, doc, body) {
  const key = doc.kind === "resume" ? "resume" : "letter";
  let content = null;
  if (body?.content !== undefined) {
    content = body.content;
    if (!content || typeof content !== "object" || Array.isArray(content) || !content[key] || typeof content[key] !== "object") {
      return { reply: fail(400, doc.kind === "resume" ? "Send the resume to save." : "Send the letter to save.") };
    }
  }
  const list = documentsOf(store);
  const hash = content ? contentHashOf(content) : doc.contentHash || contentHashOf(doc.content);
  const same = list.find((item) => item !== doc && item.kind === doc.kind && item.groupKey && item.groupKey === doc.groupKey && item.contentHash === hash && !item.expiresAt);

  if (!doc.expiresAt) {
    if (!content || hash === doc.contentHash) return { doc, alreadySaved: true };
    if (same) return { doc: same, duplicateOf: same._id };
    if (!fits(store, Math.round(byteLength(content) * 1.4) + 1024)) return { reply: fullReply(store) };
    const version = { ...doc, _id: newId(), label: "", content, contentHash: hash, restoredFrom: "", createdAt: new Date().toISOString(), expiresAt: null, savedAt: new Date().toISOString() };
    list.push(version);
    return { doc: version, newVersion: true };
  }
  if (same) {
    list.splice(list.indexOf(doc), 1);
    return { doc: same, duplicateOf: same._id };
  }
  if (content) doc.content = content;
  doc.contentHash = hash;
  return null;
}

// /api/saved...: { status, body } or null
function savedReply(store, method, path, body) {
  const parts = path.split("/").slice(3);
  if (method === "get" && parts[0] === "storage") return ok({ storage: storageOf(store), plan: planSummary(store.subscription, "demo"), udovra: udovraOf(store) });
  if (method === "get" && !parts.length) {
    const items = Object.entries(KINDS).flatMap(([kind, spec]) => spec.list(store).map((doc) => itemView(kind, doc)));
    items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return ok({ items, storage: storageOf(store) });
  }
  const [kind, id, action] = parts;
  const spec = KINDS[kind];
  if (!spec || !id) return null;
  const doc = spec.list(store).find((item) => String(spec.idOf(item)) === id);
  if (!doc) return fail(404, "This item wasn't found. It may have expired or been deleted.");

  if (method === "post" && !action) {
    let outcome = kind === "document" ? saveDocument(store, doc, body) : null;
    if (outcome?.reply) return outcome.reply;
    if (!outcome) {
      if (!doc.expiresAt) outcome = { doc, alreadySaved: true };
      else if (!fits(store, sizeOf(doc))) return fullReply(store);
      else {
        doc.expiresAt = null;
        doc.savedAt = new Date().toISOString();
        outcome = { doc };
      }
    }
    return ok({
      item: itemView(kind, outcome.doc),
      ...(kind === "document" ? { document: documentSummary(outcome.doc) } : {}),
      ...(outcome.alreadySaved ? { alreadySaved: true } : {}),
      ...(outcome.duplicateOf ? { duplicateOf: outcome.duplicateOf } : {}),
      ...(outcome.newVersion ? { newVersion: true } : {}),
      storage: storageOf(store)
    });
  }
  if (method === "delete" && !action) {
    const list = spec.list(store);
    list.splice(list.indexOf(doc), 1);
    return ok({ storage: storageOf(store) });
  }
  if (method === "get" && action === "export") {
    const { _id, id: ownId, ...rest } = doc;
    const name = `${(spec.title(doc) || kind).replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_").slice(0, 80) || "item"}.json`;
    return { status: 200, file: { name, text: JSON.stringify({ type: spec.label, id: String(_id || ownId), exportedAt: new Date().toISOString(), ...rest }, null, 2) } };
  }
  return null;
}

// /api/documents...: { status, body } or null
function documentsReply(store, method, path, body, query) {
  const parts = path.split("/").slice(3);
  const list = documentsOf(store);
  const pro = entitled(store, "resumeVersions");
  const needsPro = () => fail(403, "Resume and letter version history is part of the Pro plan.", { code: "PRO_REQUIRED", entitlement: "resumeVersions" });

  if (method === "get" && !parts.length) {
    const docs = list.filter((doc) => !query.kind || doc.kind === query.kind).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return ok({ documents: docs.map(documentSummary) });
  }
  if (method === "get" && parts[0] === "versions") {
    if (!pro) return needsPro();
    return ok({ groups: groupVersions(list.filter((doc) => !doc.expiresAt && (!query.kind || doc.kind === query.kind))) });
  }
  const [id, action, otherId] = parts;
  if (!ID.test(id || "")) return null;
  const doc = list.find((item) => item._id === id);
  if (!doc) return fail(404, "This document wasn't found. It may have expired or been deleted.");
  if (method === "get" && !action) return ok({ document: documentSummary(doc), content: doc.content });
  if (!pro) return needsPro();
  if (method === "get" && action === "compare") {
    const other = list.find((item) => item._id === otherId);
    if (!other) return fail(404, "This document wasn't found. It may have expired or been deleted.");
    if (other.kind !== doc.kind) return fail(400, "Compare a resume with a resume, or a letter with a letter.");
    const [before, after] = [doc, other].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    return ok({ before: documentSummary(before), after: documentSummary(after), ...compareLines(documentLines(before.kind, before.content), documentLines(after.kind, after.content)) });
  }
  if (method === "post" && action === "restore") return ok({ document: documentSummary(doc), content: doc.content });
  if (method === "patch" && !action) {
    const label = typeof body?.label === "string" ? body.label.replace(/\s+/g, " ").trim().slice(0, 80) : null;
    if (label === null) return fail(400, "Send a label (up to 80 characters).");
    doc.label = label;
    return ok({ document: documentSummary(doc) });
  }
  return null;
}

// /api/analytics (Pro)
function analyticsReply(store) {
  if (!entitled(store, "careerAnalytics")) return fail(403, "Career analytics are part of the Pro plan.", { code: "PRO_REQUIRED", entitlement: "careerAnalytics" });
  sweep(store);
  return ok({
    analytics: buildAnalytics({
      applications: store["/api/applications"]?.applications || [],
      reports: reportsOf(store),
      preps: prepsOf(store),
      documents: documentsOf(store),
      plans: plansOf(store)
    })
  });
}

export function keepingReply(store, method, path, body = {}, query = {}) {
  if (path === "/api/saved" || path.startsWith("/api/saved/")) return savedReply(store, method, path, body);
  if (path === "/api/documents" || path.startsWith("/api/documents/")) return documentsReply(store, method, path, body, query);
  if (path === "/api/analytics" && method === "get") return analyticsReply(store);
  return null;
}

// Upgrading: unsaved results get the longer retention (never shorter)
export function extendRetention(store) {
  const hours = limitsOf(store).retentionHours;
  let extended = 0;
  for (const spec of Object.values(KINDS)) {
    for (const doc of spec.list(store)) {
      if (!doc.expiresAt) continue;
      const longer = new Date(new Date(doc.createdAt).getTime() + hours * HOUR);
      if (longer > new Date(doc.expiresAt)) {
        doc.expiresAt = longer.toISOString();
        extended += 1;
      }
    }
  }
  return extended;
}
