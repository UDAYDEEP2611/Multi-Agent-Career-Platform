const express = require("express");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");
const { requireEntitlement } = require("../services/billing/accountPlan");
const documents = require("../controllers/documentController");

// Built resumes and letters. Version history is Pro (checked on the server)
const versions = requireEntitlement("resumeVersions");

router.use(requireAuth);

router.get("/", documents.listDocuments);
router.get("/versions", versions, documents.listVersions);
router.get("/:id", documents.getDocument);
router.get("/:id/compare/:otherId", versions, documents.compareDocuments);
router.post("/:id/restore", versions, documents.restoreDocument);
router.patch("/:id", versions, documents.labelDocument);

module.exports = router;
