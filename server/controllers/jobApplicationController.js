const mongoose = require("mongoose");
const JobApplication = require("../models/JobApplication");
const ResumeMatchLog = require("../models/ResumeMatchLog");
const { deleteFile } = require("../storage/fileStorage");
const { createFileHandlers } = require("./experienceFileController");
const {
  STATUSES, MAX_APPLICATIONS, validateApplication, checkFrom, byNextInterview
} = require("../services/sections/jobApplicationRules");

// The Job Tracker (dashboard/applications): job applications on a board

function handleError(res, error) {
  if (error.name === "ValidationError") {
    return res.status(400).json({ success: false, message: error.message });
  }

  console.error("Job application error:", error);

  return res.status(500).json({ success: false, message: "Unable to process the job application" });
}

async function findOwned(req, res) {
  if (!mongoose.isValidObjectId(req.params.applicationId)) {
    res.status(400).json({ success: false, message: "Invalid application ID" });
    return null;
  }

  const application = await JobApplication.findOne({ _id: req.params.applicationId, userId: req.session.userId });

  if (!application) {
    res.status(404).json({ success: false, message: "Application not found" });
    return null;
  }

  return application;
}

// matchLogId: a Log Book entry to copy the Resume Check score from, or
// null to remove it. undefined leaves the copy as it is.
async function checkFor(userId, matchLogId) {
  if (matchLogId === undefined) return { keep: true };
  if (matchLogId === null || matchLogId === "") return { check: null };
  if (!mongoose.isValidObjectId(matchLogId)) return { error: "That Resume Check isn't in your Log Book" };
  const log = await ResumeMatchLog.findOne({ _id: matchLogId, userId }).select("overall atsScore jobTitle company createdAt").lean();
  if (!log) return { error: "That Resume Check isn't in your Log Book any more (unsaved entries are kept 24 hours on Free and 72 on Pro)" };
  return { check: checkFrom(log) };
}

// By column, then the soonest interview first (services/sections/jobApplicationRules.js)
const sorted = (applications) => {
  const withinColumn = byNextInterview();
  return [...applications].sort((a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || withinColumn(a, b));
};

// GET /api/applications
exports.getApplications = async (req, res) => {
  try {
    const applications = await JobApplication.find({ userId: req.session.userId }).lean();
    return res.json({ success: true, max: MAX_APPLICATIONS, statuses: STATUSES, applications: sorted(applications) });
  } catch (error) {
    return handleError(res, error);
  }
};

// POST /api/applications { company, role, jobUrl?, location?, status?, notes?, jobDescription?, salaryMin/Max?, rateMin/Max?, resume?, matchLogId?, dates? }
exports.createApplication = async (req, res) => {
  try {
    const userId = req.session.userId;

    if ((await JobApplication.countDocuments({ userId })) >= MAX_APPLICATIONS) {
      return res.status(400).json({ success: false, message: `You can track up to ${MAX_APPLICATIONS} applications. Delete old ones first.` });
    }

    const { matchLogId, ...body } = req.body || {};
    const result = validateApplication(body);
    if (result.error) return res.status(400).json({ success: false, message: result.error });
    const linked = await checkFor(userId, matchLogId);
    if (linked.error) return res.status(400).json({ success: false, message: linked.error });

    const application = await JobApplication.create({ ...result.data, check: linked.keep ? null : linked.check, userId });
    return res.status(201).json({ success: true, application });
  } catch (error) {
    return handleError(res, error);
  }
};

// PATCH /api/applications/:applicationId (moving a card sends { status })
exports.updateApplication = async (req, res) => {
  try {
    const application = await findOwned(req, res);
    if (!application) return;

    const { matchLogId, ...body } = req.body || {};
    const result = validateApplication(body, application.toObject());
    if (result.error) return res.status(400).json({ success: false, message: result.error });
    const linked = await checkFor(req.session.userId, matchLogId);
    if (linked.error) return res.status(400).json({ success: false, message: linked.error });

    application.set(result.data);
    if (!linked.keep) application.check = linked.check;
    await application.save();
    return res.json({ success: true, application });
  } catch (error) {
    return handleError(res, error);
  }
};

// DELETE /api/applications/:applicationId
exports.deleteApplication = async (req, res) => {
  try {
    const application = await findOwned(req, res);
    if (!application) return;

    await application.deleteOne();
    await deleteFile(application.file?.key);
    return res.json({ success: true, message: "Application deleted" });
  } catch (error) {
    return handleError(res, error);
  }
};

// POST/GET/DELETE /api/applications/:applicationId/resume-file: the resume
// file sent for this job, kept on the card
exports.resumeFile = createFileHandlers({
  folder: "job-applications",
  responseKey: "application",
  findItem: async (req, res) => {
    const application = await findOwned(req, res);
    return application && { parent: application, item: application };
  }
});
