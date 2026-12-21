const KnowledgeDocument = require("../../models/KnowledgeDocument");

// The user's uploaded documents, as search reads them. The demo keeps them
// in the demo data instead (client/src/demo/agents/shims/knowledgeStore.js).

async function documentsForSearch(userId) {
  const docs = await KnowledgeDocument.find({ userId }, { title: 1, chunks: 1, embeddingModel: 1 }).sort({ createdAt: 1 }).lean();
  return docs.map((doc) => ({ id: String(doc._id), title: doc.title, chunks: doc.chunks, embeddingModel: doc.embeddingModel }));
}

module.exports = { documentsForSearch };
