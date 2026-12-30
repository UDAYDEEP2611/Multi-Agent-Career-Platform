const { StateGraph, Annotation, START, END } = require("@langchain/langgraph");
const { lookUp, stackOverflowAnswers, questionsOnPage, wordsOf, braveOn, sourceStatus, clip } = require("./research");
const { asInterviewQuestion, conceptPoints, sentencesOf } = require("./interviewPrep");

// Study Questions: about 35 sample interview questions on one subject, with
// answers to study from. A pipeline of agents (LangGraph):
//   Planner     reads the subject (and the level asked for)
//   Researcher  asks the web: the most-voted Stack Overflow questions with
//               their answers, Wikipedia, dev.to, Microsoft Learn, and the
//               whole web when a Brave key is set
//   Ranker      keeps real questions on the subject that have a good answer
//   Professor   the language model, as a university professor of the
//               subject, writes questions with model answers at each level
//   Assembler   puts the set together, basics first, about 35 questions
// Without the model the set is the real questions and their answers, what
// the subject is, and study questions built by rules. Shared with the demo.

const LIMITS = { subject: 80, minSubject: 2 };
const TARGET = 35;
const LEVELS = ["basics", "intermediate", "advanced"];
// 5 per level keeps one reply within the AI proxy's 1,024 tokens
const AI_PER_LEVEL = 5;
const KIND_OF_LEVEL = { basics: "concept", intermediate: "technical", advanced: "scenario" };

const STUDY_PROMPT = [
  "You are a university professor who teaches the subject given, preparing a student for job interviews on it.",
  "Input: subject, level, avoid (questions already in the set) and notes (what the web says about the subject).",
  "- Write 5 interview questions at that level that interviewers really ask about the subject, none repeating avoid.",
  "  basics: definitions and core ideas. intermediate: how it works, trade-offs, comparisons.",
  "  advanced: design, scale, edge cases and debugging scenarios.",
  "- For each, a model answer as a professor would explain it: 3-4 sentences, accurate and specific,",
  "  with a short example where it helps. No filler. Leave out any fact you are not sure of.",
  "- And 2-3 answerPoints: the key things a strong answer must mention.",
  'Reply with JSON only: {"questions": [{"question": string, "answer": string, "answerPoints": string[]}]}'
].join("\n");

const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();

// { subject, level, useAi } or { error }
function parseStudyRequest(body = {}) {
  const subject = clean(body.subject).replace(/[?!.]+$/, "");
  if (subject.length < LIMITS.minSubject) return { error: "Type the subject you want to study, such as Kafka or SQL joins." };
  if (subject.length > LIMITS.subject) return { error: `Keep the subject to ${LIMITS.subject} characters.` };
  const level = LEVELS.includes(body.level) ? body.level : "all";
  return { subject, level, useAi: body.useAi !== false };
}

// Study questions any subject has, for when the web and the model have few
const RULE_QUESTIONS = [
  ["basics", "Define {s}. What problem does it solve?", ["Define it in one sentence", "The problem it solves and for whom", "Where it's used in practice"]],
  ["basics", "What are the core concepts or building blocks of {s}?", ["Name the main parts", "What each one does", "How they fit together"]],
  ["basics", "What are the main advantages and disadvantages of {s}?", ["Two or three real strengths", "Two or three limits", "When the limits matter"]],
  ["intermediate", "Walk through how {s} works under the hood.", ["The main steps from input to result", "Where state or data is kept", "What makes it fast or reliable"]],
  ["intermediate", "What are the alternatives to {s}, and when would you choose it over them?", ["Two alternatives by name", "What each is better at", "The deciding factor"]],
  ["intermediate", "What are the best practices when working with {s}?", ["Three practices", "Why each matters", "A mistake each one avoids"]],
  ["intermediate", "What are common mistakes people make with {s}?", ["Two or three mistakes", "What goes wrong", "How to avoid each"]],
  ["advanced", "How do you test and debug problems with {s}?", ["How you reproduce the problem", "The tools or logs you use", "How you confirm the fix"]],
  ["advanced", "How does {s} behave at scale, and how do you make it perform well?", ["Where it slows down", "How you measure it", "Two ways to improve it"]],
  ["advanced", "How would you explain {s} to a non-technical stakeholder?", ["A plain-language analogy", "The value to the business", "One risk to be aware of"]],
  ["advanced", "Describe a design you would build with {s}, and the trade-offs you would make.", ["The design in a few parts", "Why it fits the problem", "What you trade away"]]
];

