const mongoose = require("mongoose");
const { userModel } = require("../utils/userDatabase");
const encrypted = require("./plugins/encrypted");
const retention = require("./plugins/retention");
const { afterPrepare } = require("../utils/userDatabase");

// The JobPilot log book: each uploaded resume, the job it was compared
// with, and the results. MongoDB deletes each entry 72 hours after it was
// made (a TTL index), so the log clears itself.

const LOG_LIFETIME_SECONDS = 72 * 60 * 60;

const resumeMatchLogSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    fileName: { type: String, required: true, trim: true, maxlength: 200 },
    fileType: { type: String, required: true, enum: ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/rtf", "text/plain"] },
    // The uploaded file, for Preview; never sent with the list
    file: { type: Buffer, required: true, select: false },
    // The text read from it, to preview files a browser can't show (DOCX, RTF)
    text: { type: String, default: "", select: false },
    // URLs behind clickable text in the file ("LinkedIn" that opens the profile)
    links: { type: [{ _id: false, url: String, text: String }], default: [], select: false },
    jobDescription: { type: String, required: true, maxlength: 8000 },
    jobTitle: { type: String, default: "", maxlength: 120 },
    company: { type: String, default: "", maxlength: 80 },
    candidateName: { type: String, default: "", maxlength: 120 },
    overall: { type: Number, min: 0, max: 100 },
    atsScore: { type: Number, min: 0, max: 100 },
    // { match, ats, recommendations, found, notes, aiUsed }
    result: { type: mongoose.Schema.Types.Mixed, required: true },
    // The candidate's answers about inferred skills: { "git": "yes", "team collaboration": "no" }
    confirmations: { type: mongoose.Schema.Types.Mixed, default: {} }
  },
  { timestamps: true, collection: "resume_match_logs" }
);

resumeMatchLogSchema.plugin(retention);
resumeMatchLogSchema.index({ userId: 1, createdAt: -1 });

// Stored encrypted with the user's own key (plugins/encrypted.js)
resumeMatchLogSchema.plugin(encrypted, {
  paths: [
    "fileName",
    "file",
    "text",
    "links.url",
    "links.text",
    "jobDescription",
    "jobTitle",
    "company",
    "candidateName",
    "result",
    "confirmations"
  ]
});

module.exports = userModel("ResumeMatchLog", resumeMatchLogSchema);

// Databases from before plans: drop the old 72-hour index on createdAt (it
// would delete saved entries too) and give their entries that same end
afterPrepare("ResumeMatchLog", async (Model) => {
  await Model.collection.dropIndex("createdAt_1").catch(() => {});
  await Model.collection.updateMany(
    { expiresAt: { $exists: false } },
    [{ $set: { expiresAt: { $add: ["$createdAt", LOG_LIFETIME_SECONDS * 1000] }, savedAt: null } }]
  );
});
module.exports.LOG_LIFETIME_SECONDS = LOG_LIFETIME_SECONDS;
module.exports.resumeMatchLogSchema = resumeMatchLogSchema;
