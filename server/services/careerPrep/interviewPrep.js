const { StateGraph, Annotation, START, END } = require("@langchain/langgraph");
const { inventsNumbers } = require("../resume/atsRules");
const { dictionaryKeywords } = require("../resume/skillDictionary");
const { groupFor } = require("../resume/skillGroups");
const { lookUp, stackOverflowAnswers, questionsOnPage, wordsOf, braveOn, sourceStatus } = require("./research");
const { readPrepInput, portfolioPlaces, placesShowing } = require("./topics");

// Interview Prep: questions for the skills (or role, or job) someone names,
// researched on the web and tied to their own portfolio. A pipeline of
// agents (LangGraph):
//   Planner      reads the input: topics and the person's own questions
//   Researcher   asks every source about each topic, in parallel
//   Ranker       keeps the best: real, most-voted questions on the topic,
//                with their top answers; what it is; interview articles
//   Interviewer  writes the question set: concepts, the real questions,
//                questions about the person's own projects, scenarios
//                (the language model adds some when it's there), behavioral
//   Answerer     answers the person's own questions from the sources
// Every question keeps its sources. Without the model, everything is built
// by rules from the same research. Shared with the demo.

const LIMITS = { input: 3000, role: 120, jobDescription: 8000, minInput: 2 };
const MAX_QUESTIONS = 36;
// The model writes extra questions for this many topics (it's the slow part:
// a local model answers one call at a time)
const AI_TOPICS = 3;
const KINDS = ["concept", "technical", "scenario", "project", "behavioral", "own"];

const QUESTIONS_PROMPT = [
  "You prepare a candidate for a job interview on one topic.",
  "Input: role, topic, concept (what it is), realQuestions (already asked on Stack Overflow),",
  "and places (the candidate's own jobs and projects that use the topic, with their bullet points).",
  "- Write 3 new questions an interviewer for this role would ask about the topic, not repeating",
  '  realQuestions: at least one scenario ("How would you...", a design or debugging situation) and,',
  "  if places is not empty, one about the candidate's own work that names the place.",
  "- For each, 2-3 answerPoints: what a strong answer covers, short and specific.",
  "  For a question about the candidate's work, use only facts in that place's points.",
  '- kind is "scenario", "technical" or "project".',
  'Reply with JSON only: {"questions": [{"kind": string, "question": string, "answerPoints": string[]}]}'
].join("\n");

const ANSWER_PROMPT = [
  "You answer a candidate's own interview-prep question, using the sources given.",
  "Input: question, sources (id, title, snippet), places (the candidate's jobs and projects).",
  "- Give 3-5 answerPoints: the key things to say, short and specific. Use the sources;",
  "  if a place clearly relates, add one point on how to tie the answer to it (facts from it only).",
  "- sourceIds: the ids of the sources you used.",
  'Reply with JSON only: {"answerPoints": string[], "sourceIds": string[]}'
].join("\n");

const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();

// { input, role, jobDescription, useAi } or { error }
function parsePrepRequest(body = {}) {
  const field = (key) => String(body[key] || "").trim().slice(0, LIMITS[key]);
  const input = String(body.input || "").trim();
  if (input.length > LIMITS.input) return { error: `Type up to ${LIMITS.input.toLocaleString("en-US")} characters.` };
  const request = { input, role: clean(field("role")), jobDescription: field("jobDescription"), useAi: body.useAi !== false };
  if (input.length < LIMITS.minInput && !request.role && request.jobDescription.length < 50) {
    return { error: "Type the skills or questions you want to prepare, or a job title." };
  }
  return request;
}

// "Understanding Kafka Topics and Partitions" -> "How would you explain Kafka topics and partitions?"
function asInterviewQuestion(title) {
  const text = clean(title).replace(/[.!]+$/, "");
  if (/\?$/.test(text)) return text[0].toUpperCase() + text.slice(1);
  let match = text.match(/^(?:the\s+)?differences? between (.+)$/i);
  if (match) return `What is the difference between ${match[1]}?`;
  match = text.match(/^how to (.+)$/i);
  if (match) return `How would you ${match[1]}?`;
  match = text.match(/^(understanding|explaining|explain) (.+)$/i);
  if (match) return `How would you explain ${match[2]}?`;
  match = text.match(/^(.{2,60}?)\s+(?:vs\.?|versus)\s+(.{2,60})$/i);
  if (match) return `When would you choose ${match[1]} over ${match[2]}, and why?`;
  match = text.match(/^(when|why|what|which|should|is|are|does|do|can) (.+)$/i);
  if (match) return `${text[0].toUpperCase()}${text.slice(1)}?`;
  return null;
}

