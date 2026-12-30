const express = require("express");
const { rateLimit } = require("express-rate-limit");
const router = express.Router();

const requireSignedIn = require("../middleware/requireSignedIn");
const billing = require("../controllers/billingController");

// Switching plans back and forth is cheap, but there's no reason to do it often
const changeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => String(req.session.userId),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "You've changed plans several times. Try again in 15 minutes." }
});

router.get("/plans", billing.getPlans);

router.use(requireSignedIn);
router.get("/", billing.getBilling);
// The demo checkout: no payment, and refused when BILLING_MODE=live
router.post("/demo/pro", changeLimiter, billing.activateDemoPro);
router.post("/demo/free", changeLimiter, billing.returnToFree);

module.exports = router;
