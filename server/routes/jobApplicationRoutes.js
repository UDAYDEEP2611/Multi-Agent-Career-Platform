const express = require("express");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");

const {
  getApplications,
  createApplication,
  updateApplication,
  deleteApplication
} = require("../controllers/jobApplicationController");

router.use(requireAuth);

router.get("/", getApplications);
router.post("/", createApplication);
router.patch("/:applicationId", updateApplication);
router.delete("/:applicationId", deleteApplication);

module.exports = router;
