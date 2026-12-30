const mongoose = require("mongoose");
const ResumeMatchLog = require("../models/ResumeMatchLog");
const InterviewPrep = require("../models/InterviewPrep");
const SkillPlan = require("../models/SkillPlan");
const GeneratedDocument = require("../models/GeneratedDocument");
const { userDbName } = require("../utils/userDatabase");
const { planOf, planSummary } = require("../services/billing/accountPlan");
const { usageOf, forgetUsage, storageSummary, reservedFor, fileBytes } = require("../services/billing/storageUsage");
const { liveFilter } = require("../services/billing/retention");
const { contentHashOf, byteLength, documentSummary } = require("../services/billing/documents");
const { udovraUsage } = require("../services/billing/udovraUsage");

// Storage and Saved Items (dashboard/storage): how much the plan's storage
// holds, and every temporary result and saved item, with Save for future
// review, export and delete.

const { BSON } = mongoose.mongo;

const iso = (value) => (value ? new Date(value).toISOString() : null);
const forJob = (title, company) => [title, company && `at ${company}`].filter(Boolean).join(" ");

// The kinds of results that can be saved
const KINDS = {
  "match-report": {
    Model: ResumeMatchLog,
    collection: "resume_match_logs",
    label: "Job match report",
    select: "fileName jobTitle company overall atsScore createdAt expiresAt savedAt",
    title: (doc) => forJob(doc.jobTitle, doc.company) || doc.fileName,
    detail: (doc) => `${doc.overall ?? "–"}% match · ATS ${doc.atsScore ?? "–"} · ${doc.fileName}`,
    link: (doc) => `/dashboard/resume-match/logs/${doc._id}`
  },
  interview: {
    Model: InterviewPrep,
    collection: "interview_preps",
    label: "Interview session",
    select: "title mode role createdAt expiresAt savedAt",
    title: (doc) => doc.title,
    detail: (doc) => (doc.mode === "study" ? "Study questions" : doc.role ? `Interview set · ${doc.role}` : "Interview set"),
    link: (doc) => `/dashboard/career-prep?${doc.mode === "study" ? "tab=study&" : ""}prep=${doc._id}`
  },
  "skill-plan": {
    Model: SkillPlan,
    collection: "skill_plans",
    label: "Skill gap plan",
    select: "title target createdAt expiresAt savedAt",
    title: (doc) => doc.title,
    detail: (doc) => (doc.target ? `For ${doc.target}` : "Skill gap plan"),
    link: (doc) => `/dashboard/career-prep?tab=skills&plan=${doc._id}`
  },
  document: {
    Model: GeneratedDocument,
    collection: "generated_documents",
    label: "Document",
    select: "kind title job label groupKey createdAt expiresAt savedAt restoredFrom",
    title: (doc) => doc.label || doc.title || (doc.kind === "resume" ? "Resume" : "Cover letter"),
    detail: (doc) => [doc.kind === "resume" ? "Resume" : "Cover letter", forJob(doc.job?.title, doc.job?.company)].filter(Boolean).join(" · "),
    link: (doc) => (doc.kind === "resume" ? `/dashboard/resume?document=${doc._id}` : `/dashboard/cover-letter?document=${doc._id}`)
  }
};

const validId = (id) => /^[a-f0-9]{24}$/i.test(String(id || ""));

const notFound = (res) => res.status(404).json({ success: false, message: "This item wasn't found. It may have expired or been deleted." });

// Saving runs one at a time per person, so two saves at once can't both
// fit in the same space
const queues = new Map();
function oneAtATime(userId, task) {
  const previous = queues.get(userId) || Promise.resolve();
  const run = previous.catch(() => {}).then(task);
  const tail = run.catch(() => {});
  queues.set(userId, tail);
  tail.then(() => {
    if (queues.get(userId) === tail) queues.delete(userId);
  });
  return run;
}

// The stored size of each record, as MongoDB keeps it: { id: bytes }
async function storedSizes(userId, collection, ids) {
  if (!ids.length) return {};
  const db = mongoose.connection.client.db(userDbName(userId));
  const rows = await db.collection(collection).aggregate([
    { $match: { _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(String(id))) } } },
    { $project: { bytes: { $bsonSize: "$$ROOT" } } }
  ]).toArray();
  return Object.fromEntries(rows.map((row) => [String(row._id), row.bytes]));
}

async function storedSizeOf(userId, collection, id) {
  const db = mongoose.connection.client.db(userDbName(userId));
  const doc = await db.collection(collection).findOne({ _id: new mongoose.Types.ObjectId(String(id)) });
  return doc ? BSON.calculateObjectSize(doc) + fileBytes(doc) : 0;
}

