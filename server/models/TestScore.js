const mongoose = require("mongoose");
const { userModel } = require("../utils/userDatabase");
const { visibilityPlugin } = require("./plugins/visibility");
const { ASSOCIATION_KINDS, LIMITS } = require("../services/sections/testScoreRules");

// Test scores: GRE, GMAT, IELTS, TOEFL, a final exam. Optionally associated
// with one of the user's degrees or jobs.

const testScoreSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
      index: true
    },

    title: { type: String, required: true, trim: true, maxlength: LIMITS.title },
    score: { type: String, required: true, trim: true, maxlength: LIMITS.score },
    associatedKind: { type: String, enum: [...ASSOCIATION_KINDS, null], default: null },
    associatedId: { type: mongoose.Schema.Types.ObjectId, default: null },
    testMonth: { type: Number, min: 1, max: 12, default: null },
    testYear: { type: Number, min: 1900, max: 2100, default: null },
    description: { type: String, trim: true, maxlength: LIMITS.description, default: "" }
  },
  {
    timestamps: true,
    collection: "test_scores"
  }
);

// Show in portfolio / show in resume
testScoreSchema.plugin(visibilityPlugin);

module.exports = userModel("TestScore", testScoreSchema);
