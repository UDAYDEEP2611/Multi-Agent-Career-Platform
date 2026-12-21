const User = require("../models/User");
const McpToken = require("../models/McpToken");
const { createToken, tokenView, DAYS, MAX_ACTIVE } = require("../mcp/tokens");
const { MCP_SERVER_VERSION, SCOPES, toolCatalog } = require("../mcp/toolPolicy");

// MCP Access page: the tools, and the user's personal access tokens for
// connecting MCP clients over HTTP.

const userOf = (req) => String(req.session.userId);

// GET /api/mcp: the server, its tools, and the user's tokens
exports.getAccess = async (req, res) => {
  try {
    const tokens = await McpToken.find({ userId: userOf(req) }).sort({ createdAt: -1 }).limit(30).lean();
    res.json({
      success: true,
      server: { name: "ultraunityverse-portfolio", version: MCP_SERVER_VERSION, transport: "streamable-http", path: "/mcp", enabled: process.env.MCP_HTTP_ENABLED !== "false" },
      tools: toolCatalog(),
      tokens: tokens.map((doc) => tokenView(doc)),
      options: { scopes: SCOPES, days: DAYS, maxActive: MAX_ACTIVE }
    });
  } catch (error) {
    console.error("MCP access error:", error);
    res.status(500).json({ success: false, message: "Unable to load MCP access" });
  }
};

// POST /api/mcp/tokens { name, scopes: ["read"] | ["read","write"], days }
exports.createToken = async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 60) : "";
  const scopes = Array.isArray(req.body?.scopes) ? [...new Set(req.body.scopes)] : ["read"];
  const days = Number(req.body?.days);
  if (!name) return res.status(400).json({ success: false, message: "Name the token, e.g. after the client that will use it" });
  if (!scopes.length || scopes.some((scope) => !SCOPES.includes(scope)) || !scopes.includes("read")) {
    return res.status(400).json({ success: false, message: "Scopes are read, or read and write" });
  }
  if (!DAYS.includes(days)) return res.status(400).json({ success: false, message: `It can last ${DAYS.join(", ")} days` });
  try {
    const account = await User.findById(userOf(req)).select("isGuest").lean();
    if (account?.isGuest) return res.status(403).json({ success: false, message: "Guest accounts can't make MCP tokens. Keep the account to connect clients." });
    const { token, view } = await createToken(userOf(req), { name, scopes, days });
    res.status(201).json({ success: true, token, tokenInfo: view });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    console.error("MCP token error:", error);
    res.status(500).json({ success: false, message: "Unable to make the token" });
  }
};

// DELETE /api/mcp/tokens/:id: revoke
exports.revokeToken = async (req, res) => {
  try {
    const result = await McpToken.updateOne({ _id: req.params.id, userId: userOf(req), revokedAt: null }, { $set: { revokedAt: new Date() } }).catch(() => ({ matchedCount: 0 }));
    if (!result.matchedCount) return res.status(404).json({ success: false, message: "Token not found" });
    res.json({ success: true });
  } catch (error) {
    console.error("MCP revoke error:", error);
    res.status(500).json({ success: false, message: "Unable to revoke the token" });
  }
};
