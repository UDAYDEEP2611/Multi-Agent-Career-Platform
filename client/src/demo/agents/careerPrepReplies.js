import { sourceStatus } from "../../../../server/services/careerPrep/research";
import { buildInterviewPrep, parsePrepRequest } from "../../../../server/services/careerPrep/interviewPrep";
import { parseAnswer } from "../../../../server/services/careerPrep/practice";
import { buildStudySet, parseStudyRequest } from "../../../../server/services/careerPrep/study";
import { askProfessor, parseAskRequest } from "../../../../server/services/careerPrep/tutor";
import { buildSkillPlan, gapsFromCheck, gapsFromJob, parsePlanRequest, setStepDone } from "../../../../server/services/careerPrep/gapPlan";
import { answerQuestion, checkChoices, planSummary, planView, prepSummary, prepView } from "../../../../server/services/careerPrep/careerPrep";
import { gather, newId } from "../demoStore";
import { entitled, expiryFor, sweep } from "../demoKeeping";
import { openAccount } from "./current";
import { createOllamaLlm, ollamaStatus } from "./shims/ollama";
import { refreshRelay } from "./shims/researchRelay";

// Career Prep in the demo: the server's own pipelines
// (server/services/careerPrep/) on the demo person's data. The browser asks
// the same public sources the server does (Stack Overflow, Wikipedia,
// dev.to, GitHub: they allow it); Microsoft Learn and whole-web search go
// through the AI proxy (shims/researchRelay.js). The AI is the AI proxy
// when it's there. Sets and plans are kept in this browser, encrypted like the
// rest of the demo's data.

const MAX_PREPS = 20;
const MAX_PLANS = 10;
const ok = (body, status = 200) => ({ status, body: { success: true, ...body } });
const fail = (status, message) => ({ status, body: { success: false, message } });
const ID = /^[a-f0-9]{24}$/i;

const prepsOf = (store) => {
  store["/api/career-prep/interview"] ||= { preps: [] };
  return store["/api/career-prep/interview"].preps;
};
const plansOf = (store) => {
  store["/api/career-prep/plans"] ||= { plans: [] };
  return store["/api/career-prep/plans"].plans;
};
const applicationsOf = (store) => store["/api/applications"]?.applications || [];
const newestFirst = (a, b) => new Date(b.createdAt) - new Date(a.createdAt);

async function aiFor(useAi) {
  if (!useAi) return { available: false, model: "", message: "The AI is off for this." };
  const status = await ollamaStatus();
  return status.available ? status : { available: false, model: "", message: "The AI isn't available right now" };
}

const cardOf = (store, applicationId) => (applicationId && ID.test(applicationId) ? applicationsOf(store).find((item) => item._id === applicationId) || null : null);
const roleOf = (card) => (card ? [card.role, card.company && `at ${card.company}`].filter(Boolean).join(" ") : "");

