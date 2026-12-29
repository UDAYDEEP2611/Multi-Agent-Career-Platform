const mongoose = require("mongoose");
const { userModel } = require("../utils/userDatabase");
const encrypted = require("./plugins/encrypted");

// The agents' long-term and episodic memory for one user (see
// services/agents/memory.js): facts they keep across conversations, and a
// summary of each past conversation. Kept in the user's own database; the
// user sees and deletes it on the Memory page.
const factSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, maxlength: 40 },
    // "goal", "preference", "profile" or "note" (asked to remember)
    kind: { type: String, trim: true, maxlength: 20, default: "note" },
    // One fact per key: a newer target role replaces the older one
    key: { type: String, trim: true, maxlength: 80, required: true },
    text: { type: String, trim: true, maxlength: 300, required: true },
    source: { type: String, trim: true, maxlength: 20, default: "chat" },
    createdAt: { type: String, maxlength: 40 },
    updatedAt: { type: String, maxlength: 40 }
  },
  { _id: false }
);

const turnSchema = new mongoose.Schema(
  {
    user: { type: String, maxlength: 300, default: "" },
    agent: { type: String, maxlength: 30, default: "" },
    reply: { type: String, maxlength: 300, default: "" },
    at: { type: String, maxlength: 40 }
  },
  { _id: false }
);

const episodeSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, maxlength: 40 },
    startedAt: { type: String, maxlength: 40 },
    endedAt: { type: String, maxlength: 40 },
    open: { type: Boolean, default: false },
    summary: { type: String, maxlength: 600, default: "" },
    topics: { type: [String], default: [] },
    agents: { type: [String], default: [] },
    turns: { type: [turnSchema], default: [] }
  },
  { _id: false }
);

const agentMemorySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    facts: { type: [factSchema], default: [] },
    episodes: { type: [episodeSchema], default: [] }
  },
  { timestamps: true, collection: "agent_memory" }
);

// Stored encrypted with the user's own key (plugins/encrypted.js)
agentMemorySchema.plugin(encrypted, {
  paths: [
    "facts.key",
    "facts.text",
    "episodes.summary",
    "episodes.topics",
    "episodes.turns.user",
    "episodes.turns.reply"
  ]
});

module.exports = userModel("AgentMemory", agentMemorySchema);
