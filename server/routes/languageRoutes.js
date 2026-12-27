const express = require("express");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");

const {
  getLanguages,
  createLanguage,
  updateLanguage,
  deleteLanguage
} = require("../controllers/languageController");

router.use(requireAuth);

router.get("/", getLanguages);
router.post("/", createLanguage);
router.patch("/:languageId", updateLanguage);
router.delete("/:languageId", deleteLanguage);

module.exports = router;
