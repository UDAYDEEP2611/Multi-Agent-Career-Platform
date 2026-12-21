const { gatherResumeData } = require("../resume/resumeData");
const { documentsForSearch } = require("../knowledge/knowledgeStore");
const { knowledgeFor } = require("./portfolioKnowledge");

// The user's search index: their portfolio plus their uploaded documents.
// Run inside the user's database context (runAsUser).
async function userKnowledgeIndex(user) {
  const [source, documents] = await Promise.all([gatherResumeData(user.id, user), documentsForSearch(user.id)]);
  return knowledgeFor(user.id, { ...source, documents });
}

module.exports = { userKnowledgeIndex };
