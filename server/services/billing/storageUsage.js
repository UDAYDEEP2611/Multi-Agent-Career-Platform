const mongoose = require("mongoose");
const { userDbName } = require("../../utils/userDatabase");

// How much a person's saved data takes, measured the way MongoDB stores it:
// the BSON size of each record (encrypted fields included, as stored), plus
// the files they uploaded. Nothing is set aside in advance; the plan's quota
// (8 or 15 MB) is checked against what is really there.
//
// Temporary results (records with expiresAt, plugins/retention.js) are
// counted apart, against their own smaller allowance, so they can't stand in
// for saved storage.

const { BSON } = mongoose.mongo;

// What each collection holds, for the Storage page
const CATEGORIES = [
  { id: "profile", label: "Profile and summary", collections: ["profiles", "summaries", "hero_summaries"] },
  { id: "career", label: "Experience and education", collections: ["experiences", "educations"] },
  { id: "skills", label: "Skills and certifications", collections: ["user_skills", "user_skill_quotas", "skill_associations", "certifications", "courses", "languages", "test_scores"] },
  { id: "work", label: "Projects, achievements and volunteering", collections: ["projects", "activity_achievements", "volunteering", "recommendations", "publications", "patents", "interests"] },
  { id: "documents", label: "Resumes, CVs and cover letters", collections: ["generated_documents", "resume_settings", "custom_designs"] },
  { id: "applications", label: "Job applications", collections: ["job_applications"] },
  { id: "reports", label: "Job match and ATS reports", collections: ["resume_match_logs"] },
  { id: "interviews", label: "Interview sessions and skill plans", collections: ["interview_preps", "skill_plans"] },
  { id: "udovra", label: "Udovra content", collections: ["chat_threads", "agent_memory", "knowledge_documents", "drafts"] }
];
const OTHER = { id: "other", label: "Other records" };

// Records the app keeps for its own work, not the person's content: the
// activity log (cleared after a year), undo history and usage signals
const NOT_COUNTED = new Set(["activity_log", "agent_changes", "intent_events"]);

const categoryOf = new Map(CATEGORIES.flatMap((category) => category.collections.map((name) => [name, category])));

// Uploaded files are kept outside the database; records hold { key, size }
const FILE_KEY = /^[a-z0-9-]+\/[A-Za-z0-9_.-]+$/;
function fileBytes(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 8) return 0;
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + fileBytes(item, depth + 1), 0);
  if (value instanceof Date || Buffer.isBuffer(value) || value._bsontype) return 0;
  if (typeof value.key === "string" && FILE_KEY.test(value.key) && Number.isFinite(value.size)) return Math.max(0, value.size);
  return Object.values(value).reduce((sum, item) => sum + fileBytes(item, depth + 1), 0);
}

const isTemporary = (doc) => doc.expiresAt instanceof Date;

// Reads every counted record once -> { persistentBytes, temporaryBytes,
// temporaryItems, records, categories: [{ id, label, bytes, records, temporaryBytes, temporaryRecords }] }
async function measureUserStorage(userId, now = new Date()) {
  const db = mongoose.connection.client.db(userDbName(userId));
  const collections = await db.listCollections({ type: "collection" }, { nameOnly: true }).toArray();
  const totals = new Map();

  for (const { name } of collections) {
    if (NOT_COUNTED.has(name) || name.startsWith("system.")) continue;
    const category = categoryOf.get(name) || OTHER;
    const row = totals.get(category.id) || { id: category.id, label: category.label, bytes: 0, records: 0, temporaryBytes: 0, temporaryRecords: 0 };

    for await (const doc of db.collection(name).find({}, { promoteBuffers: true })) {
      const bytes = BSON.calculateObjectSize(doc) + fileBytes(doc);
      if (isTemporary(doc)) {
        // Past its time but not yet removed by MongoDB (it checks every minute)
        if (doc.expiresAt <= now) continue;
        row.temporaryBytes += bytes;
        row.temporaryRecords += 1;
      } else {
        row.bytes += bytes;
        row.records += 1;
      }
    }
    totals.set(category.id, row);
  }

  const order = [...CATEGORIES, OTHER].map((category) => category.id);
  const categories = [...totals.values()]
    .filter((row) => row.records || row.temporaryRecords)
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  return {
    persistentBytes: categories.reduce((sum, row) => sum + row.bytes, 0),
    temporaryBytes: categories.reduce((sum, row) => sum + row.temporaryBytes, 0),
    temporaryItems: categories.reduce((sum, row) => sum + row.temporaryRecords, 0),
    records: categories.reduce((sum, row) => sum + row.records, 0),
    categories
  };
}

