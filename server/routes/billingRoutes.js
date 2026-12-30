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
// Stripe's events: the raw body, for the signature check (app.js skips its
// JSON parser for this path)
router.post("/stripe/webhook", express.raw({ type: "application/json", limit: "1mb" }), billing.stripeWebhook);

router.use(requireSignedIn);
router.get("/", billing.getBilling);
// The demo checkout: no payment, and refused when BILLING_MODE=live
router.post("/demo/pro", changeLimiter, billing.activateDemoPro);
router.post("/demo/free", changeLimiter, billing.returnToFree);
// The creator's account: any plan, never charged
router.post("/creator/:plan", changeLimiter, billing.setCreatorPlan);
// Paying: Stripe Checkout, and the Customer Portal for cards and canceling
router.post("/checkout", changeLimiter, billing.startCheckout);
router.post("/portal", changeLimiter, billing.openPortal);

module.exports = router;
