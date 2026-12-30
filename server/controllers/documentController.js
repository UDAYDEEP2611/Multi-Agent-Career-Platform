const GeneratedDocument = require("../models/GeneratedDocument");
const { planOf } = require("../services/billing/accountPlan");
const { expiryFor, liveFilter } = require("../services/billing/retention");
const { forgetUsage } = require("../services/billing/storageUsage");
const {
  jobOf, groupKeyOf, contentHashOf, byteLength, documentLines, compareLines, documentSummary, documentTitle, groupVersions
} = require("../services/billing/documents");

// Resumes from the CV Maker and letters from the Cover Letter Writer.
// Every one built is kept as a temporary document for the plan's retention
// time; Save for future review keeps it (controllers/savedController.js).
// Pro adds version history: saved versions per job, compared and restored.

const validId = (id) => /^[a-f0-9]{24}$/i.test(String(id || ""));
const notFound = (res) => res.status(404).json({ success: false, message: "This document wasn't found. It may have expired or been deleted." });

// Keeps a freshly built resume or letter as a temporary document.
// -> its summary, or null when it couldn't be kept (never fails the build)
async function recordGenerated(req, kind, content, job) {
  try {
    const userId = String(req.session.userId);
    if (!content || byteLength(content) > GeneratedDocument.MAX_CONTENT_BYTES) return null;
    if ((await GeneratedDocument.countDocuments({ userId, ...liveFilter() })) >= GeneratedDocument.MAX_DOCUMENTS) return null;
    const { limits } = await planOf(req);
    const cleanJob = jobOf(job);
    const doc = await GeneratedDocument.create({
      userId,
      kind,
      title: documentTitle(kind, content, cleanJob),
      job: cleanJob,
      groupKey: groupKeyOf(userId, kind, cleanJob),
      content,
      contentHash: contentHashOf(content),
      expiresAt: expiryFor(limits)
    });
    forgetUsage(userId);
    return documentSummary(doc.toObject());
  } catch (error) {
    console.error("Document record error:", error);
    return null;
  }
}

// GET /api/documents?kind=resume|cover-letter -> { documents }
const listDocuments = async (req, res) => {
  try {
    const kind = GeneratedDocument.KINDS.includes(req.query.kind) ? req.query.kind : undefined;
    const docs = await GeneratedDocument.find({ userId: req.session.userId, ...(kind ? { kind } : {}), ...liveFilter() })
      .select("-content").sort({ createdAt: -1 }).limit(200).lean();
    return res.json({ success: true, documents: docs.map(documentSummary) });
  } catch (error) {
    console.error("Documents error:", error);
    return res.status(500).json({ success: false, message: "We couldn't load your documents." });
  }
};

// GET /api/documents/:id -> { document, content }
const getDocument = async (req, res) => {
  if (!validId(req.params.id)) return notFound(res);
  try {
    const doc = await GeneratedDocument.findOne({ _id: req.params.id, userId: req.session.userId, ...liveFilter() }).lean();
    if (!doc) return notFound(res);
    return res.json({ success: true, document: documentSummary(doc), content: doc.content });
  } catch (error) {
    console.error("Document error:", error);
    return res.status(500).json({ success: false, message: "We couldn't open this document." });
  }
};

// GET /api/documents/versions?kind= (Pro) -> { groups: [{ groupKey, job, kind, versions }] }
// Saved versions, grouped by the job they were made for
const listVersions = async (req, res) => {
  try {
    const kind = GeneratedDocument.KINDS.includes(req.query.kind) ? req.query.kind : undefined;
    const docs = await GeneratedDocument.find({ userId: req.session.userId, expiresAt: null, ...(kind ? { kind } : {}) })
      .select("-content").sort({ createdAt: -1 }).limit(200).lean();
    return res.json({ success: true, groups: groupVersions(docs) });
  } catch (error) {
    console.error("Document versions error:", error);
    return res.status(500).json({ success: false, message: "We couldn't load your versions." });
  }
};

// GET /api/documents/:id/compare/:otherId (Pro) -> { before, after, lines, added, removed }
// "before" is the older of the two
const compareDocuments = async (req, res) => {
  if (!validId(req.params.id) || !validId(req.params.otherId)) return notFound(res);
  try {
    const docs = await GeneratedDocument.find({ _id: { $in: [req.params.id, req.params.otherId] }, userId: req.session.userId, ...liveFilter() }).lean();
    if (docs.length !== 2) return notFound(res);
    if (docs[0].kind !== docs[1].kind) return res.status(400).json({ success: false, message: "Compare a resume with a resume, or a letter with a letter." });
    const [before, after] = docs.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const diff = compareLines(documentLines(before.kind, before.content), documentLines(after.kind, after.content));
    return res.json({ success: true, before: documentSummary(before), after: documentSummary(after), ...diff });
  } catch (error) {
    console.error("Document compare error:", error);
    return res.status(500).json({ success: false, message: "We couldn't compare these versions." });
  }
};

// POST /api/documents/:id/restore (Pro) -> { document, content }
// Opens a saved version again in its builder; saving changes to it makes a
// new version, so the version restored from stays as it was
const restoreDocument = async (req, res) => {
  if (!validId(req.params.id)) return notFound(res);
  try {
    const doc = await GeneratedDocument.findOne({ _id: req.params.id, userId: req.session.userId, ...liveFilter() }).lean();
    if (!doc) return notFound(res);
    return res.json({ success: true, document: documentSummary(doc), content: doc.content });
  } catch (error) {
    console.error("Document restore error:", error);
    return res.status(500).json({ success: false, message: "We couldn't restore this version." });
  }
};

// PATCH /api/documents/:id { label } (Pro): names a version
const labelDocument = async (req, res) => {
  if (!validId(req.params.id)) return notFound(res);
  const label = typeof req.body?.label === "string" ? req.body.label.replace(/\s+/g, " ").trim().slice(0, 80) : null;
  if (label === null) return res.status(400).json({ success: false, message: "Send a label (up to 80 characters)." });
  try {
    const doc = await GeneratedDocument.findOneAndUpdate(
      { _id: req.params.id, userId: req.session.userId, ...liveFilter() },
      { $set: { label } },
      { returnDocument: "after", projection: { content: 0 } }
    ).lean();
    if (!doc) return notFound(res);
    return res.json({ success: true, document: documentSummary(doc) });
  } catch (error) {
    console.error("Document label error:", error);
    return res.status(500).json({ success: false, message: "We couldn't rename this version." });
  }
};

module.exports = { recordGenerated, listDocuments, getDocument, listVersions, compareDocuments, restoreDocument, labelDocument };