// /api/career-prep/...: { status, body } or null
export async function careerPrepReply(store, account, method, path, body = {}, query = {}) {
  openAccount(account, store);
  // Whole-web search is on when the AI proxy has a Brave key
  await refreshRelay();
  const parts = path.split("/").slice(3);
  const [area, id, more, stepId] = parts;
  const now = () => new Date().toISOString();
  // Expired sets and plans go first, as the server's TTL index removes them;
  // new ones are kept for the plan's retention unless saved for review
  sweep(store);
  const kept = () => ({ expiresAt: expiryFor(store), savedAt: null });

  if (method === "get" && area === "status") {
    return ok({ ai: await ollamaStatus(), sources: sourceStatus(), max: { preps: MAX_PREPS, plans: MAX_PLANS } });
  }

  if (area === "interview") {
    const preps = prepsOf(store);
    if (method === "get" && !id) {
      const study = query.mode === "study";
      return ok({ max: MAX_PREPS, preps: preps.filter((item) => (item.mode === "study") === study).sort(newestFirst).map(prepSummary) });
    }
    if (method === "post" && !id) {
      const card = cardOf(store, body.applicationId);
      const request = parsePrepRequest({ ...body, role: body.role || roleOf(card), jobDescription: body.jobDescription || card?.jobDescription || "" });
      if (request.error) return fail(400, request.error);
      if (preps.filter((item) => item.mode !== "study").length >= MAX_PREPS) return fail(400, `You can keep up to ${MAX_PREPS} interview sets. Delete one first.`);
      const ai = await aiFor(request.useAi);
      const result = await buildInterviewPrep({ request, source: gather(store, "resume"), llm: ai.available ? createOllamaLlm() : null });
      if (result.error) return fail(422, result.error);
      const prep = { _id: newId(), title: result.title, role: request.role, input: request.input, applicationId: card?._id || "", topics: result.topics, questions: result.questions, steps: result.steps, notes: result.notes, aiUsed: result.aiUsed, createdAt: now(), updatedAt: now(), ...kept() };
      preps.push(prep);
      return ok({ prep: prepView(prep), ai }, 201);
    }
    if (!ID.test(id || "")) return fail(400, "Invalid interview set ID");
    const prep = preps.find((item) => item._id === id);
    if (!prep) return fail(404, "Interview set not found");
    if (method === "get" && !more) return ok({ prep: prepView(prep) });
    if (method === "delete" && !more) {
      preps.splice(preps.indexOf(prep), 1);
      return ok({});
    }
    if (method === "post" && more === "answer") {
      const parsed = parseAnswer(body);
      if (parsed.error) return fail(400, parsed.error);
      const ai = await aiFor(body.useAi !== false);
      // Pro: a breakdown of the answer, and a follow-up on what it missed
      const adaptive = entitled(store, "adaptiveInterview");
      const result = await answerQuestion(prep.questions, String(body.questionId || ""), parsed.answer, ai.available ? createOllamaLlm() : null, undefined, { adaptive });
      if (result.error) return fail(result.status, result.error);
      prep.questions = result.questions;
      prep.updatedAt = now();
      return ok({ question: result.question, feedback: result.feedback, followUp: result.followUp, progress: prepSummary(prep).progress, adaptive, ai });
    }
    return null;
  }

  if (method === "post" && area === "study" && !id) {
    const preps = prepsOf(store);
    const request = parseStudyRequest(body);
    if (request.error) return fail(400, request.error);
    if (preps.filter((item) => item.mode === "study").length >= MAX_PREPS) return fail(400, `You can keep up to ${MAX_PREPS} study sets. Delete one first.`);
    const ai = await aiFor(request.useAi);
    const result = await buildStudySet({ request, llm: ai.available ? createOllamaLlm() : null });
    if (!result.questions.length) return fail(422, `Nothing was found to study for "${request.subject}". Try another name for it.`);
    const prep = { _id: newId(), mode: "study", title: result.title, role: "", input: request.subject, applicationId: "", topics: result.topics, questions: result.questions, steps: result.steps, notes: result.notes, aiUsed: result.aiUsed, createdAt: now(), updatedAt: now(), ...kept() };
    preps.push(prep);
    return ok({ prep: prepView(prep), ai }, 201);
  }

  // Not kept: the page keeps the conversation
  if (method === "post" && area === "ask" && !id) {
    const request = parseAskRequest(body);
    if (request.error) return fail(400, request.error);
    const ai = await aiFor(request.useAi);
    return ok({ reply: await askProfessor({ request, llm: ai.available ? createOllamaLlm() : null }), ai });
  }

  if (method === "get" && area === "gaps") {
    const logs = (store.jobLogs || []).filter((log) => log.result?.match);
    return ok({
      checks: checkChoices([...logs].sort(newestFirst).slice(0, 20)).filter((item) => item.skills.length),
      applications: applicationsOf(store).map((item) => ({ _id: item._id, company: item.company, role: item.role, status: item.status, hasDescription: (item.jobDescription || "").length >= 50 }))
    });
  }

  if (area === "plans") {
    const plans = plansOf(store);
    if (method === "get" && !id) return ok({ max: MAX_PLANS, plans: [...plans].sort(newestFirst).map(planSummary) });
    if (method === "post" && !id) {
      const card = cardOf(store, body.applicationId);
      const request = parsePlanRequest({ ...body, jobDescription: body.jobDescription || card?.jobDescription || "", target: body.target || roleOf(card) });
      if (request.error) return fail(400, request.error);
      if (plans.length >= MAX_PLANS) return fail(400, `You can keep up to ${MAX_PLANS} skill plans. Delete one first.`);
      const ai = await aiFor(request.useAi);
      const llm = ai.available ? createOllamaLlm() : null;
      const source = gather(store, "resume");
      let gaps = request.skills || [];
      if (request.from === "check") {
        const log = (store.jobLogs || []).find((entry) => entry.id === request.logId);
        if (!log) return fail(404, "That Resume Check isn't in your Log Book any more (unsaved entries are kept 24 hours on Free and 72 on Pro)");
        gaps = gapsFromCheck(log.result, log.confirmations);
        request.target ||= [log.jobTitle, log.company && `at ${log.company}`].filter(Boolean).join(" ");
      } else if (request.from === "job") {
        gaps = await gapsFromJob(source, request.jobDescription, { llm });
      }
      const result = await buildSkillPlan({ request, source, gaps, llm });
      if (result.error) return fail(422, result.error);
      const plan = { _id: newId(), title: result.title, target: result.target, from: request.from, applicationId: card?._id || "", hoursPerWeek: result.hoursPerWeek, weeks: result.weeks, hoursRequired: result.hoursRequired, skills: result.skills, steps: result.steps, notes: result.notes, aiUsed: result.aiUsed, createdAt: now(), updatedAt: now(), ...kept() };
      plans.push(plan);
      return ok({ plan: planView(plan), ai }, 201);
    }
    if (!ID.test(id || "")) return fail(400, "Invalid skill plan ID");
    const plan = plans.find((item) => item._id === id);
    if (!plan) return fail(404, "Skill plan not found");
    if (method === "get" && !more) return ok({ plan: planView(plan) });
    if (method === "delete" && !more) {
      plans.splice(plans.indexOf(plan), 1);
      return ok({});
    }
    if (method === "patch" && more === "steps" && stepId) {
      if (typeof body.done !== "boolean") return fail(400, "Send done: true or false");
      const result = setStepDone(plan.skills, stepId, body.done);
      if (result.error) return fail(404, result.error);
      plan.skills = result.skills;
      plan.updatedAt = now();
      return ok({ plan: planView(plan) });
    }
  }
  return null;
}