const itemView = (kind, doc, bytes) => ({
  kind,
  id: String(doc._id),
  type: KINDS[kind].label,
  ...(kind === "document" ? { documentKind: doc.kind } : {}),
  title: KINDS[kind].title(doc) || KINDS[kind].label,
  detail: KINDS[kind].detail(doc),
  link: KINDS[kind].link(doc),
  createdAt: iso(doc.createdAt),
  expiresAt: iso(doc.expiresAt),
  savedAt: iso(doc.savedAt),
  saved: !doc.expiresAt,
  bytes: bytes || 0
});

async function storageReply(req) {
  const userId = String(req.session.userId);
  const plan = await planOf(req);
  const usage = await usageOf(userId);
  return { plan, storage: storageSummary(usage, plan.limits) };
}

// GET /api/saved/storage -> { storage, plan, udovra }
exports.getStorage = async (req, res) => {
  try {
    const { plan, storage } = await storageReply(req);
    const udovra = await udovraUsage(req.session.userId, plan.limits.udovraDaily);
    return res.json({ success: true, storage, plan: planSummary(plan.subscription), udovra });
  } catch (error) {
    console.error("Storage error:", error);
    return res.status(500).json({ success: false, message: "We couldn't read your storage. Please try again." });
  }
};

// GET /api/saved -> { items, storage }: temporary results and saved items
exports.listItems = async (req, res) => {
  try {
    const userId = String(req.session.userId);
    const now = new Date();
    const items = [];
    for (const [kind, spec] of Object.entries(KINDS)) {
      const docs = await spec.Model.find({ userId, ...liveFilter(now) }).select(spec.select).sort({ createdAt: -1 }).limit(300).lean();
      const sizes = await storedSizes(userId, spec.collection, docs.map((doc) => doc._id));
      items.push(...docs.map((doc) => itemView(kind, doc, sizes[String(doc._id)])));
    }
    items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const { storage } = await storageReply(req);
    return res.json({ success: true, items, storage });
  } catch (error) {
    console.error("Saved items error:", error);
    return res.status(500).json({ success: false, message: "We couldn't load your saved items. Please try again." });
  }
};

// A document's new content (the resume or letter as edited), checked
function contentFrom(doc, body) {
  if (body?.content === undefined) return { content: null };
  const content = body.content;
  const key = doc.kind === "resume" ? "resume" : "letter";
  if (!content || typeof content !== "object" || Array.isArray(content) || !content[key] || typeof content[key] !== "object") {
    return { error: doc.kind === "resume" ? "Send the resume to save." : "Send the letter to save." };
  }
  if (byteLength(content) > GeneratedDocument.MAX_CONTENT_BYTES) return { error: "This document is too large to save." };
  return { content };
}

