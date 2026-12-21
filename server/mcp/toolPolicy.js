// The portfolio MCP server's version and each tool's version and access
// scope. A token (models/McpToken.js) carries scopes; the server only
// registers the tools those scopes allow, so tools/list shows a client
// exactly what it may call.
//
//   read   look things up, search, review: changes nothing
//   write  changes the portfolio's buffer, settings, visibility or designs
//          (every change is recorded and can be undone)
//
// Bump a tool's version when its inputs or results change shape, and the
// server's version when tools are added or removed. The changelog is
// shown on the admin MCP Status page.

const MCP_SERVER_VERSION = "2.1.0";

const SCOPES = ["read", "write"];

const TOOLS = {
  // Resume tools: no user data
  find_job_keywords: { version: "1.0.0", scope: "read" },
  search_skill_catalog: { version: "1.0.0", scope: "read" },
  group_skills: { version: "1.0.0", scope: "read" },
  check_ats: { version: "1.0.0", scope: "read" },
  evaluate_job_match: { version: "1.0.0", scope: "read" },
  list_section_schemas: { version: "1.0.0", scope: "read" },
  // Portfolio tools: one user's data
  search_portfolio: { version: "1.1.0", scope: "read", portfolio: true },
  find_existing_entry: { version: "1.0.0", scope: "read", portfolio: true },
  check_skill: { version: "1.0.0", scope: "read", portfolio: true },
  get_section_record: { version: "1.0.0", scope: "read", portfolio: true },
  list_buffer: { version: "1.0.0", scope: "read", portfolio: true },
  get_resume_settings: { version: "1.0.0", scope: "read", portfolio: true },
  get_resume_text: { version: "1.0.0", scope: "read", portfolio: true },
  list_entries: { version: "1.0.0", scope: "read", portfolio: true },
  list_custom_designs: { version: "1.0.0", scope: "read", portfolio: true },
  get_portfolio: { version: "1.0.0", scope: "read", portfolio: true },
  build_resume: { version: "1.0.0", scope: "read", portfolio: true },
  add_to_buffer: { version: "1.0.0", scope: "write", portfolio: true },
  update_resume_settings: { version: "1.0.0", scope: "write", portfolio: true },
  set_entry_visibility: { version: "1.0.0", scope: "write", portfolio: true },
  apply_design_plan: { version: "1.0.0", scope: "write", portfolio: true },
  undo_last_change: { version: "1.0.0", scope: "write", portfolio: true }
};

const CHANGELOG = [
  { version: "2.1.0", notes: "search_portfolio 1.1.0 also searches the user's uploaded knowledge documents, by chunk." },
  { version: "2.0.0", notes: "Streamable HTTP transport with bearer tokens, read/write scopes, per-tool versions, health and readiness checks, metrics and incidents." },
  { version: "1.0.0", notes: "stdio and in-process transports; resume and portfolio tools." }
];

// The policy for a connection: every tool for the app's own agents, or what
// a token's scopes allow
function policyFor(scopes = SCOPES) {
  const granted = new Set(scopes.filter((scope) => SCOPES.includes(scope)));
  return { scopes: [...granted], allows: (name) => Boolean(TOOLS[name]) && granted.has(TOOLS[name].scope) };
}

// For the admin and access pages
function toolCatalog() {
  return Object.entries(TOOLS).map(([name, tool]) => ({ name, version: tool.version, scope: tool.scope, needsUser: Boolean(tool.portfolio) }));
}

module.exports = { MCP_SERVER_VERSION, SCOPES, TOOLS, CHANGELOG, policyFor, toolCatalog };
