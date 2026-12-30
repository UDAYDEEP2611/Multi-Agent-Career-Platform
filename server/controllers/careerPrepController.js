const mongoose = require("mongoose");
const User = require("../models/User");
const InterviewPrep = require("../models/InterviewPrep");
const SkillPlan = require("../models/SkillPlan");
const ResumeMatchLog = require("../models/ResumeMatchLog");
const JobApplication = require("../models/JobApplication");
const { gatherResumeData } = require("../services/resume/resumeData");
const { ollamaStatus, createOllamaLlm } = require("../services/resume/ollama");
const { fetchPublicPage } = require("../services/match/fetchJobPage");
const { sourceStatus, braveOn } = require("../services/careerPrep/research");
const { buildInterviewPrep, parsePrepRequest } = require("../services/careerPrep/interviewPrep");
const { parseAnswer } = require("../services/careerPrep/practice");
const { buildStudySet, parseStudyRequest } = require("../services/careerPrep/study");
const { askProfessor, parseAskRequest } = require("../services/careerPrep/tutor");
const { buildSkillPlan, parsePlanRequest, gapsFromCheck, gapsFromJob, setStepDone } = require("../services/careerPrep/gapPlan");
const { prepSummary, prepView, planSummary, planView, checkChoices, answerQuestion } = require("../services/careerPrep/careerPrep");
const { planOf } = require("../services/billing/accountPlan");
const { expiryFor, liveFilter } = require("../services/billing/retention");

// New sets and plans last the plan's retention time unless saved for review
const expiresFor = async (req) => expiryFor((await planOf(req)).limits);

// Career Prep (dashboard/career-prep): Interview Prep and the Skill Gap Plan

// One build at a time per user: each makes many web requests and model calls
const running = new Set();
// And one question to the professor at a time
const asking = new Set();

// Interview sets and study sets share the model; each has its own limit
const modeOf = (value) => (value === "study" ? "study" : "interview");

function failed(res, error, what) {
  if (error.name === "ValidationError") return res.status(400).json({ success: false, message: error.message });
  console.error(`Career Prep ${what} error:`, error);
  return res.status(500).json({ success: false, message: `Unable to ${what}` });
}

// Stops the work when the browser goes away
function abortOnClose(res) {
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  return controller;
}

async function aiFor(useAi) {
  if (!useAi) return { available: false, model: "", message: "Udovra's writing is off for this." };
  return ollamaStatus();
}

async function portfolioOf(userId) {
  const user = await User.findById(userId).select("username email").lean();
  return gatherResumeData(userId, user, { audience: "resume" });
}

async function owned(Model, req, res, param, label) {
  if (!mongoose.isValidObjectId(req.params[param])) {
    res.status(400).json({ success: false, message: `Invalid ${label} ID` });
    return null;
  }
  const doc = await Model.findOne({ _id: req.params[param], userId: req.session.userId, ...liveFilter() });
  if (!doc) res.status(404).json({ success: false, message: `${label[0].toUpperCase()}${label.slice(1)} not found` });
  return doc;
}

// A Job Tracker card of this user's: { role, company, jobDescription } or null
async function applicationOf(userId, applicationId) {
  if (!applicationId || !mongoose.isValidObjectId(applicationId)) return null;
  return JobApplication.findOne({ _id: applicationId, userId }).select("role company jobDescription").lean();
}

// GET /api/career-prep/status
exports.status = async (req, res) => {
  const ai = await ollamaStatus();
  return res.json({ success: true, ai, sources: sourceStatus(), max: { preps: InterviewPrep.MAX_PREPS, plans: SkillPlan.MAX_PLANS } });
};

// ---- Interview Prep ----

// GET /api/career-prep/interview
exports.listPreps = async (req, res) => {
  try {
    const mode = modeOf(req.query.mode);
    const preps = await InterviewPrep.find({ userId: req.session.userId, ...liveFilter(), ...(mode === "study" ? { mode } : { mode: { $ne: "study" } }) }).sort({ createdAt: -1 }).lean();
    return res.json({ success: true, max: InterviewPrep.MAX_PREPS, preps: preps.map(prepSummary) });
  } catch (error) {
    return failed(res, error, "load your interview sets");
  }
};

