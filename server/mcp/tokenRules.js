const crypto = require("node:crypto");
const { SCOPES } = require("./toolPolicy");

// The rules for MCP personal access tokens, shared by the server
// (mcp/tokens.js, controllers/mcpController.js) and the demo, which keeps
// its tokens in the browser (client/src/demo/agents/mcpTokens.js).
//
// A token is "uuv_mcp_" + 32 random bytes (base64url), kept as a SHA-256
// hash with the first characters shown so people can tell tokens apart.

const PREFIX = "uuv_mcp_";
const MAX_ACTIVE = 5;
const DAYS = [7, 30, 90];

const hashOf = (token) => crypto.createHash("sha256").update(token).digest("hex");

// { token, hash, prefix }: the token is shown once, the rest is kept
function newTokenValue() {
  const token = `${PREFIX}${crypto.randomBytes(32).toString("base64url")}`;
  return { token, hash: hashOf(token), prefix: token.slice(0, PREFIX.length + 4) };
}

const looksLikeToken = (token) => typeof token === "string" && token.startsWith(PREFIX) && token.length <= 100;

// "active", "revoked" or "expired"
const statusOf = (doc, now = Date.now()) =>
  doc.revokedAt ? "revoked" : new Date(doc.expiresAt).getTime() <= now ? "expired" : "active";

function tokenView(doc, now = Date.now()) {
  return {
    id: String(doc._id ?? doc.id),
    name: doc.name,
    prefix: doc.prefix,
    scopes: doc.scopes,
    createdAt: doc.createdAt,
    expiresAt: doc.expiresAt,
    lastUsedAt: doc.lastUsedAt || null,
    calls: doc.calls || 0,
    status: statusOf(doc, now)
  };
}

// A new token's settings from a request body, or { error }
function tokenRequest(body) {
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 60) : "";
  const scopes = Array.isArray(body?.scopes) ? [...new Set(body.scopes)] : ["read"];
  const days = Number(body?.days);
  if (!name) return { error: "Name the token, e.g. after the client that will use it" };
  if (!scopes.length || scopes.some((scope) => !SCOPES.includes(scope)) || !scopes.includes("read")) {
    return { error: "Scopes are read, or read and write" };
  }
  if (!DAYS.includes(days)) return { error: `It can last ${DAYS.join(", ")} days` };
  return { name, scopes, days };
}

const MESSAGES = {
  tooMany: `You can have up to ${MAX_ACTIVE} active tokens. Revoke one first.`,
  guest: "Guest accounts can't make MCP tokens. Keep the account to connect clients.",
  invalid: "That isn't a token from this account.",
  revoked: "That token has been revoked.",
  expired: "That token has expired."
};

module.exports = { PREFIX, MAX_ACTIVE, DAYS, MESSAGES, hashOf, newTokenValue, looksLikeToken, statusOf, tokenView, tokenRequest };
