const observability = require("./observability");
const { syncIncidents } = require("./incidents");
const incidentStore = require("./incidentStore");

// Ties the metrics to the incidents: each tool call is recorded, then the
// conditions are checked (at most every 10 seconds) and incidents opened or
// resolved. Failures here never fail a tool call.

function record(call) {
  observability.recordCall(call);
  syncIncidents(incidentStore, observability.conditions()).catch((error) => console.error("MCP incident check failed:", error.message));
}

// A full check, with the readiness result, when the status page is opened
async function check(ready = null) {
  await syncIncidents(incidentStore, observability.conditions(Date.now(), { ready }), { force: true });
}

module.exports = { record, check, incidentStore };
