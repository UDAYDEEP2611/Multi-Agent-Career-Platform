const { chunkText } = require("../agents/chunking");
const { makeEmbedder } = require("../agents/embeddings");

// Document ingestion for the agents' knowledge:
//
//   text → clean → chunk (overlapping, headed with the title) → embed
//
// The vectors are made once, here, and kept with the chunks, so a search
// only embeds the question. Without an embedding model the chunks are still
// found by BM25, and embedded later by search when a model appears.

const LIMITS = { documents: 20, characters: 100000, chunks: 150, chunkSize: 800, overlap: 120, titleLength: 120 };

// Text from files: no control characters, no runs of blank lines
function cleanText(text) {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// { chunks: [{ n, text, vector? }], embeddingModel, characters, truncated, steps }
async function ingestText({ title, text }) {
  const cleaned = cleanText(text);
  const truncated = cleaned.length > LIMITS.characters;
  const body = cleaned.slice(0, LIMITS.characters);
  const steps = [`Cleaned the text: ${body.length.toLocaleString("en-US")} characters${truncated ? ` (cut from ${cleaned.length.toLocaleString("en-US")})` : ""}`];

  const chunks = chunkText(body, { size: LIMITS.chunkSize, overlap: LIMITS.overlap, heading: title, maxChunks: LIMITS.chunks })
    .map(({ n, text: chunk }) => ({ n, text: chunk.slice(0, 2000) }));
  steps.push(`Cut into ${chunks.length} chunk${chunks.length === 1 ? "" : "s"} of up to ${LIMITS.chunkSize} characters, ${LIMITS.overlap} overlapping, each headed "${title}"`);

  let embeddingModel = "";
  try {
    const embedder = chunks.length ? await makeEmbedder() : null;
    if (embedder) {
      const vectors = await embedder.embedDocuments(chunks.map((chunk) => chunk.text));
      chunks.forEach((chunk, index) => {
        chunk.vector = vectors[index];
      });
      embeddingModel = embedder.modelName;
      steps.push(`Embedded every chunk with ${embeddingModel} (${vectors[0]?.length || 0} dimensions)`);
    } else {
      steps.push("No embedding model running: the chunks are found by keyword (BM25) until one is");
    }
  } catch {
    chunks.forEach((chunk) => delete chunk.vector);
    embeddingModel = "";
    steps.push("The embedding model didn't answer: the chunks are found by keyword (BM25) for now");
  }
  return { chunks, embeddingModel, characters: body.length, truncated, steps };
}

const documentView = (doc, { withChunks = false } = {}) => ({
  id: String(doc._id || doc.id),
  title: doc.title,
  origin: doc.origin,
  fileName: doc.fileName || "",
  mimeType: doc.mimeType,
  bytes: doc.bytes || 0,
  characters: doc.characters || 0,
  chunkCount: (doc.chunks || []).length,
  embedded: Boolean(doc.embeddingModel),
  embeddingModel: doc.embeddingModel || "",
  createdAt: doc.createdAt,
  ...(withChunks ? { chunks: (doc.chunks || []).map((chunk) => ({ n: chunk.n, text: chunk.text, embedded: Boolean(chunk.vector?.length) })) } : {})
});

module.exports = { ingestText, cleanText, documentView, LIMITS };
