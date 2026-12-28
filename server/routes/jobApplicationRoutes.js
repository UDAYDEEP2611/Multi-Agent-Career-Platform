const express = require("express");
const router = express.Router();

const requireAuth = require("../middleware/authMiddleware");
const { uploadResumeAttachment } = require("../middleware/uploadMiddleware");

const {
  getApplications,
  createApplication,
  updateApplication,
  deleteApplication,
  resumeFile
} = require("../controllers/jobApplicationController");

router.use(requireAuth);

router.get("/", getApplications);
router.post("/", createApplication);
router.patch("/:applicationId", updateApplication);
router.delete("/:applicationId", deleteApplication);

// The resume file sent for this job (PDF or DOCX, up to 10 MB)
router.post("/:applicationId/resume-file", uploadResumeAttachment, resumeFile.uploadFile);
router.get("/:applicationId/resume-file", resumeFile.getFile);
router.delete("/:applicationId/resume-file", resumeFile.deleteFile);

module.exports = router;
