const mongoose = require("mongoose");
const { userModel } = require("../utils/userDatabase");

// A document the user gave the agents to answer from (Knowledge page): its
// text, cut into overlapping chunks, each with its embedding when an
// embedding model was running at upload (services/knowledge/ingest.js).
const chunkSchema = new mongoose.Schema(
  {
    n: { type: Number, required: true },
    text: { type: String, maxlength: 2000, required: true },
    vector: { type: [Number], default: undefined }
  },
  { _id: false }
);

const knowledgeDocumentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, trim: true, maxlength: 120, required: true },
    // "upload" or "pasted"
    origin: { type: String, trim: true, maxlength: 20, default: "pasted" },
    fileName: { type: String, trim: true, maxlength: 200, default: "" },
    mimeType: { type: String, trim: true, maxlength: 120, default: "text/plain" },
    bytes: { type: Number, min: 0, default: 0 },
    characters: { type: Number, min: 0, default: 0 },
    chunks: { type: [chunkSchema], default: [] },
    // The model that made the chunks' vectors; "" when there are none
    embeddingModel: { type: String, trim: true, maxlength: 120, default: "" },
    // Chunking settings used, so a re-index can tell what changed
    chunking: { size: Number, overlap: Number }
  },
  { timestamps: true, collection: "knowledge_documents" }
);

module.exports = userModel("KnowledgeDocument", knowledgeDocumentSchema);
