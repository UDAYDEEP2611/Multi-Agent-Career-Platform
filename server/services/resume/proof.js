// Proof on a resume line: each task point (a resume bullet) can link to what
// shows it's true: a repo, demo, certificate or document.
//   proofUrl     the link ("" for none)
//   proofNote    one short line on what the link shows
//   proofStatus  "none" (no proof yet), "partly" (supports the claim but
//                doesn't show all of it) or "proven" (anyone can open it and
//                see the claim is true)
// Points saved before proof existed have none of these: they read as "none".
// The demo keeps the same rules (client/src/demo/demoStore.js, taskProof).

const PROOF_STATUSES = ["none", "partly", "proven"];
const PROOF_LIMITS = { url: 2048, note: 200 };
const PROOF_FIELDS = ["proofUrl", "proofNote", "proofStatus"];

// A point's proof, with the defaults for points saved before proof existed
function proofOf(task = {}) {
  return {
    proofUrl: typeof task.proofUrl === "string" ? task.proofUrl : "",
    proofNote: typeof task.proofNote === "string" ? task.proofNote : "",
    proofStatus: PROOF_STATUSES.includes(task.proofStatus) ? task.proofStatus : "none"
  };
}

const hasProofFields = (body = {}) => PROOF_FIELDS.some((field) => body[field] !== undefined);

// The proof fields sent in body, checked against what the point already has:
// { fields } (only those sent, cleaned) or { error }
function readProof(body = {}, existing = {}) {
  const fields = {};

  if (body.proofUrl !== undefined) {
    if (body.proofUrl !== null && typeof body.proofUrl !== "string") return { error: "The proof link must be text" };
    const url = String(body.proofUrl ?? "").trim();
    if (url.length > PROOF_LIMITS.url) return { error: `The proof link can be up to ${PROOF_LIMITS.url} characters` };
    if (url) {
      let parsed;
      try {
        parsed = new URL(url);
      } catch {
        return { error: "The proof link must be a full web address (https://...)" };
      }
      if (!["http:", "https:"].includes(parsed.protocol)) return { error: "The proof link must start with http:// or https://" };
    }
    fields.proofUrl = url;
  }

  if (body.proofNote !== undefined) {
    if (body.proofNote !== null && typeof body.proofNote !== "string") return { error: "The proof note must be text" };
    // One line
    const note = String(body.proofNote ?? "").replace(/\s+/g, " ").trim();
    if (note.length > PROOF_LIMITS.note) return { error: `The proof note can be up to ${PROOF_LIMITS.note} characters` };
    fields.proofNote = note;
  }

  if (body.proofStatus !== undefined) {
    if (!PROOF_STATUSES.includes(body.proofStatus)) return { error: `The proof status must be one of: ${PROOF_STATUSES.join(", ")}` };
    fields.proofStatus = body.proofStatus;
  }

  // Proven means someone can open it: that takes a link
  const after = { ...proofOf(existing), ...fields };
  if (after.proofStatus === "proven" && !after.proofUrl) return { error: "Add a proof link to mark this point as proven" };

  return { fields };
}

module.exports = { PROOF_STATUSES, PROOF_LIMITS, PROOF_FIELDS, proofOf, readProof, hasProofFields };
