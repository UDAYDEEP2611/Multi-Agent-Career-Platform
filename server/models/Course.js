const mongoose = require("mongoose");
const { userModel } = require("../utils/userDatabase");
const { visibilityPlugin } = require("./plugins/visibility");

// Courses taken outside a degree: online (Coursera, Udemy), bootcamps,
// workshops. Courses inside a degree stay with that education entry.

const monthField = { type: Number, min: 1, max: 12, default: null };
const yearField = { type: Number, min: 1900, max: 2100, default: null };

const courseSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
      index: true
    },

    name: { type: String, required: true, trim: true, maxlength: 150 },
    provider: { type: String, trim: true, maxlength: 120, default: "" },
    completedMonth: monthField,
    completedYear: yearField,
    certificateUrl: { type: String, trim: true, maxlength: 2048, default: "" },
    skills: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] },
    description: { type: String, trim: true, maxlength: 500, default: "" }
  },
  {
    timestamps: true,
    collection: "courses"
  }
);

// Show in portfolio / show in resume
courseSchema.plugin(visibilityPlugin);

module.exports = userModel("Course", courseSchema);
