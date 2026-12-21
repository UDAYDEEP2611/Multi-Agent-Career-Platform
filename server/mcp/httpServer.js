// The portfolio MCP server over Streamable HTTP, on its own: for running
// MCP as a separate container that scales apart from the web app (see
// docker-compose.yml). The web app also serves the same endpoints at /mcp.
//
//   MONGODB_URI=… npm run mcp:http      (MCP_PORT, default 8765)
require("dotenv").config({ quiet: true, path: require("path").join(__dirname, "..", ".env") });

const express = require("express");
const mongoose = require("mongoose");
const { mountMcp } = require("./httpTransport");
const { MCP_SERVER_VERSION } = require("./toolPolicy");
require("../models/userModels");

function createMcpApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  mountMcp(app);
  app.get("/", (req, res) => res.json({ name: "ultraunityverse-portfolio", version: MCP_SERVER_VERSION, endpoint: "/mcp", health: "/mcp/health", ready: "/mcp/ready" }));
  app.use((req, res) => res.status(404).json({ success: false, message: "Not found" }));
  return app;
}

async function main() {
  if (!process.env.MONGODB_URI) {
    console.error("Set MONGODB_URI.");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);
  const port = Number(process.env.MCP_PORT) || 8765;
  const server = createMcpApp().listen(port, () => console.log(`Portfolio MCP server ${MCP_SERVER_VERSION}: http://localhost:${port}/mcp`));
  const stop = () => server.close(() => mongoose.disconnect().finally(() => process.exit(0)));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

if (require.main === module) main().catch((error) => {
  console.error(error);
  process.exit(1);
});

module.exports = { createMcpApp };
