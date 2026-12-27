const express = require("express");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");

const {
  getTestScores,
  createTestScore,
  updateTestScore,
  deleteTestScore
} = require("../controllers/testScoreController");

router.use(requireAuth);

router.get("/", getTestScores);
router.post("/", createTestScore);
router.patch("/:testScoreId", updateTestScore);
router.delete("/:testScoreId", deleteTestScore);

module.exports = router;