const State = Annotation.Root({
  request: Annotation(),
  found: Annotation(),
  real: Annotation(),
  concept: Annotation(),
  aiQuestions: Annotation(),
  questions: Annotation(),
  aiUsed: Annotation({ reducer: (a, b) => a || b, default: () => false }),
  notes: Annotation({ reducer: (all, added) => all.concat(added), default: () => [] }),
  steps: Annotation({ reducer: (all, added) => all.concat(added), default: () => [] })
});

const sourceRef = (item) => ({ title: item.title, url: item.url, source: item.source });
const levelsOf = (request) => (request.level === "all" ? LEVELS : [request.level]);

function plan({ request }) {
  return { steps: [{ agent: "Planner", did: `Subject: ${request.subject}${request.level === "all" ? ", every level" : `, ${request.level} level`}`, ms: 0 }] };
}

async function research({ request }, config) {
  const { signal, readPage } = config.configurable;
  const started = Date.now();
  const { subject } = request;
  const calls = [
    lookUp("stackoverflow", subject, { signal, size: 60 }),
    lookUp("stackoverflow", subject, { signal, query: subject, size: 40 }),
    lookUp("wikipedia", subject, { signal }),
    lookUp("devto", subject, { signal }),
    lookUp("mslearn", subject, { signal })
  ];
  if (braveOn()) calls.push(lookUp("brave", subject, { signal, query: `${subject} interview questions and answers` }));
  const answers = await Promise.all(calls);
  const items = answers.flatMap((answer) => answer.items);

  let pageQuestions = [];
  if (readPage) {
    const pages = items.filter((item) => item.source === "brave").slice(0, 3);
    const read = await Promise.all(pages.map(async (item) => {
      try {
        return questionsOnPage(await readPage(item.url, signal), subject, 8).map((question) => ({ ...item, question }));
      } catch {
        return [];
      }
    }));
    pageQuestions = read.flat();
  }

  const labels = Object.fromEntries(sourceStatus().map((item) => [item.id, item.label]));
  const counts = answers.reduce((all, answer) => ({ ...all, [answer.sourceId]: (all[answer.sourceId] || 0) + answer.items.length }), {});
  const failed = [...new Set(answers.map((answer) => answer.failed).filter(Boolean))];
  return {
    found: { items, pageQuestions },
    notes: failed.map((text) => `${text}, so its results are missing.`),
    steps: [{
      agent: "Researcher",
      did: `Searched ${calls.length} times: ${Object.entries(counts).map(([id, count]) => `${labels[id]} ${count}`).join(", ")}${pageQuestions.length ? `; ${pageQuestions.length} questions read from web pages` : ""}`,
      ms: Date.now() - started
    }]
  };
}

// Real questions on the subject, most-voted first, that have a good answer
async function rank({ request, found }, config) {
  const { signal } = config.configurable;
  const started = Date.now();
  const words = wordsOf(request.subject);
  const onSubject = (item) => wordsOf(item.title).some((word) => words.includes(word)) || (item.tags || []).some((tag) => words.some((word) => tag.includes(word)));
  const seen = new Set();
  const candidates = found.items
    .filter((item) => item.kind === "question" && onSubject(item))
    .sort((a, b) => b.score - a.score)
    .filter((item) => (seen.has(item.url) ? false : seen.add(item.url)))
    .map((item) => ({ ...item, asked: asInterviewQuestion(item.title) || (/\?$/.test(item.title) ? item.title : null) }))
    .filter((item) => item.asked)
    .slice(0, 40);
  const answers = await stackOverflowAnswers(candidates, { signal, long: true });
  const real = candidates.filter((item) => answers[item.url]).map((item) => ({ ...item, topAnswer: answers[item.url] }));
  const concept = found.items.find((item) => item.kind === "concept") || null;
  return {
    real,
    concept,
    steps: [{ agent: "Ranker", did: `Kept ${real.length} real questions with top-voted answers${concept ? `, and what ${request.subject} is (${concept.title})` : ""}`, ms: Date.now() - started }]
  };
}

