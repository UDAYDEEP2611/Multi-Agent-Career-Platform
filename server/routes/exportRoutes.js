const express = require("express");
const { rateLimit } = require("express-rate-limit");
const router = express.Router();

const requireSignedIn = require("../middleware/requireSignedIn");
const { exportPdf } = require("../controllers/exportController");

// Each export starts a Chrome page, so keep it to a sensible number
const exportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  keyGenerator: (req) => String(req.session.userId),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "You've exported a lot of documents. Try again in 15 minutes." }
});

// A page with inlined pictures can be several megabytes
router.post("/pdf", requireSignedIn, exportLimiter, express.json({ limit: "20mb" }), exportPdf);

module.exports = router;
