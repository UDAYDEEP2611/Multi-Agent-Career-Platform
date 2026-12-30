const express = require("express");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");
const saved = require("../controllers/savedController");

// Storage and Saved Items: temporary results, saving them for review, and
// the plan's storage
router.use(requireAuth);

router.get("/storage", saved.getStorage);
router.get("/", saved.listItems);
router.post("/:kind/:id", saved.saveItem);
router.delete("/:kind/:id", saved.deleteItem);
router.get("/:kind/:id/export", saved.exportItem);

module.exports = router;