// POST /api/saved/:kind/:id { content? } -> { item, storage, alreadySaved?, duplicateOf? }
// Saves a temporary result for future review: checks there's room in the
// plan's storage, clears its expiry, and counts it as saved. Saving the
// same thing twice changes nothing. A document can send its edited content.
exports.saveItem = async (req, res) => {
  const spec = KINDS[req.params.kind];
  if (!spec || !validId(req.params.id)) return notFound(res);
  const userId = String(req.session.userId);

  try {
    const outcome = await oneAtATime(userId, async () => {
      const now = new Date();
      const doc = await spec.Model.findOne({ _id: req.params.id, userId, ...liveFilter(now) });
      if (!doc) return { status: 404 };

      const { limits } = await planOf(req);

      if (req.params.kind === "document") {
        const { content, error } = contentFrom(doc, req.body);
        if (error) return { status: 400, message: error };
        const hash = content ? contentHashOf(content) : doc.contentHash || contentHashOf(doc.content);

        // The same resume or letter already saved for this job: keep that one
        const same = await GeneratedDocument.findOne({
          _id: { $ne: doc._id }, userId, kind: doc.kind, groupKey: doc.groupKey, contentHash: hash, expiresAt: null
        }).select(spec.select);

        if (!doc.expiresAt) {
          // Already saved: sending changed content saves it as a new version
          if (!content || hash === doc.contentHash) return { status: 200, doc, alreadySaved: true };
          if (same) return { status: 200, doc: same, duplicateOf: String(same._id) };
          forgetUsage(userId);
          const usage = await usageOf(userId);
          const size = Math.round(byteLength(content) * 1.4) + 1024;
          const used = usage.persistentBytes + reservedFor(userId, usage.measuredAt).persistent;
          if (used + size > limits.storageBytes) return { status: 413, usage, limits, size, used };
          const version = await GeneratedDocument.create({
            userId, kind: doc.kind, title: doc.title, job: doc.job, groupKey: doc.groupKey,
            content, contentHash: hash, expiresAt: null, savedAt: now
          });
          forgetUsage(userId);
          return { status: 200, doc: await GeneratedDocument.findById(version._id).select(spec.select), newVersion: true };
        }

        if (same) {
          await doc.deleteOne();
          return { status: 200, doc: same, duplicateOf: String(same._id) };
        }
        if (content) {
          doc.content = content;
          doc.markModified("content");
        }
        doc.contentHash = hash;
        if (doc.isModified()) await doc.save();
      }

      if (!doc.expiresAt) return { status: 200, doc, alreadySaved: true };

      forgetUsage(userId);
      const usage = await usageOf(userId);
      const size = await storedSizeOf(userId, spec.collection, doc._id);
      const used = usage.persistentBytes + reservedFor(userId, usage.measuredAt).persistent;
      if (used + size > limits.storageBytes) {
        return { status: 413, usage, limits, size, used };
      }

      // Only a still-temporary record is changed, so a save running twice is harmless
      await spec.Model.updateOne({ _id: doc._id, userId, expiresAt: { $ne: null } }, { $set: { expiresAt: null, savedAt: now } });
      forgetUsage(userId);
      return { status: 200, doc: await spec.Model.findById(doc._id).select(spec.select) };
    });

    if (outcome.status === 404) return notFound(res);
    if (outcome.status === 400) return res.status(400).json({ success: false, message: outcome.message });
    if (outcome.status === 413) {
      const left = Math.max(0, outcome.limits.storageBytes - outcome.used);
      return res.status(413).json({
        success: false,
        code: "STORAGE_FULL",
        message: `This needs ${(outcome.size / 1024).toFixed(1)} KB and you have ${(left / 1024).toFixed(1)} KB left of your ${Math.round(outcome.limits.storageBytes / (1024 * 1024))} MB. Delete something you no longer need, or upgrade for more space.`,
        storage: storageSummary(outcome.usage, outcome.limits)
      });
    }

    const lean = outcome.doc.toObject ? outcome.doc.toObject() : outcome.doc;
    const size = (await storedSizes(userId, spec.collection, [lean._id]))[String(lean._id)];
    const { storage } = await storageReply(req);
    return res.json({
      success: true,
      item: itemView(req.params.kind, lean, size),
      ...(req.params.kind === "document" ? { document: documentSummary(lean) } : {}),
      ...(outcome.alreadySaved ? { alreadySaved: true } : {}),
      ...(outcome.duplicateOf ? { duplicateOf: outcome.duplicateOf } : {}),
      ...(outcome.newVersion ? { newVersion: true } : {}),
      storage
    });
  } catch (error) {
    console.error("Save for review error:", error);
    return res.status(500).json({ success: false, message: "We couldn't save this. Please try again." });
  }
};

// DELETE /api/saved/:kind/:id
exports.deleteItem = async (req, res) => {
  const spec = KINDS[req.params.kind];
  if (!spec || !validId(req.params.id)) return notFound(res);
  try {
    const result = await spec.Model.deleteOne({ _id: req.params.id, userId: req.session.userId });
    if (!result.deletedCount) return notFound(res);
    forgetUsage(req.session.userId);
    const { storage } = await storageReply(req);
    return res.json({ success: true, storage });
  } catch (error) {
    console.error("Saved item delete error:", error);
    return res.status(500).json({ success: false, message: "We couldn't delete this. Please try again." });
  }
};

// GET /api/saved/:kind/:id/export: the whole item as a JSON file
exports.exportItem = async (req, res) => {
  const spec = KINDS[req.params.kind];
  if (!spec || !validId(req.params.id)) return notFound(res);
  try {
    const doc = await spec.Model.findOne({ _id: req.params.id, userId: req.session.userId, ...liveFilter() }).select(req.params.kind === "match-report" ? "+text" : "").lean();
    if (!doc) return notFound(res);
    const { _id, userId: owner, file, __v, ...rest } = doc;
    const name = `${(KINDS[req.params.kind].title(doc) || req.params.kind).replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_").slice(0, 80) || "item"}.json`;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
    return res.send(JSON.stringify({ type: KINDS[req.params.kind].label, id: String(_id), exportedAt: new Date().toISOString(), ...rest }, null, 2));
  } catch (error) {
    console.error("Saved item export error:", error);
    return res.status(500).json({ success: false, message: "We couldn't export this. Please try again." });
  }
};

exports.KINDS = KINDS;
