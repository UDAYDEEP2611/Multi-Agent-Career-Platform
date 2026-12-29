const express = require("express");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");
const { requireUnlocked } = require("../controllers/accountController");
const { getMemory, recall, addFact, deleteFact, deleteEpisode, clearAll } = require("../controllers/memoryController");

router.use(requireAuth);
// A locked page: the password and PIN open it (accountController)
router.use(requireUnlocked);

router.get("/", getMemory);
router.get("/recall", recall);
router.post("/facts", addFact);
router.delete("/facts/:id", deleteFact);
router.delete("/episodes/:id", deleteEpisode);
router.delete("/", clearAll);

module.exports = router;
