const express = require("express");
const { rateLimit } = require("express-rate-limit");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");
const { meterUdovra } = require("../services/billing/udovraUsage");
const prep = require("../controllers/careerPrepController");

const perUser = (limit, message) => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit,
  keyGenerator: (req) => String(req.session.userId),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message }
});

// Each build searches the web 5-30 times (the sources have daily limits) and may call the model
const buildLimiter = perUser(15, "You've built several sets and plans already. Try again in 15 minutes.");
// Each answer may be one model call
const answerLimiter = perUser(60, "You've checked a lot of answers. Take a break and try again in 15 minutes.");

router.use(requireAuth);

router.get("/status", prep.status);

router.get("/interview", prep.listPreps);
router.post("/interview", buildLimiter, meterUdovra, prep.createPrep);
router.get("/interview/:prepId", prep.getPrep);
router.post("/interview/:prepId/answer", answerLimiter, meterUdovra, prep.answer);
router.delete("/interview/:prepId", prep.deletePrep);

router.post("/study", buildLimiter, meterUdovra, prep.createStudy);
router.post("/ask", answerLimiter, meterUdovra, prep.ask);

router.get("/gaps", prep.gapSources);
router.get("/plans", prep.listPlans);
router.post("/plans", buildLimiter, meterUdovra, prep.createPlan);
router.get("/plans/:planId", prep.getPlan);
router.patch("/plans/:planId/steps/:stepId", prep.updateStep);
router.delete("/plans/:planId", prep.deletePlan);

module.exports = router;
