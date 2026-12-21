// Incidents from the MCP server's conditions (observability.js):
//
//   a condition appears          → an incident opens (one per condition key)
//   it's still there             → lastSeenAt moves on; severity can rise
//   gone for 5 quiet minutes     → resolved automatically, noted in the timeline
//   an admin acknowledges it,    → recorded in the timeline, with the root
//   writes the root cause and      cause analysis kept on the incident
//   resolution, or resolves it
//
// The store is injected: MongoDB on the server (incidentStore.js), the
// browser's storage in the demo.

const RESOLVE_AFTER_MS = 5 * 60 * 1000;
const SYNC_EVERY_MS = 10 * 1000;
const SEVERITY = { warning: 1, critical: 2 };
const STATUSES = ["open", "acknowledged", "resolved"];

let lastSync = 0;

async function syncIncidents(store, active, { now = Date.now(), force = false } = {}) {
  if (!force && now - lastSync < SYNC_EVERY_MS) return;
  lastSync = now;
  const open = await store.listOpen();
  const at = new Date(now).toISOString();

  for (const condition of active) {
    const existing = open.find((incident) => incident.key === condition.key);
    if (!existing) {
      await store.create({
        key: condition.key,
        kind: condition.kind,
        tool: condition.tool,
        severity: condition.severity,
        title: condition.message,
        status: "open",
        openedAt: at,
        lastSeenAt: at,
        rootCause: "",
        resolution: "",
        timeline: [{ at, type: "opened", by: "monitor", text: condition.message }]
      });
      continue;
    }
    const worse = SEVERITY[condition.severity] > SEVERITY[existing.severity];
    await store.update(existing.id, { lastSeenAt: at, title: condition.message, ...(worse ? { severity: condition.severity } : {}) },
      worse ? { at, type: "escalated", by: "monitor", text: `Now ${condition.severity}: ${condition.message}` } : null);
  }

  for (const incident of open) {
    if (active.some((condition) => condition.key === incident.key)) continue;
    if (now - new Date(incident.lastSeenAt).getTime() < RESOLVE_AFTER_MS) continue;
    await store.update(incident.id, { status: "resolved", resolvedAt: at, resolvedBy: "monitor" },
      { at, type: "resolved", by: "monitor", text: `Condition cleared for ${RESOLVE_AFTER_MS / 60000} minutes` });
  }
}

// An admin's change: { status?, rootCause?, resolution?, note? }
async function updateIncident(store, id, changes, by) {
  const incident = await store.get(id);
  if (!incident) return null;
  const at = new Date().toISOString();
  const set = {};
  const entries = [];
  if (changes.status && STATUSES.includes(changes.status) && changes.status !== incident.status) {
    set.status = changes.status;
    if (changes.status === "resolved") Object.assign(set, { resolvedAt: at, resolvedBy: by });
    if (changes.status !== "resolved") Object.assign(set, { resolvedAt: null, resolvedBy: "" });
    entries.push({ at, type: changes.status, by, text: changes.status === "acknowledged" ? "Acknowledged" : changes.status === "resolved" ? "Resolved" : "Reopened" });
  }
  for (const field of ["rootCause", "resolution"]) {
    if (typeof changes[field] === "string" && changes[field].trim() !== (incident[field] || "")) {
      set[field] = changes[field].trim().slice(0, 2000);
      entries.push({ at, type: "rca", by, text: `${field === "rootCause" ? "Root cause" : "Resolution"} updated` });
    }
  }
  if (typeof changes.note === "string" && changes.note.trim()) entries.push({ at, type: "note", by, text: changes.note.trim().slice(0, 1000) });
  for (const [index, entry] of entries.entries()) await store.update(id, index === 0 ? set : {}, entry);
  if (!entries.length && Object.keys(set).length) await store.update(id, set, null);
  return store.get(id);
}

module.exports = { syncIncidents, updateIncident, STATUSES, RESOLVE_AFTER_MS };
