const { practiceProgress, reviewAnswer, withAttempt, answerBreakdown, followUpFor } = require("./practice");
const { planProgress, gapsFromCheck } = require("./gapPlan");

// What the Career Prep API sends back, the same from the server
// (controllers/careerPrepController.js) and the demo
// (client/src/demo/agents/careerPrepReplies.js).

const idOf = (doc) => String(doc._id || doc.id);
const when = (value) => (value ? new Date(value).toISOString() : null);

// How long it's kept: temporary ones have expiresAt until saved for review
// (models/plugins/retention.js); sets from before plans have neither
const keeping = (doc) => ({ expiresAt: when(doc.expiresAt), savedAt: when(doc.savedAt), saved: !doc.expiresAt });

// An interview set in the list
const prepSummary = (doc) => ({
  _id: idOf(doc),
  title: doc.title,
  mode: doc.mode || "interview",
  count: (doc.questions || []).length,
  role: doc.role || "",
  topics: doc.topics || [],
  applicationId: doc.applicationId || "",
  progress: practiceProgress(doc.questions),
  aiUsed: Boolean(doc.aiUsed),
  createdAt: when(doc.createdAt),
  ...keeping(doc)
});

// The whole interview set
const prepView = (doc) => ({
  ...prepSummary(doc),
  input: doc.input || "",
  questions: doc.questions || [],
  steps: doc.steps || [],
  notes: doc.notes || [],
  updatedAt: when(doc.updatedAt)
});

// A skill plan in the list
const planSummary = (doc) => ({
  _id: idOf(doc),
  title: doc.title,
  target: doc.target || "",
  from: doc.from,
  applicationId: doc.applicationId || "",
  skills: (doc.skills || []).map((skill) => skill.name),
  weeks: doc.weeks,
  hoursPerWeek: doc.hoursPerWeek,
  progress: planProgress(doc.skills),
  aiUsed: Boolean(doc.aiUsed),
  createdAt: when(doc.createdAt),
  ...keeping(doc)
});

// The whole plan
const planView = (doc) => ({
  ...planSummary(doc),
  skills: doc.skills || [],
  hoursRequired: doc.hoursRequired,
  steps: doc.steps || [],
  notes: doc.notes || [],
  updatedAt: when(doc.updatedAt)
});

// The Log Book entries a plan can start from: [{ id, jobTitle, company, createdAt, skills }]
const checkChoices = (logs) => logs
  .map((log) => ({
    id: idOf(log),
    jobTitle: log.jobTitle || log.result?.match?.header?.role || "",
    company: log.company || log.result?.match?.header?.company || "",
    createdAt: when(log.createdAt),
    skills: gapsFromCheck(log.result, log.confirmations).map((gap) => gap.name)
  }));

// Reviews an answer to one of the set's questions:
// { questions, question, feedback, followUp } or { error, status }
// adaptive (Pro): the feedback adds a breakdown, and a follow-up question
// on what the answer left out goes in right after the question
async function answerQuestion(questions, questionId, answer, llm, signal, { adaptive = false } = {}) {
  const question = (questions || []).find((item) => item.id === questionId);
  if (!question) return { error: "That question isn't in this set.", status: 404 };
  const review = await reviewAnswer({ question, answer, llm, signal });
  const feedback = adaptive ? { ...review, detail: answerBreakdown(question, answer) } : review;
  const updated = withAttempt(question, answer, feedback);
  let list = questions.map((item) => (item.id === questionId ? updated : item));
  let followUp = null;
  if (adaptive) {
    followUp = followUpFor(question, review, list);
    if (followUp) {
      const at = list.findIndex((item) => item.id === questionId);
      list = [...list.slice(0, at + 1), followUp, ...list.slice(at + 1)];
    }
  }
  return { questions: list, question: updated, feedback, followUp };
}

module.exports = { prepSummary, prepView, planSummary, planView, checkChoices, answerQuestion };
