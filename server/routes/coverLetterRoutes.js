const express = require("express");
const { rateLimit } = require("express-rate-limit");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");
const { meterUdovra } = require("../services/billing/udovraUsage");
const { writeLetter } = require("../controllers/coverLetterController");

// Each letter is a match plus up to 2 model calls
const letterLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => String(req.session.userId),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "You've written several letters already. Try again in 15 minutes." }
});

router.post("/", requireAuth, letterLimiter, meterUdovra, writeLetter);

module.exports = router;
