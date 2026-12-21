const memoryRules = require("../services/agents/memory");
const { loadMemory, saveMemory, clearMemory } = require("../services/agents/memoryStore");

// The agents' memory, for the Memory page: see it, test what a question
// would recall, and delete any of it.

const userOf = (req) => String(req.session.userId);

// GET /api/memory
exports.getMemory = async (req, res) => {
  try {
    res.json({ success: true, memory: memoryRules.memoryView(await loadMemory(userOf(req))) });
  } catch (error) {
    console.error("Memory load error:", error);
    res.status(500).json({ success: false, message: "Unable to load the memory" });
  }
};

// GET /api/memory/recall?q=…: what the agents would recall for a message
exports.recall = async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 500) : "";
  try {
    const record = await loadMemory(userOf(req));
    res.json({
      success: true,
      query,
      facts: memoryRules.recallFacts(record, query),
      episodes: memoryRules.recallEpisodes(record, query, { k: 5, excludeOpen: false })
    });
  } catch (error) {
    console.error("Memory recall error:", error);
    res.status(500).json({ success: false, message: "Unable to search the memory" });
  }
};

// POST /api/memory/facts { text }: remember something, as the chat would
exports.addFact = async (req, res) => {
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  if (text.length < 3 || text.length > 300) return res.status(400).json({ success: false, message: "Write 3–300 characters" });
  try {
    const record = await loadMemory(userOf(req));
    const stated = memoryRules.extractFacts(text);
    memoryRules.upsertFacts(record, stated.length ? stated : [{ kind: "note", text }], { source: "you" });
    await saveMemory(userOf(req), record);
    res.status(201).json({ success: true, memory: memoryRules.memoryView(record) });
  } catch (error) {
    console.error("Memory save error:", error);
    res.status(500).json({ success: false, message: "Unable to save that" });
  }
};

async function removeOne(req, res, remove, label) {
  try {
    const record = await loadMemory(userOf(req));
    if (!remove(record, String(req.params.id))) return res.status(404).json({ success: false, message: `That ${label} isn't in the memory` });
    await saveMemory(userOf(req), record);
    res.json({ success: true, memory: memoryRules.memoryView(record) });
  } catch (error) {
    console.error("Memory delete error:", error);
    res.status(500).json({ success: false, message: "Unable to delete that" });
  }
}

// DELETE /api/memory/facts/:id
exports.deleteFact = (req, res) => removeOne(req, res, memoryRules.removeFact, "fact");

// DELETE /api/memory/episodes/:id
exports.deleteEpisode = (req, res) => removeOne(req, res, memoryRules.removeEpisode, "conversation");

// DELETE /api/memory: forget everything
exports.clearAll = async (req, res) => {
  try {
    await clearMemory(userOf(req));
    res.json({ success: true, memory: memoryRules.memoryView(memoryRules.emptyMemory()) });
  } catch (error) {
    console.error("Memory clear error:", error);
    res.status(500).json({ success: false, message: "Unable to clear the memory" });
  }
};
