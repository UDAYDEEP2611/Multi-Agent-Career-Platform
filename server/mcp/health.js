const mongoose = require("mongoose");
const { MCP_SERVER_VERSION } = require("./toolPolicy");
const { checkToolsListed } = require("./inProcess");

// Liveness and readiness for the MCP server, for container health checks
// and the admin MCP Status page.
//
//   liveness   the process answers
//   readiness  MongoDB is connected, and an MCP server can start and list
//              its tools (in-process, the same code every transport runs)

const startedAt = Date.now();

function liveness() {
  return { status: "ok", version: MCP_SERVER_VERSION, uptimeSeconds: Math.round((Date.now() - startedAt) / 1000) };
}

async function timed(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    return { name, ok: true, ms: Date.now() - started, detail };
  } catch (error) {
    return { name, ok: false, ms: Date.now() - started, detail: error.message };
  }
}

async function readiness() {
  const checks = await Promise.all([
    timed("database", async () => {
      if (mongoose.connection.readyState !== 1) throw new Error("not connected");
      await mongoose.connection.db.admin().ping();
      return "connected";
    }),
    timed("tools", checkToolsListed)
  ]);
  return { ready: checks.every((check) => check.ok), version: MCP_SERVER_VERSION, checks };
}

module.exports = { liveness, readiness };