// POST /api/career-prep/interview
// { input, role?, jobDescription?, applicationId?, useAi? } -> { prep, ai }
exports.createPrep = async (req, res) => {
  const userId = String(req.session.userId);
  const application = await applicationOf(userId, req.body?.applicationId).catch(() => null);
  const request = parsePrepRequest({
    ...req.body,
    role: req.body?.role || (application ? [application.role, application.company && `at ${application.company}`].filter(Boolean).join(" ") : ""),
    jobDescription: req.body?.jobDescription || application?.jobDescription || ""
  });
  if (request.error) return res.status(400).json({ success: false, message: request.error });
  if (running.has(userId)) return res.status(409).json({ success: false, message: "Career Prep is already working on something. Wait for it to finish." });
  if ((await InterviewPrep.countDocuments({ userId, mode: { $ne: "study" }, ...liveFilter() })) >= InterviewPrep.MAX_PREPS) {
    return res.status(400).json({ success: false, message: `You can keep up to ${InterviewPrep.MAX_PREPS} interview sets. Delete one first.` });
  }

  const controller = abortOnClose(res);
  running.add(userId);
  try {
    const [source, ai] = await Promise.all([portfolioOf(userId), aiFor(request.useAi)]);
    const result = await buildInterviewPrep({
      request,
      source,
      llm: ai.available ? createOllamaLlm() : null,
      readPage: braveOn() ? (url) => fetchPublicPage(url) : null,
      signal: controller.signal
    });
    if (result.error) return res.status(422).json({ success: false, message: result.error });
    const prep = await InterviewPrep.create({
      userId,
      title: result.title,
      role: request.role,
      input: request.input,
      applicationId: application ? String(application._id) : "",
      topics: result.topics,
      questions: result.questions,
      steps: result.steps,
      notes: result.notes,
      aiUsed: result.aiUsed,
      expiresAt: await expiresFor(req)
    });
    return res.status(201).json({ success: true, prep: prepView(prep.toObject()), ai });
  } catch (error) {
    if (controller.signal.aborted) return undefined;
    return failed(res, error, "build the interview questions");
  } finally {
    running.delete(userId);
  }
};

// POST /api/career-prep/study { subject, level?, useAi? } -> { prep, ai }
exports.createStudy = async (req, res) => {
  const userId = String(req.session.userId);
  const request = parseStudyRequest(req.body);
  if (request.error) return res.status(400).json({ success: false, message: request.error });
  if (running.has(userId)) return res.status(409).json({ success: false, message: "Career Prep is already working on something. Wait for it to finish." });
  if ((await InterviewPrep.countDocuments({ userId, mode: "study", ...liveFilter() })) >= InterviewPrep.MAX_PREPS) {
    return res.status(400).json({ success: false, message: `You can keep up to ${InterviewPrep.MAX_PREPS} study sets. Delete one first.` });
  }
  const controller = abortOnClose(res);
  running.add(userId);
  try {
    const ai = await aiFor(request.useAi);
    const result = await buildStudySet({
      request,
      llm: ai.available ? createOllamaLlm() : null,
      readPage: braveOn() ? (url) => fetchPublicPage(url) : null,
      signal: controller.signal
    });
    if (!result.questions.length) return res.status(422).json({ success: false, message: `Nothing was found to study for "${request.subject}". Try another name for it.` });
    const prep = await InterviewPrep.create({
      userId,
      mode: "study",
      title: result.title,
      input: request.subject,
      topics: result.topics,
      questions: result.questions,
      steps: result.steps,
      notes: result.notes,
      aiUsed: result.aiUsed,
      expiresAt: await expiresFor(req)
    });
    return res.status(201).json({ success: true, prep: prepView(prep.toObject()), ai });
  } catch (error) {
    if (controller.signal.aborted) return undefined;
    return failed(res, error, "build the study questions");
  } finally {
    running.delete(userId);
  }
};

