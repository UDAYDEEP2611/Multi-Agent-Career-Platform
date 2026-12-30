const mongoose = require("mongoose");
const { userDbName } = require("../../utils/userDatabase");

// Temporary results last the plan's retention time (Free 24 hours, Pro 72),
// counted from when they were made. MongoDB removes them at expiresAt (a TTL
// index, models/plugins/retention.js); lists skip ones past their time that
// it hasn't got to yet.
//
// Core portfolio data (profile, experience, skills...) never has expiresAt,
// so it never expires. Neither does anything saved for future review.

const HOUR = 60 * 60 * 1000;

// The collections holding temporary results
const TEMPORARY_COLLECTIONS = ["resume_match_logs", "interview_preps", "skill_plans", "generated_documents"];

const expiryFor = (limits, from = new Date()) => new Date(new Date(from).getTime() + limits.retentionHours * HOUR);

// Matches saved records and temporary ones still within their time
const liveFilter = (now = new Date()) => ({ $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] });

// After an upgrade: unsaved results still here get the longer time, counted
// from when each was made. Never shortens anything, so a downgrade leaves
// existing results their time; new ones get the plan's shorter time.
async function extendRetention(userId, hours, now = new Date()) {
  const db = mongoose.connection.client.db(userDbName(userId));
  let extended = 0;
  for (const name of TEMPORARY_COLLECTIONS) {
    const result = await db.collection(name).updateMany(
      { expiresAt: { $type: "date", $gt: now } },
      [{ $set: { expiresAt: { $max: ["$expiresAt", { $add: ["$createdAt", hours * HOUR] }] } } }]
    );
    extended += result.modifiedCount;
  }
  return extended;
}

module.exports = { HOUR, TEMPORARY_COLLECTIONS, expiryFor, liveFilter, extendRetention };
