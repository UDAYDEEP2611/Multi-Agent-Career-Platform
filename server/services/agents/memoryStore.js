const AgentMemory = require("../../models/AgentMemory");
const { normalizeMemory } = require("./memory");

// Loads and saves the agents' memory record (services/agents/memory.js) in
// the user's own database. The demo keeps it in the demo data instead
// (client/src/demo/agents/shims/memoryStore.js).

async function loadMemory(userId) {
  const record = await AgentMemory.findOne({ userId }).lean();
  return normalizeMemory(record);
}

async function saveMemory(userId, memory) {
  const { facts, episodes } = normalizeMemory(memory);
  await AgentMemory.updateOne({ userId }, { $set: { facts, episodes } }, { upsert: true });
}

async function clearMemory(userId) {
  await AgentMemory.deleteOne({ userId });
}

module.exports = { loadMemory, saveMemory, clearMemory };
