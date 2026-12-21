const mongoose = require("mongoose");

// A personal access token for the portfolio MCP server over HTTP
// (mcp/httpTransport.js). Only a SHA-256 hash of the token is kept; the
// token itself is shown once, when it's made. Scopes limit the tools it can
// list and call (mcp/toolPolicy.js). In the main database, so a request can
// find the token before it knows the user.
const mcpTokenSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, trim: true, maxlength: 60, required: true },
    // "uuv_mcp_ab12": enough to recognise it in a list
    prefix: { type: String, maxlength: 20, required: true },
    hash: { type: String, required: true, unique: true, maxlength: 64 },
    scopes: { type: [String], enum: ["read", "write"], default: ["read"] },
    expiresAt: { type: Date, required: true },
    lastUsedAt: { type: Date, default: null },
    calls: { type: Number, min: 0, default: 0 },
    revokedAt: { type: Date, default: null }
  },
  { timestamps: true, collection: "mcp_tokens" }
);

module.exports = mongoose.model("McpToken", mcpTokenSchema);