// A question's key words, without the asking: "How do I explain the CAP theorem?" -> "CAP theorem"
const ASKING = /^(how|what|why|when|where|which|who|do|does|did|i|me|my|you|your|would|should|could|can|is|are|the|a|an|to|of|in|on|for|about|explain|describe|tell|walk|through|best|way|good|answer|interview|question|questions|difference|between|vs|and|or|it|this|that|be|use|using|work|works)$/i;
function keyPhrase(question) {
  return clean(question).replace(/[?!.,:;"'()]/g, " ").split(" ").filter((word) => word && !ASKING.test(word)).slice(0, 6).join(" ");
}

// History and trivia aren't what an interviewer asks about
const TRIVIA = /\b(the name|comes from|named after|originally|was (first )?(released|developed|created|founded|designed)|is developed by|developed by|written in|licen[cs]ed?|trademark|founded|maintained by)\b/i;
const conceptPoints = (text) => sentencesOf(text, 6).filter((line, index) => index === 0 || !TRIVIA.test(line)).slice(0, 3);

// Sentences end at a stop followed by a space ("max.in.flight" stays whole)
const sentencesOf = (text, max) => (String(text || "").match(/\S.*?[.!?]+(?=\s|$)/g) || []).map(clean).filter((line) => line.length > 20).slice(0, max);

const sourceRef = (item) => ({ title: item.title, url: item.url, source: item.source });

const State = Annotation.Root({
  request: Annotation(),
  source: Annotation(),
  topics: Annotation(),
  ownQuestions: Annotation(),
  roleTopics: Annotation(),
  found: Annotation(),
  ranked: Annotation(),
  questions: Annotation(),
  aiUsed: Annotation({ reducer: (a, b) => a || b, default: () => false }),
  notes: Annotation({ reducer: (all, added) => all.concat(added), default: () => [] }),
  steps: Annotation({ reducer: (all, added) => all.concat(added), default: () => [] })
});

const timed = async (work) => {
  const started = Date.now();
  const result = await work();
  return { result, ms: Date.now() - started };
};

// Planner
function plan({ request }) {
  const { topics, ownQuestions, roleTopics } = readPrepInput(request);
  const detail = [
    topics.length ? `${topics.length} topic${topics.length === 1 ? "" : "s"}: ${topics.join(", ")}` : "",
    ownQuestions.length ? `${ownQuestions.length} question${ownQuestions.length === 1 ? "" : "s"} of yours` : ""
  ].filter(Boolean).join("; ");
  return {
    topics,
    ownQuestions,
    roleTopics,
    notes: roleTopics ? [`No skills were named, so the topics are the ones most asked about for ${request.role} roles.`] : [],
    steps: [{ agent: "Planner", did: detail || "Nothing to research", ms: 0 }]
  };
}

// Researcher: every source for every topic, all at once
async function research({ topics, ownQuestions }, config) {
  const { signal, readPage } = config.configurable;
  const started = Date.now();
  const calls = [];
  for (const topic of topics) {
    calls.push(lookUp("stackoverflow", topic, { signal }), lookUp("wikipedia", topic, { signal }), lookUp("devto", topic, { signal }));
    if (braveOn()) calls.push(lookUp("brave", topic, { signal, query: `${topic} interview questions` }));
  }
  // A question is searched by its key words ("How do I explain the CAP theorem?" -> "CAP theorem")
  ownQuestions.forEach((question, index) => {
    const phrase = keyPhrase(question);
    if (!phrase) return;
    calls.push(lookUp("stackoverflow", `own:${index}`, { signal, query: phrase }), lookUp("wikipedia", `own:${index}`, { signal, query: phrase }));
    if (braveOn()) calls.push(lookUp("brave", `own:${index}`, { signal, query: question }));
  });
  const answers = await Promise.all(calls);
  const items = answers.flatMap((answer) => answer.items);
  const failed = [...new Set(answers.map((answer) => answer.failed).filter(Boolean))];

  // Whole-web results: read the top pages for the questions written on them
  let pageQuestions = [];
  if (readPage) {
    const pages = items.filter((item) => item.source === "brave" && !item.topic.startsWith("own:"));
    const perTopic = topics.flatMap((topic) => pages.filter((item) => item.topic === topic).slice(0, 2));
    const read = await Promise.all(perTopic.map(async (item) => {
      try {
        const html = await readPage(item.url, signal);
        return questionsOnPage(html, item.topic, 4).map((question) => ({ ...item, kind: "web-question", question }));
      } catch {
        return [];
      }
    }));
    pageQuestions = read.flat();
  }

  const bySource = answers.reduce((counts, answer) => ({ ...counts, [answer.sourceId]: (counts[answer.sourceId] || 0) + answer.items.length }), {});
  const labels = Object.fromEntries(sourceStatus().map((item) => [item.id, item.label]));
  const detail = Object.entries(bySource).map(([id, count]) => `${labels[id]} ${count}`).join(", ") + (pageQuestions.length ? `; ${pageQuestions.length} questions read from web pages` : "");
  return {
    found: { items, pageQuestions },
    notes: failed.map((text) => `${text}, so its results are missing.`),
    steps: [{ agent: "Researcher", did: `Searched ${calls.length} times: ${detail || "nothing found"}`, ms: Date.now() - started }]
  };
}

// Ranker: the most relevant, most trusted results for each topic
async function rank({ topics, ownQuestions, found }, config) {
  const { signal } = config.configurable;
  const started = Date.now();
  const ranked = { topics: {}, own: {} };
  const onTopic = (item, topic) => {
    const words = wordsOf(topic);
    return wordsOf(item.title).some((word) => words.includes(word)) || (item.tags || []).some((tag) => words.some((word) => tag.includes(word)));
  };
  for (const topic of topics) {
    const of = (kind) => found.items.filter((item) => item.topic === topic && item.kind === kind);
    const questions = of("question")
      .filter((item) => onTopic(item, topic))
      .map((item) => ({ ...item, asked: asInterviewQuestion(item.title) }))
      .filter((item) => item.asked)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    ranked.topics[topic] = {
      concept: of("concept")[0] || null,
      questions,
      articles: of("article").sort((a, b) => b.score - a.score).slice(0, 2),
      web: of("web").slice(0, 3),
      pageQuestions: found.pageQuestions.filter((item) => item.topic === topic).slice(0, 3)
    };
  }
  ownQuestions.forEach((question, index) => {
    const mine = found.items.filter((item) => item.topic === `own:${index}`);
    // Stack Overflow questions that share at least half the key words
    const words = wordsOf(keyPhrase(question));
    const close = (item) => {
      const title = wordsOf(item.title);
      return words.length && words.filter((word) => title.includes(word)).length >= Math.ceil(words.length / 2);
    };
    ranked.own[index] = [
      ...mine.filter((item) => item.kind === "concept"),
      ...mine.filter((item) => item.kind === "question" && close(item)).sort((a, b) => b.score - a.score).slice(0, 3),
      ...mine.filter((item) => item.kind === "web").slice(0, 2)
    ];
  });

  // The top answer for every question kept
  const all = [...Object.values(ranked.topics).flatMap((entry) => entry.questions), ...Object.values(ranked.own).flat().filter((item) => item.kind === "question")];
  const excerpts = await stackOverflowAnswers(all, { signal });
  for (const item of all) item.topAnswer = excerpts[item.url] || "";
  const kept = all.length + Object.values(ranked.topics).reduce((sum, entry) => sum + (entry.concept ? 1 : 0) + entry.articles.length + entry.web.length + entry.pageQuestions.length, 0);
  return { ranked, steps: [{ agent: "Ranker", did: `Kept the ${kept} best results, with ${Object.keys(excerpts).length} top-voted answers`, ms: Date.now() - started }] };
}

const shortTopic = (topic) => topic.replace(/^apache /i, "");

// The questions built by rules for one topic
function ruleQuestions(topic, entry, source, places, role) {
  const questions = [];
  const sources = [entry.concept, ...entry.articles].filter(Boolean).map(sourceRef);
  questions.push({
    topic,
    kind: "concept",
    question: `What is ${shortTopic(topic)}, and when would you use it${role ? ` as a ${role}` : ""}?`,
    answerPoints: conceptPoints(entry.concept?.snippet),
    sources
  });
  for (const item of entry.questions) {
    questions.push({ topic, kind: "technical", question: item.asked, answerPoints: item.topAnswer ? [item.topAnswer] : [], sources: [sourceRef(item)], real: true, url: item.url });
  }
  for (const item of entry.pageQuestions) {
    questions.push({ topic, kind: "technical", question: item.question, answerPoints: [], sources: [sourceRef(item)], real: true });
  }

  const showing = placesShowing(source, topic, places);
  if (showing.length) {
    const place = showing[0];
    questions.push({
      topic,
      kind: "project",
      question: `Walk me through how you used ${shortTopic(topic)} ${place.kind === "job" ? `as ${place.name}` : `in your ${place.name} project`}. What would you do differently now?`,
      answerPoints: (place.hits.length ? place.hits : place.points).slice(0, 3),
      sources: [],
      place: place.name
    });
  } else {
    const group = groupFor(topic);
    const related = (source?.skills || []).map((skill) => skill.name).filter((name) => groupFor(name) === group && name.toLowerCase() !== topic.toLowerCase()).slice(0, 2);
    questions.push({
      topic,
      kind: "project",
      question: `Your experience doesn't show ${shortTopic(topic)} yet. If you're asked about it, how would you answer?`,
      answerPoints: [
        "Be honest that you haven't used it on a real project yet.",
        related.length ? `Connect it to what you have used: ${related.join(" and ")}.` : "Connect it to the closest tool you have used.",
        `Show you've started: a course or a small project with ${shortTopic(topic)} (see the Skill Gap Plan).`
      ],
      sources: [],
      gap: true
    });
  }
  return questions;
}

function behavioralQuestions(source, places) {
  const withNumbers = places.filter((place) => place.points.some((point) => /\d/.test(point)));
  const best = withNumbers[0] || places[0];
  const questions = [{
    topic: "Behavioral",
    kind: "behavioral",
    question: best ? `Tell me about the hardest problem you solved ${best.kind === "job" ? `as ${best.name}` : `on the ${best.name} project`}.` : "Tell me about the hardest technical problem you've solved.",
    answerPoints: [
      "Situation and task: the problem and why it mattered, in a sentence or two.",
      "Action: what you did yourself (say \"I\", not \"we\") and why you chose that approach.",
      ...(best ? best.points.filter((point) => /\d/.test(point)).slice(0, 1).map((point) => `Result, with the number: ${point}`) : []),
      "Result: what changed, and what you learned."
    ],
    sources: []
  }, {
    topic: "Behavioral",
    kind: "behavioral",
    question: "Tell me about a time you had to learn a new technology quickly.",
    answerPoints: [
      "Name the technology and the deadline you were working to.",
      "How you learned it: docs, a small prototype, asking someone who knew it.",
      "What you delivered with it, and how you'd learn faster next time."
    ],
    sources: []
  }];
  return questions;
}

const CLAIMS_PAST = /\b(during your|your time at|your (role|work|project|experience|tenure) (at|on|with|in)|you (worked|used|built|led|implemented|designed|deployed|managed|developed) |at your (current|previous|last|former)|in your (previous|last|current) (job|role|company|project))/i;

const normalizeQuestion = (text) => clean(text).toLowerCase().replace(/[^a-z0-9 ]/g, "");

// The model's extra questions for one topic, checked
function checkedAiQuestions(reply, topic, places) {
  const fromPlaces = places.flatMap((place) => [place.name, ...place.points]).join("\n");
  const text = (value, max) => (typeof value === "string" ? clean(value).slice(0, max) : "");
  const points = (list, factsFrom) => (Array.isArray(list) ? list : [])
    .map((item) => text(item, 300))
    .filter((item) => item.length >= 8 && (!factsFrom || !inventsNumbers(item, factsFrom)))
    .slice(0, 4);
  const questions = (Array.isArray(reply?.questions) ? reply.questions : []).slice(0, 6).map((item) => {
    const question = text(item?.question, 300);
    if (question.length < 15) return null;
    const said = question.toLowerCase();
    const place = places.find((entryPlace) => said.includes(entryPlace.name.toLowerCase()) || (entryPlace.alias && said.includes(entryPlace.alias.toLowerCase())));
    // A claim about their past that no job or project of theirs backs ("During your time at Globex...")
    if (!place && CLAIMS_PAST.test(question)) return null;
    const kind = item?.kind === "project" && place ? "project" : item?.kind === "technical" ? "technical" : "scenario";
    const answerPoints = points(item?.answerPoints, kind === "project" ? `${fromPlaces}\n${question}` : null);
    return answerPoints.length ? { topic, kind, question, answerPoints, sources: [], place: place?.name, ai: true } : null;
  }).filter(Boolean);
  return questions;
}

// Interviewer
async function interview({ request, source, topics, ranked }, config) {
  const { llm, signal } = config.configurable;
  const started = Date.now();
  const places = portfolioPlaces(source);
  let questions = topics.flatMap((topic) => ruleQuestions(topic, ranked.topics[topic], source, places, request.role));
  const notes = [];
  let aiUsed = false;

  if (llm) {
    const replies = await Promise.all(topics.slice(0, AI_TOPICS).map(async (topic) => {
      const entry = ranked.topics[topic];
      const showing = placesShowing(source, topic, places).slice(0, 3);
      const payload = {
        role: request.role || "",
        topic,
        concept: String(entry.concept?.snippet || "").slice(0, 400),
        realQuestions: entry.questions.map((item) => item.asked),
        places: showing.map((place) => ({ name: place.name, points: (place.hits.length ? place.hits : place.points).slice(0, 4).map((point) => point.slice(0, 220)) }))
      };
      try {
        return { topic, questions: checkedAiQuestions(await llm.invokeJson(QUESTIONS_PROMPT, payload, signal), topic, showing) };
      } catch (error) {
        if (signal?.aborted) throw error;
        return { topic, questions: [], failed: true };
      }
    }));
    if (replies.some((reply) => reply.failed)) notes.push("Udovra didn't answer for some topics; their questions come from the research alone.");
    for (const reply of replies) {
      if (reply.questions.length) aiUsed = true;
      // After the topic's own questions
      const at = questions.map((item) => item.topic).lastIndexOf(reply.topic) + 1;
      questions.splice(at, 0, ...reply.questions);
    }
  }

  questions.push(...behavioralQuestions(source, places));
  // The same question twice, or nearly ("Explain Kafka topics and partitions...")
  const FILLER = new Set(["it", "as", "at", "me", "do", "would", "about", "through", "now", "tell", "walk", "so", "be", "they", "we", "our", "there", "some", "any", "an"]);
  const kept = [];
  for (const item of questions) {
    const words = new Set(wordsOf(normalizeQuestion(item.question)).filter((word) => !FILLER.has(word)));
    // Compared within a topic: questions on different topics share the role's words
    const repeat = kept.some((other) => {
      if (other.item.topic !== item.topic) return normalizeQuestion(other.item.question) === normalizeQuestion(item.question);
      const shared = [...words].filter((word) => other.words.has(word)).length;
      return shared / new Set([...words, ...other.words]).size >= 0.6;
    });
    if (!repeat) kept.push({ item, words });
  }
  questions = kept.map((entry) => entry.item).slice(0, MAX_QUESTIONS);
  const counts = KINDS.map((kind) => [kind, questions.filter((item) => item.kind === kind).length]).filter(([, count]) => count);
  return {
    questions,
    aiUsed,
    notes,
    steps: [{ agent: "Interviewer", did: `Wrote ${questions.length} questions (${counts.map(([kind, count]) => `${count} ${kind}`).join(", ")})${aiUsed ? " with Udovra" : ""}`, ms: Date.now() - started }]
  };
}

// Answerer: the person's own questions
async function answer({ source, ownQuestions, ranked, questions }, config) {
  const { llm, signal } = config.configurable;
  if (!ownQuestions.length) return {};
  const started = Date.now();
  const places = portfolioPlaces(source);
  let aiUsed = false;
  const answered = await Promise.all(ownQuestions.map(async (question, index) => {
    const sources = ranked.own[index] || [];
    // Its skills' concepts help too
    const topics = dictionaryKeywords(question).map((name) => ranked.topics[name]?.concept).filter(Boolean);
    const all = [...sources, ...topics].slice(0, 6);
    const related = places.filter((place) => dictionaryKeywords(question).some((name) => placesShowing(source, name, [place]).length)).slice(0, 2);
    let answerPoints = [];
    let used = all;
    if (llm && all.length) {
      try {
        const reply = await llm.invokeJson(ANSWER_PROMPT, {
          question,
          sources: all.map((item, at) => ({ id: `s${at + 1}`, title: item.title, snippet: String(item.topAnswer || item.snippet || "").slice(0, 500) })),
          places: related.map((place) => ({ name: place.name, points: place.points.slice(0, 3).map((point) => point.slice(0, 200)) }))
        }, signal);
        const facts = [...all.map((item) => `${item.title} ${item.topAnswer || ""} ${item.snippet}`), ...related.flatMap((place) => place.points)].join("\n");
        answerPoints = (Array.isArray(reply?.answerPoints) ? reply.answerPoints : [])
          .filter((item) => typeof item === "string" && item.trim().length >= 8)
          .map((item) => clean(item).slice(0, 300))
          .filter((item) => !inventsNumbers(item, facts))
          .slice(0, 5);
        const ids = Array.isArray(reply?.sourceIds) ? reply.sourceIds : [];
        const picked = all.filter((item, at) => ids.includes(`s${at + 1}`));
        if (picked.length) used = picked;
        if (answerPoints.length) aiUsed = true;
      } catch (error) {
        if (signal?.aborted) throw error;
      }
    }
    if (!answerPoints.length) {
      answerPoints = all.flatMap((item) => (item.topAnswer ? [item.topAnswer] : item.kind === "concept" ? sentencesOf(item.snippet, 2) : [])).slice(0, 3);
    }
    return {
      topic: "Your questions",
      kind: "own",
      question,
      answerPoints: answerPoints.length ? answerPoints : ["No source answered this directly. Try naming the skill it's about (for example \"Kafka\") so the research can find it."],
      sources: used.slice(0, 4).map(sourceRef)
    };
  }));
  return {
    questions: [...answered, ...questions],
    aiUsed,
    steps: [{ agent: "Answerer", did: `Answered ${answered.length} of your question${answered.length === 1 ? "" : "s"}${aiUsed ? " with Udovra" : " from the sources"}`, ms: Date.now() - started }]
  };
}

const interviewGraph = new StateGraph(State)
  .addNode("planner", plan)
  .addNode("researcher", research)
  .addNode("ranker", rank)
  .addNode("interviewer", interview)
  .addNode("answerer", answer)
  .addEdge(START, "planner")
  .addConditionalEdges("planner", (state) => (state.topics.length || state.ownQuestions.length ? "researcher" : END))
  .addEdge("researcher", "ranker")
  .addEdge("ranker", "interviewer")
  .addEdge("interviewer", "answerer")
  .addEdge("answerer", END)
  .compile();

// { title, topics, questions: [{ id, topic, kind, question, answerPoints, sources, attempts }],
//   steps, notes, aiUsed } or { error }
async function buildInterviewPrep({ request, source, llm = null, readPage = null, signal }) {
  const state = await interviewGraph.invoke({ request, source }, { configurable: { llm, readPage, signal }, signal });
  if (!state.topics.length && !state.ownQuestions.length) {
    return { error: "No skills or questions were found in that. Name skills (for example \"Kafka, Kubernetes\"), a job title, or ask a question." };
  }
  const questions = (state.questions || []).map((item, index) => ({
    id: `q${index + 1}`,
    topic: item.topic,
    kind: item.kind,
    question: item.question,
    answerPoints: item.answerPoints || [],
    sources: item.sources || [],
    ...(item.place ? { place: item.place } : {}),
    ...(item.real ? { real: true } : {}),
    ...(item.ai ? { ai: true } : {}),
    ...(item.gap ? { gap: true } : {}),
    attempts: []
  }));
  const title = request.role
    ? `${request.role}${state.topics.length ? `: ${state.topics.slice(0, 3).join(", ")}` : ""}`
    : state.topics.length ? state.topics.slice(0, 4).join(", ") : clean(state.ownQuestions[0]).slice(0, 80);
  return { title: title.slice(0, 120), topics: state.topics, questions, steps: state.steps, notes: state.notes, aiUsed: state.aiUsed };
}

module.exports = { buildInterviewPrep, parsePrepRequest, asInterviewQuestion, keyPhrase, conceptPoints, sentencesOf, interviewGraph, LIMITS, KINDS, prompts: { QUESTIONS_PROMPT, ANSWER_PROMPT } };