// ---- Cache and in-flight writes ----
//
// Measuring reads the whole (small) database, so results are kept for a few
// seconds and dropped after any change. Each write holds its size as a
// reservation while it runs, and after it finishes until a measurement
// started later has seen it. So several requests sent at once can't each
// fit in the same space, however their checks and writes interleave.

const CACHE_MS = 15 * 1000;
const KEEP_LANDED_MS = 60 * 1000;
const cache = new Map(); // userId -> { at, usage }
const reservations = new Map(); // userId -> [{ persistent, temporary, items, landedAt }]

async function usageOf(userId) {
  const key = String(userId);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.usage;
  const measuredAt = Date.now();
  const usage = { ...(await measureUserStorage(key)), measuredAt };
  cache.set(key, { at: measuredAt, usage });
  return usage;
}

const forgetUsage = (userId) => cache.delete(String(userId));

// Space held by writes a measurement taken at measuredAt may not include
function reservedFor(userId, measuredAt = 0) {
  const held = { persistent: 0, temporary: 0, items: 0 };
  for (const entry of reservations.get(String(userId)) || []) {
    if (entry.landedAt !== null && entry.landedAt < measuredAt) continue;
    held.persistent += entry.persistent;
    held.temporary += entry.temporary;
    held.items += entry.items;
  }
  return held;
}

// Holds space for a write; call the returned function when it's done
function reserve(userId, { persistent = 0, temporary = 0, items = 0 }) {
  const key = String(userId);
  const entry = { persistent, temporary, items, landedAt: null };
  reservations.set(key, [...(reservations.get(key) || []), entry]);
  return () => {
    if (entry.landedAt !== null) return;
    entry.landedAt = Date.now();
    forgetUsage(key);
    const now = Date.now();
    const left = (reservations.get(key) || []).filter((item) => item.landedAt === null || now - item.landedAt < KEEP_LANDED_MS);
    if (left.length) reservations.set(key, left);
    else reservations.delete(key);
  };
}

// The warning level the Storage page and banner show
const warningLevel = (ratio) => (ratio >= 1 ? "full" : ratio >= 0.9 ? "critical" : ratio >= 0.75 ? "warning" : "ok");

// One person's storage against their plan, for the app
function storageSummary(usage, limits) {
  const ratio = limits.storageBytes ? usage.persistentBytes / limits.storageBytes : 0;
  return {
    usedBytes: usage.persistentBytes,
    limitBytes: limits.storageBytes,
    remainingBytes: Math.max(0, limits.storageBytes - usage.persistentBytes),
    percent: Math.round(ratio * 1000) / 10,
    level: warningLevel(ratio),
    overQuota: usage.persistentBytes >= limits.storageBytes,
    records: usage.records,
    temporary: {
      usedBytes: usage.temporaryBytes,
      limitBytes: limits.temporaryBytes,
      items: usage.temporaryItems,
      maxItems: limits.temporaryItems,
      retentionHours: limits.retentionHours
    },
    categories: usage.categories
  };
}

module.exports = {
  CATEGORIES,
  NOT_COUNTED,
  measureUserStorage,
  usageOf,
  forgetUsage,
  reserve,
  reservedFor,
  warningLevel,
  storageSummary,
  fileBytes
};
