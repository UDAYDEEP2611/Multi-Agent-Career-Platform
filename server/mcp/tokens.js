const McpToken = require("../models/McpToken");
const User = require("../models/User");
const { PREFIX, MAX_ACTIVE, DAYS, MESSAGES, hashOf, newTokenValue, looksLikeToken, statusOf, tokenView } = require("./tokenRules");

// Personal access tokens for the MCP HTTP endpoint, stored in MongoDB by the
// rules in mcp/tokenRules.js (the demo keeps its own in the browser).

const activeFilter = (userId) => ({ userId, revokedAt: null, expiresAt: { $gt: new Date() } });

async function createToken(userId, { name, scopes, days }) {
  if ((await McpToken.countDocuments(activeFilter(userId))) >= MAX_ACTIVE) {
    const error = new Error(MESSAGES.tooMany);
    error.status = 400;
    throw error;
  }
  const { token, hash, prefix } = newTokenValue();
  const doc = await McpToken.create({
    userId,
    name,
    prefix,
    hash,
    scopes,
    expiresAt: new Date(Date.now() + days * 86400000)
  });
  return { token, view: tokenView(doc.toObject()) };
}

// The token's account, or a reason it can't be used
async function verifyToken(token) {
  if (!looksLikeToken(token)) return { error: "invalid" };
  const doc = await McpToken.findOne({ hash: hashOf(token) }).lean();
  if (!doc) return { error: "invalid" };
  const status = statusOf(doc);
  if (status !== "active") return { error: status };
  const account = await User.findById(doc.userId).select("username email role isDisabled isGuest").lean();
  if (!account || account.isDisabled || account.role === "admin") return { error: "invalid" };
  return { token: doc, user: { id: String(account._id), username: account.username, email: account.email } };
}

// Usage, without a write on every call: at most once a minute per token
const lastWrite = new Map();
function noteUse(tokenId) {
  const id = String(tokenId);
  const pending = (lastWrite.get(id)?.pending || 0) + 1;
  const last = lastWrite.get(id)?.at || 0;
  if (Date.now() - last < 60000) {
    lastWrite.set(id, { at: last, pending });
    return;
  }
  lastWrite.set(id, { at: Date.now(), pending: 0 });
  McpToken.updateOne({ _id: id }, { $set: { lastUsedAt: new Date() }, $inc: { calls: pending } }).catch(() => {});
}

module.exports = { createToken, verifyToken, tokenView, noteUse, hashOf, PREFIX, MAX_ACTIVE, DAYS, activeFilter };
