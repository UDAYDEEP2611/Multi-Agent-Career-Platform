// Temporary results (match reports, interview sets, skill plans, generated
// resumes and letters) last as long as the person's plan keeps them, then
// MongoDB deletes them (a TTL index on expiresAt). Saving one for future
// review clears expiresAt, which makes it permanent and counts it against
// the plan's storage (services/billing/retention.js).
//
//   expiresAt: when it goes; null once saved (TTL indexes skip null)
//   savedAt:   when it was saved for review
function retention(schema) {
  schema.add({
    expiresAt: { type: Date, default: null },
    savedAt: { type: Date, default: null }
  });
  schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
}

module.exports = retention;
