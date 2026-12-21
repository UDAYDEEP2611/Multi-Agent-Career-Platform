const express = require("express");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");
const { updateVisibility, updateManyVisibility } = require("../controllers/visibilityController");

router.use(requireAuth);

router.patch("/:section", updateManyVisibility);
router.patch("/:section/:id", updateVisibility);

module.exports = router;
