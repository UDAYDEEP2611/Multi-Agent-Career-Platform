const mongoose = require("mongoose");
const { userModel } = require("../utils/userDatabase");
const encrypted = require("./plugins/encrypted");
const retention = require("./plugins/retention");

// Resumes from the CV Maker and letters from the Cover Letter Writer. Each
// one built is kept for the plan's retention time (24 or 72 hours); saving it
// for future review keeps it. Saved resumes for the same job are its
// versions: Pro can compare and restore them (services/billing/documents.js).
const KINDS = ["resume", "cover-letter"];
// The most kept at once, saved or not
const MAX_DOCUMENTS = 200;
// Content over this is refused (a resume is usually 5-30 KB)
const MAX_CONTENT_BYTES = 300 * 1024;

const generatedDocumentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    kind: { type: String, enum: KINDS, required: true, immutable: true },
    title: { type: String, trim: true, maxlength: 200, default: "" },
    // The job it was made for
    job: {
      title: { type: String, trim: true, maxlength: 120, default: "" },
      company: { type: String, trim: true, maxlength: 80, default: "" },
      applicationId: { type: String, trim: true, maxlength: 24, default: "" }
    },
    // Groups versions for the same job: a hash of the job, so the database
    // never holds the job's name in the clear ("" for no job)
    groupKey: { type: String, maxlength: 64, default: "" },
    // A name the person gives a version ("Shorter summary")
    label: { type: String, trim: true, maxlength: 80, default: "" },
    // The resume or letter as the page shows it
    content: { type: mongoose.Schema.Types.Mixed, required: true },
    // Spots the same content saved twice
    contentHash: { type: String, maxlength: 64, default: "" },
    // The saved version this one was restored from
    restoredFrom: { type: String, maxlength: 24, default: "" }
  },
  { timestamps: true, collection: "generated_documents" }
);

generatedDocumentSchema.plugin(retention);
generatedDocumentSchema.index({ userId: 1, kind: 1, createdAt: -1 });
generatedDocumentSchema.index({ userId: 1, groupKey: 1, createdAt: -1 });

// Stored encrypted with the user's own key (plugins/encrypted.js)
generatedDocumentSchema.plugin(encrypted, { paths: ["title", "job.title", "job.company", "label", "content"] });

module.exports = userModel("GeneratedDocument", generatedDocumentSchema);
module.exports.KINDS = KINDS;
module.exports.MAX_DOCUMENTS = MAX_DOCUMENTS;
module.exports.MAX_CONTENT_BYTES = MAX_CONTENT_BYTES;
