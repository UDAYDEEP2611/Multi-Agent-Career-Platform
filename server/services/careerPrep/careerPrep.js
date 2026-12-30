const { practiceProgress, reviewAnswer, withAttempt } = require("./practice");
const { planProgress, gapsFromCheck } = require("./gapPlan");

// What the Career Prep API sends back, the same from the server
// (controllers/careerPrepController.js) and the demo
// (client/src/demo/agents/careerPrepReplies.js).

const idOf = (doc) => String(doc._id || doc.id);
const when = (value) => (value ? new Date(value).toISOString() : null);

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
  createdAt: when(doc.createdAt)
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
  createdAt: when(doc.createdAt)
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
// { questions, question, feedback } or { error, status }
async function answerQuestion(questions, questionId, answer, llm, signal) {
  const question = (questions || []).find((item) => item.id === questionId);
  if (!question) return { error: "That question isn't in this set.", status: 404 };
  const feedback = await reviewAnswer({ question, answer, llm, signal });
  const updated = withAttempt(question, answer, feedback);
  return { questions: questions.map((item) => (item.id === questionId ? updated : item)), question: updated, feedback };
}

module.exports = { prepSummary, prepView, planSummary, planView, checkChoices, answerQuestion };
