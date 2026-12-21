const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { InMemoryTransport } = require("@modelcontextprotocol/sdk/inMemory.js");
const { MCP_SERVER_VERSION, TOOLS } = require("./toolPolicy");

// An MCP client connected in-process to a fresh portfolio MCP server (no
// user: the resume tools only). For the readiness check and the synthetic
// probe, on the server and in the demo.
async function connectInProcess(transport) {
  const { createPortfolioMcpServer } = require("./portfolioMcpServer");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createPortfolioMcpServer({ transport }).connect(serverSide);
  const client = new Client({ name: `uuv-${transport}`, version: MCP_SERVER_VERSION });
  await client.connect(clientSide);
  return client;
}

// Readiness: the tools list is complete. Returns the check's detail
async function checkToolsListed() {
  const client = await connectInProcess("health");
  try {
    const { tools } = await client.listTools();
    const expected = Object.values(TOOLS).filter((tool) => !tool.portfolio).length;
    if (tools.length !== expected) throw new Error(`${tools.length} of ${expected} tools listed`);
    return `${tools.length} tools listed`;
  } finally {
    await client.close();
  }
}

// The synthetic probe: calls read tools as a client would, recorded under
// transport "probe". [{ tool, ok, ms, error? }]
const PROBE_CALLS = [
  ["list_section_schemas", { sections: ["education"] }],
  ["search_skill_catalog", { query: "python" }],
  ["find_job_keywords", { jobDescription: "We need Python, Docker and Kubernetes experience." }]
];

async function runProbe() {
  const client = await connectInProcess("probe");
  const results = [];
  try {
    for (const [name, args] of PROBE_CALLS) {
      const started = Date.now();
      try {
        const result = await client.callTool({ name, arguments: args });
        results.push({ tool: name, ok: !result.isError, ms: Date.now() - started });
      } catch (error) {
        results.push({ tool: name, ok: false, ms: Date.now() - started, error: error.message });
      }
    }
  } finally {
    await client.close();
  }
  return results;
}

module.exports = { connectInProcess, checkToolsListed, runProbe };
