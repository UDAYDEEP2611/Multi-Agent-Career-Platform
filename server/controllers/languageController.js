const mongoose = require("mongoose");
const Language = require("../models/Language");
const { MAX_LANGUAGES, PROFICIENCIES, validateLanguage, byProficiency } = require("../services/sections/languageRules");

function handleError(res, error) {
  if (error.code === 11000) {
    return res.status(409).json({ success: false, message: "You already added this language" });
  }
  if (error.name === "ValidationError") {
    return res.status(400).json({ success: false, message: error.message });
  }

  console.error("Language error:", error);

  return res.status(500).json({ success: false, message: "Unable to process language" });
}

async function findOwned(req, res) {
  if (!mongoose.isValidObjectId(req.params.languageId)) {
    res.status(400).json({ success: false, message: "Invalid language ID" });
    return null;
  }

  const language = await Language.findOne({ _id: req.params.languageId, userId: req.session.userId });

  if (!language) {
    res.status(404).json({ success: false, message: "Language not found" });
    return null;
  }

  return language;
}

// GET /api/languages
exports.getLanguages = async (req, res) => {
  try {
    const languages = await Language.find({ userId: req.session.userId });
    return res.json({ success: true, max: MAX_LANGUAGES, proficiencies: PROFICIENCIES, languages: languages.sort(byProficiency) });
  } catch (error) {
    return handleError(res, error);
  }
};

// POST /api/languages
exports.createLanguage = async (req, res) => {
  try {
    const userId = req.session.userId;

    if ((await Language.countDocuments({ userId })) >= MAX_LANGUAGES) {
      return res.status(400).json({ success: false, message: `You can add up to ${MAX_LANGUAGES} languages` });
    }

    const result = validateLanguage(req.body || {});
    if (result.error) return res.status(400).json({ success: false, message: result.error });

    const language = await Language.create({ ...result.data, userId });
    return res.status(201).json({ success: true, language });
  } catch (error) {
    return handleError(res, error);
  }
};

// PATCH /api/languages/:languageId
exports.updateLanguage = async (req, res) => {
  try {
    const language = await findOwned(req, res);
    if (!language) return;

    const result = validateLanguage(req.body || {}, language);
    if (result.error) return res.status(400).json({ success: false, message: result.error });

    language.set(result.data);
    await language.save();
    return res.json({ success: true, language });
  } catch (error) {
    return handleError(res, error);
  }
};

// DELETE /api/languages/:languageId
exports.deleteLanguage = async (req, res) => {
  try {
    const language = await findOwned(req, res);
    if (!language) return;

    await language.deleteOne();
    return res.json({ success: true, message: "Language deleted successfully" });
  } catch (error) {
    return handleError(res, error);
  }
};