const QUESTION_WORDS = (text) => new Set(wordsOf(text));
function similar(a, b) {
  const x = QUESTION_WORDS(a);
  const y = QUESTION_WORDS(b);
  if (!x.size || !y.size) return clean(a).toLowerCase() === clean(b).toLowerCase();
  const shared = [...x].filter((word) => y.has(word)).length;
  return shared / new Set([...x, ...y]).size >= 0.6;
}

// The model's questions, checked: real text, on the subject, no repeats
function checkedStudyQuestions(reply, request, avoid) {
  const words = wordsOf(request.subject);
  const list = Array.isArray(reply?.questions) ? reply.questions : [];
  const kept = [];
  for (const item of list) {
    const question = clean(item?.question);
    const answer = clean(item?.answer);
    if (question.length < 15 || question.length > 300 || answer.length < 60) continue;
    if (!/\?$/.test(question) && !/^(describe|explain|walk|design|compare|tell|give|list|name)\b/i.test(question)) continue;
    // About the subject: names it, or its answer does
    if (words.length && !wordsOf(`${question} ${answer}`).some((word) => words.includes(word))) continue;
    if ([...avoid, ...kept.map((entry) => entry.question)].some((other) => similar(other, question))) continue;
    const points = (Array.isArray(item.answerPoints) ? item.answerPoints : []).map(clean).filter((point) => point.length > 3 && point.length < 240).slice(0, 4);
    kept.push({ question, answer: clip(answer, 1600), answerPoints: points.length ? points : sentencesOf(answer, 3) });
  }
  return kept.slice(0, AI_PER_LEVEL);
}

async function professor({ request, real, concept }, config) {
  const { llm, signal } = config.configurable;
  const started = Date.now();
  if (!llm) return { aiQuestions: {}, steps: [{ agent: "Professor", did: "Udovra's writing is off: the set is built from the web and rules", ms: 0 }] };
  const notes = [
    concept && `What it is: ${concept.snippet}`,
    ...real.slice(0, 8).map((item) => `Asked on Stack Overflow: ${item.asked}`)
  ].filter(Boolean);
  const avoid = real.slice(0, 20).map((item) => item.asked);
  const aiQuestions = {};
  const failed = [];
  // One call per level; the levels don't depend on each other
  await Promise.all(levelsOf(request).map(async (level) => {
    try {
      const reply = await llm.invokeJson(STUDY_PROMPT, { subject: request.subject, level, avoid, notes }, signal);
      aiQuestions[level] = checkedStudyQuestions(reply, request, avoid);
    } catch (error) {
      if (signal?.aborted) throw error;
      failed.push(level);
    }
  }));
  const count = Object.values(aiQuestions).reduce((sum, list) => sum + list.length, 0);
  return {
    aiQuestions,
    aiUsed: count > 0,
    notes: failed.length ? [`Udovra didn't answer for the ${failed.join(" and ")} questions, so rules filled in.`] : [],
    steps: [{ agent: "Professor", did: `Wrote ${count} questions with model answers`, ms: Date.now() - started }]
  };
}

