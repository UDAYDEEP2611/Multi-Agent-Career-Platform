const express = require("express");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");
const { requireEntitlement } = require("../services/billing/accountPlan");
const { getAnalytics } = require("../controllers/analyticsController");

// Career analytics is Pro, checked on the server
router.get("/", requireAuth, requireEntitlement("careerAnalytics"), getAnalytics);

module.exports = router;
