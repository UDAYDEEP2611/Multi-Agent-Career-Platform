const mongoose = require("mongoose");
const { userModel } = require("../utils/userDatabase");
const encrypted = require("./plugins/encrypted");
const retention = require("./plugins/retention");

// Career Prep's skill gap plans: the missing skills, each with steps
// (courses, a project, a certification) that are ticked off as they're done
// (services/careerPrep/gapPlan.js)

const MAX_PLANS = 10;

const skillPlanSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true, index: true },
    title: { type: String, required: true, maxlength: 600 },
    target: { type: String, default: "", maxlength: 600 },
    // Where the gaps came from: a Resume Check, a job description, or typed
    from: { type: String, enum: ["check", "job", "skills"], required: true },
    applicationId: { type: String, default: "" },
    hoursPerWeek: { type: Number, min: 1, max: 40, required: true },
    weeks: { type: Number, min: 1 },
    hoursRequired: { type: Number, min: 0 },
    // [{ id, name, importance, why, group, proveOnly, steps: [{ id, kind, title, detail, url, hours, week, done, doneAt, ... }] }]
    skills: { type: mongoose.Schema.Types.Mixed, default: [] },
    steps: { type: mongoose.Schema.Types.Mixed, default: [] },
    notes: { type: [String], default: [] },
    aiUsed: { type: Boolean, default: false }
  },
  { timestamps: true, collection: "skill_plans" }
);

skillPlanSchema.index({ userId: 1, createdAt: -1 });

// New ones last the plan's retention time unless saved for review; ones
// made before plans have no expiresAt and stay (plugins/retention.js)
skillPlanSchema.plugin(retention);

// Stored encrypted with the user's own key (plugins/encrypted.js)
skillPlanSchema.plugin(encrypted, { paths: ["title", "target", "skills"] });

module.exports = userModel("SkillPlan", skillPlanSchema);
module.exports.MAX_PLANS = MAX_PLANS;
