const mongoose = require("mongoose");
const TestScore = require("../models/TestScore");
const Education = require("../models/Education");
const Experience = require("../models/Experience");
const { MAX_TEST_SCORES, validateTestScore, newestTestFirst } = require("../services/sections/testScoreRules");

const ASSOCIATED_MODELS = { education: Education, experience: Experience };

// The degree or job a score is associated with must be the user's own
async function associationMissing(userId, data) {
  if (!data.associatedKind) return false;
  return !(await ASSOCIATED_MODELS[data.associatedKind].exists({ _id: data.associatedId, userId }));
}

function handleError(res, error) {
  if (error.name === "ValidationError") {
    return res.status(400).json({ success: false, message: error.message });
  }

  console.error("Test score error:", error);

  return res.status(500).json({ success: false, message: "Unable to process test score" });
}

async function findOwned(req, res) {
  if (!mongoose.isValidObjectId(req.params.testScoreId)) {
    res.status(400).json({ success: false, message: "Invalid test score ID" });
    return null;
  }

  const testScore = await TestScore.findOne({ _id: req.params.testScoreId, userId: req.session.userId });

  if (!testScore) {
    res.status(404).json({ success: false, message: "Test score not found" });
    return null;
  }

  return testScore;
}

const NOT_YOURS = "Associate it with one of your degrees or jobs";

// GET /api/test-scores
exports.getTestScores = async (req, res) => {
  try {
    const testScores = await TestScore.find({ userId: req.session.userId });
    return res.json({ success: true, max: MAX_TEST_SCORES, testScores: testScores.sort(newestTestFirst) });
  } catch (error) {
    return handleError(res, error);
  }
};

// POST /api/test-scores
exports.createTestScore = async (req, res) => {
  try {
    const userId = req.session.userId;

    if ((await TestScore.countDocuments({ userId })) >= MAX_TEST_SCORES) {
      return res.status(400).json({ success: false, message: `You can add up to ${MAX_TEST_SCORES} test scores` });
    }

    const result = validateTestScore(req.body || {});
    if (result.error) return res.status(400).json({ success: false, message: result.error });
    if (await associationMissing(userId, result.data)) return res.status(400).json({ success: false, message: NOT_YOURS });

    const testScore = await TestScore.create({ ...result.data, userId });
    return res.status(201).json({ success: true, testScore });
  } catch (error) {
    return handleError(res, error);
  }
};

// PATCH /api/test-scores/:testScoreId
exports.updateTestScore = async (req, res) => {
  try {
    const testScore = await findOwned(req, res);
    if (!testScore) return;

    const existing = { ...testScore.toObject(), associatedId: testScore.associatedId ? String(testScore.associatedId) : null };
    const result = validateTestScore(req.body || {}, existing);
    if (result.error) return res.status(400).json({ success: false, message: result.error });
    if (await associationMissing(req.session.userId, result.data)) return res.status(400).json({ success: false, message: NOT_YOURS });

    testScore.set(result.data);
    await testScore.save();
    return res.json({ success: true, testScore });
  } catch (error) {
    return handleError(res, error);
  }
};

// DELETE /api/test-scores/:testScoreId
exports.deleteTestScore = async (req, res) => {
  try {
    const testScore = await findOwned(req, res);
    if (!testScore) return;

    await testScore.deleteOne();
    return res.json({ success: true, message: "Test score deleted successfully" });
  } catch (error) {
    return handleError(res, error);
  }
};
