const User = require("../models/User");
const McpToken = require("../models/McpToken");
const { createToken, verifyToken, noteUse } = require("../mcp/tokens");
const { tokenView, tokenRequest, DAYS, MAX_ACTIVE, MESSAGES } = require("../mcp/tokenRules");
const { MCP_SERVER_VERSION, SCOPES, policyFor, toolCatalog } = require("../mcp/toolPolicy");
const { connectForUser } = require("../mcp/userToolClient");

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
  const { error, name, scopes, days } = tokenRequest(req.body);
  if (error) return res.status(400).json({ success: false, message: error });
  try {
    const account = await User.findById(userOf(req)).select("isGuest").lean();
    if (account?.isGuest) return res.status(403).json({ success: false, message: MESSAGES.guest });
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

// POST /api/mcp/tokens/test { token }: connects with one of the user's
// tokens, as a client would, and lists the tools its scopes give
exports.testToken = async (req, res) => {
  try {
    const found = await verifyToken(req.body?.token);
    if (found.error || found.user.id !== userOf(req)) {
      return res.status(400).json({ success: false, message: MESSAGES[found.error] || MESSAGES.invalid });
    }
    const client = await connectForUser(found.user, { policy: policyFor(found.token.scopes) });
    try {
      const tools = await client.tools();
      noteUse(found.token._id);
      res.json({ success: true, token: tokenView(found.token), tools });
    } finally {
      await client.close();
    }
  } catch (error) {
    console.error("MCP token test error:", error);
    res.status(500).json({ success: false, message: "Unable to test the token" });
  }
};
