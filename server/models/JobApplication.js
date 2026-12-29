const mongoose = require("mongoose");
const { userModel } = require("../utils/userDatabase");
const encrypted = require("./plugins/encrypted");
const { STATUSES, LIMITS, PAY } = require("../services/sections/jobApplicationRules");

// The Job Tracker board: one card per job, moving from Saved to Applied,
// Interview, then Offer or Rejected (services/sections/jobApplicationRules.js)

const dateField = { type: String, match: /^\d{4}-\d{2}-\d{2}$/, default: null };
const payField = (max) => ({ type: Number, min: 0, max, default: null });

const jobApplicationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
      index: true
    },

    company: { type: String, required: true, trim: true, maxlength: LIMITS.company },
    role: { type: String, required: true, trim: true, maxlength: LIMITS.role },
    jobUrl: { type: String, trim: true, maxlength: 2048, default: "" },
    location: { type: String, trim: true, maxlength: LIMITS.location, default: "" },
    status: { type: String, enum: STATUSES, default: "saved" },
    statusChangedAt: { type: Date, default: Date.now },
    appliedOn: dateField,
    interviewOn: dateField,
    decidedOn: dateField,
    notes: { type: String, trim: true, maxlength: LIMITS.notes, default: "" },
    // Pay offered, in US dollars: yearly salary and hourly rate ranges
    salaryMin: payField(PAY.salary.max),
    salaryMax: payField(PAY.salary.max),
    rateMin: payField(PAY.rate.max),
    rateMax: payField(PAY.rate.max),
    jobDescription: { type: String, trim: true, maxlength: LIMITS.jobDescription, default: "" },
    // The resume file sent (PDF or DOCX), in storage/fileStorage.js
    file: {
      type: new mongoose.Schema({ key: String, originalName: String, mimeType: String, size: Number }, { _id: false }),
      default: null
    },
    // The My Resumes design sent: { designId, name }
    resume: {
      type: new mongoose.Schema({ designId: String, name: String }, { _id: false }),
      default: null
    },
    // A copy of the job's Resume Check: the Log Book deletes entries after 72 hours
    check: {
      type: new mongoose.Schema({
        logId: String, overall: Number, atsScore: Number, jobTitle: String, company: String, checkedAt: Date
      }, { _id: false }),
      default: null
    }
  },
  {
    timestamps: true,
    collection: "job_applications"
  }
);

// Stored encrypted with the user's own key (plugins/encrypted.js)
jobApplicationSchema.plugin(encrypted, {
  paths: [
    "company",
    "role",
    "jobUrl",
    "location",
    "notes",
    "jobDescription",
    "file.originalName",
    "check.jobTitle",
    "check.company"
  ]
});

module.exports = userModel("JobApplication", jobApplicationSchema);
