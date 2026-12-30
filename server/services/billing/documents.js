const crypto = require("crypto");

// Resumes and cover letters kept as documents (models/GeneratedDocument.js):
// grouping versions by job, reading them as lines of text, and comparing two
// versions line by line. Pure functions, shared with the demo.

const clean = (value, max) => String(value || "").replace(/\s+/g, " ").trim().slice(0, max);

// { title, company, applicationId } -> the same, tidied
const jobOf = (job = {}) => ({
  title: clean(job.title, 120),
  company: clean(job.company, 80),
  applicationId: /^[a-f0-9]{24}$/i.test(String(job.applicationId || "")) ? String(job.applicationId) : ""
});

const sha256 = (text) => (typeof crypto.createHash === "function"
  ? crypto.createHash("sha256").update(text).digest("hex")
  : null);

// Versions for the same job share a key: a Job Tracker card, else the job
// title and company. Hashed with the account, so it names no job in the clear.
function groupKeyOf(userId, kind, job) {
  const { title, company, applicationId } = jobOf(job);
  const name = applicationId ? `app:${applicationId}` : title || company ? `job:${title.toLowerCase()}|${company.toLowerCase()}` : "";
  return name ? sha256(`${userId}:${kind}:${name}`) || `${kind}:${name}`.slice(0, 64) : "";
}

// The same content as JSON with keys in order, so equal content hashes alike
function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

const contentHashOf = (content) => sha256(stableJson(content)) || "";

const byteLength = (content) => new TextEncoder().encode(JSON.stringify(content ?? null)).length;

// Parts of a built resume that aren't its text (the build's working data)
const SKIP = new Set(["_id", "id", "aiUsed", "steps", "notes", "progress", "review", "match", "requirements", "keywords", "weights", "ai", "job", "keywordsWoven", "addedSkills", "summaryOptions", "design", "showContact"]);

// What a document says, as lines, for comparing versions
function documentLines(kind, content) {
  const lines = [];
  const walk = (value, depth = 0) => {
    if (depth > 8 || lines.length > 2000 || value === null || value === undefined) return;
    if (typeof value === "string") {
      for (const line of value.split(/\n+/)) if (line.trim()) lines.push(line.trim());
    } else if (typeof value === "number") {
      return;
    } else if (Array.isArray(value)) {
      value.forEach((item) => walk(item, depth + 1));
    } else if (typeof value === "object") {
      for (const [key, item] of Object.entries(value)) if (!SKIP.has(key)) walk(item, depth + 1);
    }
  };
  // A built resume is { resume, match, ... }; a letter is { letter, ... }
  walk(kind === "resume" ? content?.resume ?? content : content?.letter ?? content);
  return lines;
}

// Line-by-line comparison (longest common subsequence)
// -> { lines: [{ type: "same" | "added" | "removed", text }], added, removed }
function compareLines(before, after) {
  const a = before.slice(0, 1500);
  const b = after.slice(0, 1500);
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const lines = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({ type: "same", text: a[i] });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      lines.push({ type: "removed", text: a[i] });
      i += 1;
    } else {
      lines.push({ type: "added", text: b[j] });
      j += 1;
    }
  }
  while (i < a.length) lines.push({ type: "removed", text: a[i++] });
  while (j < b.length) lines.push({ type: "added", text: b[j++] });
  return {
    lines,
    added: lines.filter((line) => line.type === "added").length,
    removed: lines.filter((line) => line.type === "removed").length
  };
}

// A document in a list (no content)
const documentSummary = (doc) => ({
  id: String(doc._id || doc.id),
  kind: doc.kind,
  title: doc.title || "",
  job: jobOf(doc.job),
  groupKey: doc.groupKey || "",
  label: doc.label || "",
  restoredFrom: doc.restoredFrom || "",
  createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : null,
  expiresAt: doc.expiresAt ? new Date(doc.expiresAt).toISOString() : null,
  savedAt: doc.savedAt ? new Date(doc.savedAt).toISOString() : null,
  saved: !doc.expiresAt
});

// A resume's or letter's title for lists
function documentTitle(kind, content, job) {
  const { title, company } = jobOf(job);
  const name = clean(content?.resume?.contact?.name || content?.letter?.name || content?.letter?.signature || "", 80);
  const what = kind === "resume" ? "Resume" : "Cover letter";
  const forJob = [title, company && `at ${company}`].filter(Boolean).join(" ");
  return clean([name, forJob ? `${what} for ${forJob}` : what].filter(Boolean).join(" · "), 200);
}

// Saved versions grouped by job, newest first:
// [{ groupKey, job, kind, versions: [summary] }]
function groupVersions(docs) {
  const groups = new Map();
  for (const doc of docs) {
    const summary = documentSummary(doc);
    const key = summary.groupKey || `single:${summary.id}`;
    if (!groups.has(key)) groups.set(key, { groupKey: summary.groupKey, job: summary.job, kind: summary.kind, versions: [] });
    groups.get(key).versions.push(summary);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, versions: group.versions.sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt))) }))
    .sort((x, y) => String(y.versions[0].createdAt).localeCompare(String(x.versions[0].createdAt)));
}

module.exports = {
  jobOf,
  groupKeyOf,
  stableJson,
  contentHashOf,
  byteLength,
  documentLines,
  compareLines,
  documentSummary,
  documentTitle,
  groupVersions
};