function assemble({ request, real: realFound, concept, aiQuestions = {}, found }) {
  let real = realFound;
  const started = Date.now();
  const { subject } = request;
  const wanted = levelsOf(request);
  const target = request.level === "all" ? TARGET : 15;
  const out = [];
  const taken = () => out.map((item) => item.question);
  const add = (item) => {
    if (out.length >= target || taken().some((other) => similar(other, item.question))) return;
    out.push(item);
  };
  const conceptAnswer = concept ? conceptPoints(concept.snippet) : [];

  // How to run one command or find one setting: looked up, not studied
  const LOOKUP = /\b(command|in (linux|windows|mac ?os|ubuntu)|find (the|out)|version|list (all|the)|purge|view|print|install|path|folder|directory|port|script)\b/i;
  real = real.filter((item) => !LOOKUP.test(item.asked));
  if (wanted.includes("basics") && concept) {
    add({ level: "basics", kind: "concept", question: `What is ${subject}?`, answer: concept.snippet, answerPoints: conceptAnswer, sources: [sourceRef(concept)] });
  }
  for (const level of wanted) {
    for (const item of aiQuestions[level] || []) add({ level, kind: KIND_OF_LEVEL[level], ...item, sources: concept ? [sourceRef(concept)] : [], ai: true });
  }
  // Real questions, with the top-voted answer, until the set is full but
  // leaving room for a few study questions
  const roomForRules = Math.min(6, RULE_QUESTIONS.filter(([level]) => wanted.includes(level)).length);
  for (const item of real) {
    if (out.length >= target - roomForRules) break;
    add({
      level: "real",
      kind: "technical",
      question: item.asked,
      answer: item.topAnswer,
      answerPoints: sentencesOf(item.topAnswer, 3),
      sources: [sourceRef(item)],
      real: true,
      votes: item.score
    });
  }
  for (const item of found.pageQuestions || []) add({ level: "real", kind: "technical", question: item.question, answer: "", answerPoints: [], sources: [sourceRef(item)], real: true });
  for (const [level, text, points] of RULE_QUESTIONS) {
    // "What is X?" is already there from the encyclopedia
    if (concept && /^Define \{s\}\./.test(text)) continue;
    if (wanted.includes(level)) add({ level, kind: KIND_OF_LEVEL[level], question: text.replace("{s}", subject), answer: "", answerPoints: points, sources: concept ? [sourceRef(concept)] : [] });
  }
  // Any room left: more real questions
  for (const item of real) {
    add({ level: "real", kind: "technical", question: item.asked, answer: item.topAnswer, answerPoints: sentencesOf(item.topAnswer, 3), sources: [sourceRef(item)], real: true, votes: item.score });
  }

  const order = ["basics", "intermediate", "advanced", "real"];
  const questions = out
    .map((item, index) => ({ item, index }))
    .sort((a, b) => order.indexOf(a.item.level) - order.indexOf(b.item.level) || a.index - b.index)
    .map(({ item }, index) => ({ id: `q${index + 1}`, topic: subject, ...item, attempts: [] }));
  const counts = order.map((level) => [level, questions.filter((item) => item.level === level).length]).filter(([, count]) => count);
  return {
    questions,
    steps: [{ agent: "Assembler", did: `Put together ${questions.length} questions: ${counts.map(([level, count]) => `${count} ${level === "real" ? "real-world" : level}`).join(", ")}`, ms: Date.now() - started }]
  };
}

const studyGraph = new StateGraph(State)
  .addNode("planner", plan)
  .addNode("researcher", research)
  .addNode("ranker", rank)
  .addNode("professor", professor)
  .addNode("assembler", assemble)
  .addEdge(START, "planner")
  .addEdge("planner", "researcher")
  .addEdge("researcher", "ranker")
  .addEdge("ranker", "professor")
  .addEdge("professor", "assembler")
  .addEdge("assembler", END)
  .compile();

// -> { title, topics, questions, steps, notes, aiUsed }
async function buildStudySet({ request, llm = null, readPage = null, signal }) {
  const state = await studyGraph.invoke({ request }, { configurable: { llm, readPage, signal }, signal });
  const levelText = request.level === "all" ? "" : ` (${request.level})`;
  return {
    title: `${request.subject} study questions${levelText}`,
    topics: [request.subject],
    questions: state.questions,
    steps: state.steps,
    notes: state.notes,
    aiUsed: state.aiUsed
  };
}

module.exports = { buildStudySet, parseStudyRequest, checkedStudyQuestions, studyGraph, TARGET, LEVELS, prompts: { STUDY_PROMPT } };
