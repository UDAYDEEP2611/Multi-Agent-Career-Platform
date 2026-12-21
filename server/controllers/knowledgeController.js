const KnowledgeDocument = require("../models/KnowledgeDocument");
const User = require("../models/User");
const { readResume } = require("../services/resume/resumeParser");
const { ingestText, documentView, LIMITS } = require("../services/knowledge/ingest");
const { userKnowledgeIndex } = require("../services/agents/userKnowledge");

// The agents' knowledge documents (Knowledge page): upload a PDF, Word or
// text file, or paste text; it's chunked and embedded, and the Q&A agent
// answers from it alongside the portfolio.

const userOf = (req) => String(req.session.userId);
const titleFrom = (value, fallback) => (typeof value === "string" && value.trim() ? value.trim() : fallback).replace(/\s+/g, " ").slice(0, LIMITS.titleLength);

// GET /api/knowledge
exports.listDocuments = async (req, res) => {
  try {
    const docs = await KnowledgeDocument.find({ userId: userOf(req) }, { "chunks.vector": 0 }).sort({ createdAt: -1 }).lean();
    res.json({ success: true, documents: docs.map((doc) => documentView(doc)), limits: LIMITS });
  } catch (error) {
    console.error("Knowledge list error:", error);
    res.status(500).json({ success: false, message: "Unable to load your documents" });
  }
};

// GET /api/knowledge/:id: one document with its chunks
exports.getDocument = async (req, res) => {
  try {
    const doc = await KnowledgeDocument.findOne({ _id: req.params.id, userId: userOf(req) }).lean().catch(() => null);
    if (!doc) return res.status(404).json({ success: false, message: "Document not found" });
    res.json({ success: true, document: documentView(doc, { withChunks: true }) });
  } catch (error) {
    console.error("Knowledge read error:", error);
    res.status(500).json({ success: false, message: "Unable to load the document" });
  }
};

async function save(req, res, { title, text, origin, fileName = "", mimeType = "text/plain", bytes = 0 }) {
  if ((await KnowledgeDocument.countDocuments({ userId: userOf(req) })) >= LIMITS.documents) {
    return res.status(400).json({ success: false, message: `You can keep up to ${LIMITS.documents} documents. Delete one first.` });
  }
  const ingested = await ingestText({ title, text });
  if (!ingested.chunks.length) return res.status(422).json({ success: false, message: "There's no text to keep in that." });
  const doc = await KnowledgeDocument.create({
    userId: userOf(req),
    title,
    origin,
    fileName,
    mimeType,
    bytes,
    characters: ingested.characters,
    chunks: ingested.chunks,
    embeddingModel: ingested.embeddingModel,
    chunking: { size: LIMITS.chunkSize, overlap: LIMITS.overlap }
  });
  return res.status(201).json({ success: true, document: documentView(doc.toObject()), steps: ingested.steps, truncated: ingested.truncated });
}

// POST /api/knowledge/text { title, text }
exports.addText = async (req, res) => {
  const text = typeof req.body?.text === "string" ? req.body.text : "";
  if (text.trim().length < 20) return res.status(400).json({ success: false, message: "Paste at least a sentence or two" });
  if (text.length > LIMITS.characters * 2) return res.status(400).json({ success: false, message: `Paste up to ${LIMITS.characters.toLocaleString("en-US")} characters` });
  try {
    return await save(req, res, { title: titleFrom(req.body?.title, "Pasted notes"), text, origin: "pasted", bytes: Buffer.byteLength(text) });
  } catch (error) {
    console.error("Knowledge save error:", error);
    return res.status(500).json({ success: false, message: "Unable to save the document" });
  }
};

// POST /api/knowledge/upload  multipart: file (PDF, DOCX, RTF, TXT, MD), title?
exports.upload = async (req, res) => {
  let text;
  try {
    ({ text } = await readResume(req.file.buffer, req.file.detectedType));
  } catch (error) {
    console.error("Knowledge read error:", error);
    return res.status(422).json({ success: false, message: "Couldn't read this file. Try saving it again as PDF or DOCX." });
  }
  if (text.replace(/\s/g, "").length < 20) {
    return res.status(422).json({ success: false, message: "This file has almost no text. If it's a scanned PDF, upload the original document instead." });
  }
  const fileName = String(req.file.originalname || "").slice(0, 200);
  try {
    return await save(req, res, {
      title: titleFrom(req.body?.title, fileName.replace(/\.[a-z0-9]+$/i, "") || "Uploaded document"),
      text,
      origin: "upload",
      fileName,
      mimeType: req.file.detectedType,
      bytes: req.file.size
    });
  } catch (error) {
    console.error("Knowledge save error:", error);
    return res.status(500).json({ success: false, message: "Unable to save the document" });
  }
};

// DELETE /api/knowledge/:id
exports.deleteDocument = async (req, res) => {
  try {
    const result = await KnowledgeDocument.deleteOne({ _id: req.params.id, userId: userOf(req) }).catch(() => ({ deletedCount: 0 }));
    if (!result.deletedCount) return res.status(404).json({ success: false, message: "Document not found" });
    res.json({ success: true });
  } catch (error) {
    console.error("Knowledge delete error:", error);
    res.status(500).json({ success: false, message: "Unable to delete the document" });
  }
};

// POST /api/knowledge/search { query }: what the Q&A agent would retrieve
exports.search = async (req, res) => {
  const query = typeof req.body?.query === "string" ? req.body.query.trim().slice(0, 500) : "";
  if (!query) return res.status(400).json({ success: false, message: "Type something to search for" });
  try {
    const account = await User.findById(userOf(req)).select("username email").lean();
    const index = await userKnowledgeIndex({ id: userOf(req), username: account.username, email: account.email });
    const results = await index.search(query, 5);
    res.json({
      success: true,
      mode: index.mode,
      stats: index.stats,
      results: results.map((doc) => ({ title: doc.metadata.title, section: doc.metadata.section, chunk: doc.metadata.chunk ?? null, link: doc.metadata.link, text: doc.pageContent.slice(0, 2000) }))
    });
  } catch (error) {
    console.error("Knowledge search error:", error);
    res.status(500).json({ success: false, message: "Unable to search" });
  }
};
