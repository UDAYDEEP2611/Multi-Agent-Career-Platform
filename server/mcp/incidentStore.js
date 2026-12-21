const mongoose = require("mongoose");
const McpIncident = require("../models/McpIncident");

// The incidents' store for mcp/incidents.js, in the main database. The demo
// keeps them in the browser instead (client/src/demo/agents/shims/incidentStore.js).

const view = (doc) => (doc ? { ...doc, id: String(doc._id), _id: undefined, __v: undefined } : null);
const connected = () => mongoose.connection.readyState === 1;

module.exports = {
  async listOpen() {
    if (!connected()) return [];
    return (await McpIncident.find({ status: { $ne: "resolved" } }).lean()).map(view);
  },
  async list(limit = 50) {
    if (!connected()) return [];
    return (await McpIncident.find().sort({ createdAt: -1 }).limit(limit).lean()).map(view);
  },
  async get(id) {
    if (!mongoose.isValidObjectId(id)) return null;
    return view(await McpIncident.findById(id).lean());
  },
  async create(doc) {
    if (!connected()) return null;
    return view((await McpIncident.create(doc)).toObject());
  },
  async update(id, set, entry) {
    const change = { ...(Object.keys(set || {}).length ? { $set: set } : {}), ...(entry ? { $push: { timeline: { $each: [entry], $slice: -100 } } } : {}) };
    if (Object.keys(change).length) await McpIncident.updateOne({ _id: id }, change);
  }
};
