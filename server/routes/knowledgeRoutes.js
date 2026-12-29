const express = require("express");
const rateLimit = require("express-rate-limit");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");
const { requireUnlocked } = require("../controllers/accountController");
const { uploadTextDocument } = require("../middleware/uploadMiddleware");
const { listDocuments, getDocument, addText, upload, deleteDocument, search } = require("../controllers/knowledgeController");

router.use(requireAuth);
// A locked page: the password and PIN open it (accountController)
router.use(requireUnlocked);

// Each new document is embedded: a few a minute per user
const ingestLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  keyGenerator: (req) => String(req.session.userId),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Too many documents at once; wait a minute and try again." }
});

router.get("/", listDocuments);
router.post("/search", search);
router.post("/text", ingestLimiter, addText);
router.post("/upload", ingestLimiter, uploadTextDocument, upload);
router.get("/:id", getDocument);
router.delete("/:id", deleteDocument);

module.exports = router;
