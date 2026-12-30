const JobApplication = require("../models/JobApplication");
const ResumeMatchLog = require("../models/ResumeMatchLog");
const InterviewPrep = require("../models/InterviewPrep");
const GeneratedDocument = require("../models/GeneratedDocument");
const SkillPlan = require("../models/SkillPlan");
const { liveFilter } = require("../services/billing/retention");
const { buildAnalytics } = require("../services/billing/careerAnalytics");

// GET /api/analytics (Pro): trends across the person's own records
exports.getAnalytics = async (req, res) => {
  try {
    const userId = req.session.userId;
    const live = liveFilter();
    const [applications, reports, preps, documents, plans] = await Promise.all([
      JobApplication.find({ userId }).select("status appliedOn createdAt statusChangedAt").lean(),
      ResumeMatchLog.find({ userId, ...live }).select("jobTitle company overall atsScore createdAt result confirmations").sort({ createdAt: -1 }).limit(100).lean(),
      InterviewPrep.find({ userId, ...live }).select("questions createdAt").sort({ createdAt: -1 }).limit(50).lean(),
      GeneratedDocument.find({ userId, ...live }).select("kind groupKey createdAt savedAt expiresAt").lean(),
      SkillPlan.find({ userId, ...live }).select("title skills createdAt").sort({ createdAt: -1 }).lean()
    ]);
    return res.json({ success: true, analytics: buildAnalytics({ applications, reports, preps, documents, plans }) });
  } catch (error) {
    console.error("Analytics error:", error);
    return res.status(500).json({ success: false, message: "We couldn't build your analytics. Please try again." });
  }
};