// POST /api/career-prep/ask { question, subject?, earlier?, useAi? } -> { reply, ai }
// Not stored: the page keeps the conversation
exports.ask = async (req, res) => {
  const userId = String(req.session.userId);
  const request = parseAskRequest(req.body);
  if (request.error) return res.status(400).json({ success: false, message: request.error });
  if (asking.has(userId)) return res.status(409).json({ success: false, message: "The professor is still answering your last question." });
  const controller = abortOnClose(res);
  asking.add(userId);
  try {
    const ai = await aiFor(request.useAi);
    const reply = await askProfessor({ request, llm: ai.available ? createOllamaLlm() : null, signal: controller.signal });
    return res.json({ success: true, reply, ai });
  } catch (error) {
    if (controller.signal.aborted) return undefined;
    return failed(res, error, "answer the question");
  } finally {
    asking.delete(userId);
  }
};

// GET /api/career-prep/interview/:prepId
exports.getPrep = async (req, res) => {
  try {
    const prep = await owned(InterviewPrep, req, res, "prepId", "interview set");
    return prep ? res.json({ success: true, prep: prepView(prep.toObject()) }) : undefined;
  } catch (error) {
    return failed(res, error, "load the interview set");
  }
};

// POST /api/career-prep/interview/:prepId/answer
// { questionId, answer, useAi? } -> { question, feedback, progress, followUp }
// Pro (adaptiveInterview): the feedback has a breakdown, and a follow-up
// question is added after the one answered
exports.answer = async (req, res) => {
  const parsed = parseAnswer(req.body);
  if (parsed.error) return res.status(400).json({ success: false, message: parsed.error });
  const controller = abortOnClose(res);
  try {
    const prep = await owned(InterviewPrep, req, res, "prepId", "interview set");
    if (!prep) return undefined;
    const ai = await aiFor(req.body?.useAi !== false);
    const adaptive = (await planOf(req)).entitlements.adaptiveInterview === true;
    const result = await answerQuestion(prep.questions, String(req.body?.questionId || ""), parsed.answer, ai.available ? createOllamaLlm() : null, controller.signal, { adaptive });
    if (result.error) return res.status(result.status).json({ success: false, message: result.error });
    prep.questions = result.questions;
    prep.markModified("questions");
    await prep.save();
    return res.json({ success: true, question: result.question, feedback: result.feedback, followUp: result.followUp, progress: prepSummary(prep.toObject()).progress, adaptive, ai });
  } catch (error) {
    if (controller.signal.aborted) return undefined;
    return failed(res, error, "check the answer");
  }
};

// DELETE /api/career-prep/interview/:prepId
exports.deletePrep = async (req, res) => {
  try {
    const prep = await owned(InterviewPrep, req, res, "prepId", "interview set");
    if (!prep) return undefined;
    await prep.deleteOne();
    return res.json({ success: true });
  } catch (error) {
    return failed(res, error, "delete the interview set");
  }
};

// ---- Skill Gap Plan ----

// GET /api/career-prep/gaps: what a plan can start from
// -> { checks: [{ id, jobTitle, company, createdAt, skills }], applications: [{ _id, company, role, hasDescription }] }
exports.gapSources = async (req, res) => {
  try {
    const [logs, applications] = await Promise.all([
      ResumeMatchLog.find({ userId: req.session.userId, ...liveFilter() }).select("jobTitle company createdAt result confirmations").sort({ createdAt: -1 }).limit(20).lean(),
      JobApplication.find({ userId: req.session.userId }).select("company role jobDescription status").lean()
    ]);
    return res.json({
      success: true,
      checks: checkChoices(logs).filter((item) => item.skills.length),
      applications: applications.map((item) => ({ _id: String(item._id), company: item.company, role: item.role, status: item.status, hasDescription: (item.jobDescription || "").length >= 50 }))
    });
  } catch (error) {
    return failed(res, error, "load your Resume Checks");
  }
};

// GET /api/career-prep/plans
exports.listPlans = async (req, res) => {
  try {
    const plans = await SkillPlan.find({ userId: req.session.userId, ...liveFilter() }).sort({ createdAt: -1 }).lean();
    return res.json({ success: true, max: SkillPlan.MAX_PLANS, plans: plans.map(planSummary) });
  } catch (error) {
    return failed(res, error, "load your skill plans");
  }
};

