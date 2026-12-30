const mongoose = require("mongoose");
const { userModel } = require("../utils/userDatabase");
const encrypted = require("./plugins/encrypted");
const retention = require("./plugins/retention");

// Career Prep's interview sets: the questions researched for what the person
// typed, with their sources and the practice answers given
// (services/careerPrep/interviewPrep.js, practice.js)

const MAX_PREPS = 20;

const interviewPrepSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true, index: true },
    title: { type: String, required: true, maxlength: 400 },
    // "interview": questions for a role or skills; "study": sample questions
    // with answers on one subject (services/careerPrep/study.js)
    mode: { type: String, enum: ["interview", "study"], default: "interview" },
    role: { type: String, default: "", maxlength: 400 },
    input: { type: String, default: "", maxlength: 12000 },
    // A Job Tracker card it was made for
    applicationId: { type: String, default: "" },
    topics: { type: [String], default: [] },
    // [{ id, topic, kind, level?, question, answer?, answerPoints, sources, attempts: [{ answer, score, strengths, improve, at }] }]
    questions: { type: mongoose.Schema.Types.Mixed, default: [] },
    // The pipeline's steps: [{ agent, did, ms }]
    steps: { type: mongoose.Schema.Types.Mixed, default: [] },
    notes: { type: [String], default: [] },
    aiUsed: { type: Boolean, default: false }
  },
  { timestamps: true, collection: "interview_preps" }
);

interviewPrepSchema.index({ userId: 1, createdAt: -1 });

// New ones last the plan's retention time unless saved for review; ones
// made before plans have no expiresAt and stay (plugins/retention.js)
interviewPrepSchema.plugin(retention);

// Stored encrypted with the user's own key (plugins/encrypted.js)
interviewPrepSchema.plugin(encrypted, { paths: ["title", "role", "input", "topics", "questions"] });

module.exports = userModel("InterviewPrep", interviewPrepSchema);
module.exports.MAX_PREPS = MAX_PREPS;
