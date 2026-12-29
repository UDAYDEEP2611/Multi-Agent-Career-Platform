const mongoose = require("mongoose");
const { prepareUserDatabase, runAsUser } = require("./userDatabase");

// Records entries in a user's own activity log (models/ActivityLog.js).
// Logging never fails the request it describes.

const { sectionFromPath, actionFor, labelFrom } = require("./activityText");

const clientInfo = (req) => ({
  ip: String(req.ip || "").slice(0, 64),
  userAgent: String(req.get?.("user-agent") || "").slice(0, 300)
});

async function recordActivity(userId, entry) {
  try {
    await prepareUserDatabase(userId);
    const ActivityLog = require("../models/ActivityLog");

    await runAsUser(userId, () =>
      ActivityLog.create({ userId: new mongoose.Types.ObjectId(String(userId)), ...entry })
    );
  } catch (error) {
    // Shutting down (or a test closing its database) while an entry was
    // still being written: there's nowhere left to write it
    if (error?.name === "MongoClientClosedError") return;
    console.error("Activity log error:", error);
  }
}

// Sign-in events for a regular user (admins have no database)
const recordAuthEvent = (req, userId, action, label = "") =>
  recordActivity(userId, { kind: "auth", action, label, ...clientInfo(req) });

// Middleware for portfolio routes: after a successful change, records what
// was created, updated or deleted. Hooks each request once.
function trackChanges(req, res) {
  if (req.activityTracked || !["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return;
  req.activityTracked = true;

  const path = req.originalUrl.split("?")[0];

  // Checks, building a resume or cover letter and the activity log itself aren't changes
  if (/\/api\/skills\/check$/.test(path) || path.startsWith("/api/account") || path.startsWith("/api/resume") || path.startsWith("/api/cover-letter")) return;

  let body;
  const json = res.json.bind(res);
  res.json = (payload) => {
    body = payload;
    return json(payload);
  };

  const userId = req.session.userId;

  res.on("finish", () => {
    if (res.statusCode < 200 || res.statusCode >= 300) return;

    recordActivity(userId, {
      kind: "data",
      action: actionFor(req.method, path),
      section: sectionFromPath(path),
      label: req.method === "DELETE" ? "" : labelFrom(body),
      method: req.method,
      path,
      ...clientInfo(req)
    });
  });
}

module.exports = { recordActivity, recordAuthEvent, trackChanges, sectionFromPath };