// POST /api/career-prep/plans
// { from: "check", logId } | { from: "job", jobDescription | applicationId } | { from: "skills", skills },
// plus { target?, hoursPerWeek, useAi? } -> { plan, ai }
exports.createPlan = async (req, res) => {
  const userId = String(req.session.userId);
  const application = await applicationOf(userId, req.body?.applicationId).catch(() => null);
  const request = parsePlanRequest({
    ...req.body,
    jobDescription: req.body?.jobDescription || application?.jobDescription || "",
    target: req.body?.target || (application ? [application.role, application.company && `at ${application.company}`].filter(Boolean).join(" ") : "")
  });
  if (request.error) return res.status(400).json({ success: false, message: request.error });
  if (running.has(userId)) return res.status(409).json({ success: false, message: "Career Prep is already working on something. Wait for it to finish." });
  if ((await SkillPlan.countDocuments({ userId, ...liveFilter() })) >= SkillPlan.MAX_PLANS) {
    return res.status(400).json({ success: false, message: `You can keep up to ${SkillPlan.MAX_PLANS} skill plans. Delete one first.` });
  }

  const controller = abortOnClose(res);
  running.add(userId);
  try {
    const [source, ai] = await Promise.all([portfolioOf(userId), aiFor(request.useAi)]);
    const llm = ai.available ? createOllamaLlm() : null;
    let gaps = request.skills || [];
    if (request.from === "check") {
      if (!mongoose.isValidObjectId(request.logId)) return res.status(400).json({ success: false, message: "That Resume Check isn't in your Log Book" });
      const log = await ResumeMatchLog.findOne({ _id: request.logId, userId, ...liveFilter() }).select("jobTitle company result confirmations").lean();
      if (!log) return res.status(404).json({ success: false, message: "That Resume Check isn't in your Log Book any more. Unsaved entries expire; save the ones you want to keep." });
      gaps = gapsFromCheck(log.result, log.confirmations);
      request.target ||= [log.jobTitle, log.company && `at ${log.company}`].filter(Boolean).join(" ");
    } else if (request.from === "job") {
      gaps = await gapsFromJob(source, request.jobDescription, { llm, signal: controller.signal });
    }
    const result = await buildSkillPlan({ request, source, gaps, llm, signal: controller.signal });
    if (result.error) return res.status(422).json({ success: false, message: result.error });
    const plan = await SkillPlan.create({
      userId,
      title: result.title,
      target: result.target,
      from: request.from,
      applicationId: application ? String(application._id) : "",
      hoursPerWeek: result.hoursPerWeek,
      weeks: result.weeks,
      hoursRequired: result.hoursRequired,
      skills: result.skills,
      steps: result.steps,
      notes: result.notes,
      aiUsed: result.aiUsed,
      expiresAt: await expiresFor(req)
    });
    return res.status(201).json({ success: true, plan: planView(plan.toObject()), ai });
  } catch (error) {
    if (controller.signal.aborted) return undefined;
    return failed(res, error, "make the skill plan");
  } finally {
    running.delete(userId);
  }
};

// GET /api/career-prep/plans/:planId
exports.getPlan = async (req, res) => {
  try {
    const plan = await owned(SkillPlan, req, res, "planId", "skill plan");
    return plan ? res.json({ success: true, plan: planView(plan.toObject()) }) : undefined;
  } catch (error) {
    return failed(res, error, "load the skill plan");
  }
};

// PATCH /api/career-prep/plans/:planId/steps/:stepId { done } -> { plan }
exports.updateStep = async (req, res) => {
  if (typeof req.body?.done !== "boolean") return res.status(400).json({ success: false, message: "Send done: true or false" });
  try {
    const plan = await owned(SkillPlan, req, res, "planId", "skill plan");
    if (!plan) return undefined;
    const result = setStepDone(plan.skills, String(req.params.stepId), req.body.done);
    if (result.error) return res.status(404).json({ success: false, message: result.error });
    plan.skills = result.skills;
    plan.markModified("skills");
    await plan.save();
    return res.json({ success: true, plan: planView(plan.toObject()) });
  } catch (error) {
    return failed(res, error, "update the step");
  }
};

// DELETE /api/career-prep/plans/:planId
exports.deletePlan = async (req, res) => {
  try {
    const plan = await owned(SkillPlan, req, res, "planId", "skill plan");
    if (!plan) return undefined;
    await plan.deleteOne();
    return res.json({ success: true });
  } catch (error) {
    return failed(res, error, "delete the skill plan");
  }
};
