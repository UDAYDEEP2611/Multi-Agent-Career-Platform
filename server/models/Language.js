const mongoose = require("mongoose");
const { userModel } = require("../utils/userDatabase");
const { visibilityPlugin } = require("./plugins/visibility");

// Languages the user speaks, with how well, strongest first

const { PROFICIENCIES, normalizeLanguageName } = require("../services/sections/languageRules");

const languageSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true
    },

    name: { type: String, required: true, trim: true, maxlength: 60 },
    normalizedName: { type: String, required: true },
    proficiency: { type: String, enum: PROFICIENCIES, default: "Professional" },
    note: { type: String, trim: true, maxlength: 120, default: "" }
  },
  {
    timestamps: true,
    collection: "languages"
  }
);

languageSchema.pre("validate", function () {
  if (typeof this.name === "string") {
    this.normalizedName = normalizeLanguageName(this.name);
  }
});

languageSchema.index({ userId: 1, normalizedName: 1 }, { unique: true });

// Show in portfolio / show in resume
languageSchema.plugin(visibilityPlugin);

module.exports = userModel("Language", languageSchema);
module.exports.PROFICIENCIES = PROFICIENCIES;
module.exports.normalizeLanguageName = normalizeLanguageName;
