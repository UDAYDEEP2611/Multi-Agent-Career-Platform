const crypto = require("node:crypto");
const McpToken = require("../models/McpToken");
const User = require("../models/User");

// Personal access tokens for the MCP HTTP endpoint: "uuv_mcp_" + 32 random
// bytes (base64url). Stored as a SHA-256 hash; compared by hash lookup.

const PREFIX = "uuv_mcp_";
const MAX_ACTIVE = 5;
const DAYS = [7, 30, 90];

const hashOf = (token) => crypto.createHash("sha256").update(token).digest("hex");

function tokenView(doc, now = Date.now()) {
  const expired = new Date(doc.expiresAt).getTime() <= now;
  return {
    id: String(doc._id),
    name: doc.name,
    prefix: doc.prefix,
    scopes: doc.scopes,
    createdAt: doc.createdAt,
    expiresAt: doc.expiresAt,
    lastUsedAt: doc.lastUsedAt,
    calls: doc.calls || 0,
    status: doc.revokedAt ? "revoked" : expired ? "expired" : "active"
  };
}

const activeFilter = (userId) => ({ userId, revokedAt: null, expiresAt: { $gt: new Date() } });

async function createToken(userId, { name, scopes, days }) {
  if ((await McpToken.countDocuments(activeFilter(userId))) >= MAX_ACTIVE) {
    const error = new Error(`You can have up to ${MAX_ACTIVE} active tokens. Revoke one first.`);
    error.status = 400;
    throw error;
  }
  const token = `${PREFIX}${crypto.randomBytes(32).toString("base64url")}`;
  const doc = await McpToken.create({
    userId,
    name,
    prefix: token.slice(0, PREFIX.length + 4),
    hash: hashOf(token),
    scopes,
    expiresAt: new Date(Date.now() + days * 86400000)
  });
  return { token, view: tokenView(doc.toObject()) };
}

// The token's account, or a reason it can't be used
async function verifyToken(token) {
  if (typeof token !== "string" || !token.startsWith(PREFIX) || token.length > 100) return { error: "invalid" };
  const doc = await McpToken.findOne({ hash: hashOf(token) }).lean();
  if (!doc) return { error: "invalid" };
  if (doc.revokedAt) return { error: "revoked" };
  if (new Date(doc.expiresAt).getTime() <= Date.now()) return { error: "expired" };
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
