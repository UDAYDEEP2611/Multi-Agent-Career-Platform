const { StateGraph, Annotation, START, END } = require("@langchain/langgraph");
const { dictionaryKeywords } = require("../resume/skillDictionary");
const { lookUp, stackOverflowAnswers, wordsOf, braveOn, sourceStatus, clip } = require("./research");
const { keyPhrase, sentencesOf } = require("./interviewPrep");

// Ask a Professor: a question on any subject, answered thoroughly from what
// the web says. A pipeline of agents (LangGraph):
//   Planner     finds the subject and the words to search for
//   Researcher  asks Wikipedia, Stack Overflow (with the top answers),
//               dev.to, Microsoft Learn, and the whole web with a Brave key
//   Ranker      keeps the sources closest to the question, numbered
//   Professor   the language model, as a university professor of the
//               subject, explains the answer and cites the sources
// Without the model, the answer is what the best sources say, quoted with
// their links. Shared with the demo.

const LIMITS = { question: 1500, subject: 80, minQuestion: 5, earlier: 2, earlierAnswer: 1500 };

const PROFESSOR_PROMPT = [
  "You are a university professor who teaches the subject given, and a student asks you a question.",
  "Input: subject, question, earlier (the student's last questions and your answers) and sources",
  "(id, title, text: what the web says).",
  "Answer thoroughly, as you would in office hours, in these parts:",
  "- answer: the direct answer in 2-3 sentences.",
  "- howItWorks: how and why it works, step by step, in 4-6 sentences.",
  "- example: a concrete example in 2-4 sentences (a small scenario, numbers you make clear are illustrative, or short code in words).",
  "- pitfalls: common mistakes, edge cases or trade-offs, in 2-4 sentences.",
  "- inPractice: where it matters in real work and how to talk about it in a job interview, in 2-3 sentences.",
  "Use the sources for facts and cite each one you use inline as [id], like [2]. Where they don't cover something,",
  "use well-established knowledge of the subject. Never make up versions, dates, statistics or quotes.",
  "If the question is unclear or outside the subject, say so in answer and explain what you can.",
  "Plain sentences, no headings or markdown. keyPoints: 3-5 one-line takeaways. followUps: 2-3 good next questions.",
  'Reply with JSON only: {"answer": string, "howItWorks": string, "example": string, "pitfalls": string, "inPractice": string,',
  ' "keyPoints": string[], "followUps": string[], "sourceIds": string[]}'
].join("\n");

// The parts of an answer, in order, with their headings on the page
const PARTS = [["answer", ""], ["howItWorks", "How it works"], ["example", "Example"], ["pitfalls", "Mistakes and trade-offs"], ["inPractice", "In practice and in interviews"]];

const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();
const wordCount = (text) => (String(text || "").match(/\S+/g) || []).length;
// Shorter than this, the answer goes back once to be written in full
const MIN_WORDS = 180;

// { question, subject, earlier, useAi } or { error }
function parseAskRequest(body = {}) {
  const question = String(body.question || "").trim();
  if (question.length < LIMITS.minQuestion) return { error: "Type your question." };
  if (question.length > LIMITS.question) return { error: `Keep the question to ${LIMITS.question.toLocaleString("en-US")} characters.` };
  const subject = clean(body.subject).slice(0, LIMITS.subject);
  const earlier = (Array.isArray(body.earlier) ? body.earlier : [])
    .filter((item) => item && typeof item.question === "string" && typeof item.answer === "string")
    .slice(-LIMITS.earlier)
    .map((item) => ({ question: clean(item.question).slice(0, 500), answer: String(item.answer).slice(0, LIMITS.earlierAnswer) }));
  return { question, subject, earlier, useAi: body.useAi !== false };
}

const State = Annotation.Root({
  request: Annotation(),
  subject: Annotation(),
  named: Annotation(),
  phrase: Annotation(),
  found: Annotation(),
  sources: Annotation(),
  reply: Annotation(),
  aiUsed: Annotation({ reducer: (a, b) => a || b, default: () => false }),
  notes: Annotation({ reducer: (all, added) => all.concat(added), default: () => [] }),
  steps: Annotation({ reducer: (all, added) => all.concat(added), default: () => [] })
});

// The subject: the one given, else the skill the question names, else its key words
function plan({ request }) {
  const phrase = keyPhrase(request.question) || clean(request.question).slice(0, 80);
  const named = dictionaryKeywords(request.question)[0] || "";
  const subject = request.subject || named || phrase.split(" ").slice(0, 3).join(" ");
  // The search names the subject when the question doesn't ("what is a partition?" in Kafka)
  const search = wordsOf(phrase).some((word) => wordsOf(subject).includes(word)) ? phrase : `${subject} ${phrase}`.trim();
  return { subject, named: Boolean(request.subject || named), phrase: search, steps: [{ agent: "Planner", did: `Subject: ${subject}. Searching for "${search}"`, ms: 0 }] };
}

async function research({ request, subject, phrase }, config) {
  const { signal } = config.configurable;
  const started = Date.now();
  const calls = [
    lookUp("wikipedia", subject, { signal, query: phrase }),
    lookUp("stackoverflow", subject, { signal, query: phrase, size: 20 }),
    lookUp("devto", subject, { signal }),
    lookUp("mslearn", subject, { signal, query: phrase })
  ];
  if (phrase.toLowerCase() !== subject.toLowerCase()) calls.push(lookUp("wikipedia", subject, { signal }));
  if (braveOn()) calls.push(lookUp("brave", subject, { signal, query: request.question.slice(0, 300) }));
  const answers = await Promise.all(calls);
  const labels = Object.fromEntries(sourceStatus().map((item) => [item.id, item.label]));
  const counts = answers.reduce((all, answer) => ({ ...all, [answer.sourceId]: (all[answer.sourceId] || 0) + answer.items.length }), {});
  const failed = [...new Set(answers.map((answer) => answer.failed).filter(Boolean))];
  return {
    found: answers.flatMap((answer) => answer.items),
    notes: failed.map((text) => `${text}, so its results are missing.`),
    steps: [{ agent: "Researcher", did: `Searched ${calls.length} times: ${Object.entries(counts).map(([id, count]) => `${labels[id]} ${count}`).join(", ") || "nothing found"}`, ms: Date.now() - started }]
  };
}

// The sources closest to the question: the encyclopedia page, the closest
// real questions with their top answers, then articles and web pages
async function rank({ phrase, found }, config) {
  const { signal } = config.configurable;
  const started = Date.now();
  const words = wordsOf(phrase);
  const overlap = (item) => {
    const title = wordsOf(`${item.title} ${(item.tags || []).join(" ")}`);
    return words.filter((word) => title.includes(word)).length;
  };
  const unique = (list) => {
    const seen = new Set();
    return list.filter((item) => (seen.has(item.url) ? false : seen.add(item.url)));
  };
  const concepts = unique(found.filter((item) => item.kind === "concept")).slice(0, 2);
  const need = Math.max(1, Math.ceil(words.length / 2));
  const questions = unique(found.filter((item) => item.kind === "question" && overlap(item) >= need))
    .sort((a, b) => overlap(b) - overlap(a) || b.score - a.score)
    .slice(0, 4);
  const answers = await stackOverflowAnswers(questions, { signal, long: true });
  const answered = questions.filter((item) => answers[item.url]).map((item) => ({ ...item, text: answers[item.url] }));
  const others = unique(found.filter((item) => ["web", "article", "course"].includes(item.kind)))
    .sort((a, b) => overlap(b) - overlap(a))
    .slice(0, 4);
  const sources = [
    ...answered,
    ...concepts.map((item) => ({ ...item, text: item.snippet })),
    ...others.map((item) => ({ ...item, text: item.snippet || item.title }))
  ].slice(0, 8).map((item, index) => ({ id: String(index + 1), title: item.title, url: item.url, source: item.source, kind: item.kind, text: clip(clean(item.text), 1100) }));
  return { sources, steps: [{ agent: "Ranker", did: `Kept ${sources.length} sources for the answer`, ms: Date.now() - started }] };
}

// One long block: paragraphs of about three sentences
function paragraphed(text) {
  if (text.includes("\n")) return text;
  const sentences = text.match(/\S.*?(?:[.!?]+(?:\s*\[\d+\])*(?=\s|$)|$)/g) || [text];
  if (sentences.length <= 4) return text;
  const paragraphs = [];
  for (let at = 0; at < sentences.length; at += 3) paragraphs.push(sentences.slice(at, at + 3).join(" ").trim());
  return paragraphs.filter(Boolean).join("\n\n");
}

// The model's answer, checked: long enough, its citations real, lists short.
// -> { answer, sections: [{ title, text }], keyPoints, followUps, sourceIds } or null
function checkedAnswer(reply, sources) {
  const ids = new Set(sources.map((item) => item.id));
  // Citations to sources that don't exist come out
  const tidy = (value) => String(typeof value === "string" ? value : "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").replace(/^#+\s*/gm, "")
    .replace(/\s?\[(\d+)\]/g, (match, id) => (ids.has(id) ? match : "")).trim().slice(0, 3000);
  const sections = PARTS.map(([key, title]) => ({ title, text: paragraphed(tidy(reply?.[key])) })).filter((part) => part.text.length >= 20);
  if (!sections.length || sections[0].title !== "" || sections.reduce((sum, part) => sum + part.text.length, 0) < 80) return null;
  const answer = sections.map((part) => part.text).join("\n\n");
  const lines = (value, max, length) => (Array.isArray(value) ? value : []).map(clean).filter((text) => text.length > 3 && text.length <= length).slice(0, max);
  const cited = new Set([...answer.matchAll(/\[(\d+)\]/g)].map((match) => match[1]));
  const sourceIds = [...new Set([...lines(reply.sourceIds, 8, 4).filter((id) => ids.has(id)), ...cited])];
  return { answer, sections, keyPoints: lines(reply.keyPoints, 5, 240), followUps: lines(reply.followUps, 3, 200), sourceIds };
}

// Without the model: what the best sources say, quoted and linked
// named: the subject was given or found, not guessed from the question's words
function ruleAnswer(subject, sources, named = true) {
  if (!sources.length) {
    return {
      answer: `I couldn't find sources on this right now. Try naming the subject (for example "${subject}") or asking it a little differently.`,
      keyPoints: [],
      followUps: named ? [`What is ${subject}?`, `What are the main concepts of ${subject}?`] : [],
      sourceIds: []
    };
  }
  const parts = [];
  // The closest real answers first, then what the subject is
  for (const item of sources.filter((entry) => entry.kind === "question").slice(0, 2)) {
    parts.push(`On "${item.title}", the most-voted answer says: ${item.text} [${item.id}]`);
  }
  const concept = sources.find((item) => item.kind === "concept");
  if (concept) parts.push(`${concept.text} [${concept.id}]`);
  if (!parts.length) parts.push(...sources.slice(0, 2).map((item) => `${item.title}: ${item.text} [${item.id}]`));
  const used = sources.filter((item) => parts.some((part) => part.includes(`[${item.id}]`)));
  return {
    answer: parts.join("\n\n"),
    keyPoints: used.flatMap((item) => sentencesOf(item.text, 1)).slice(0, 4),
    followUps: named ? [`How does ${subject} work under the hood?`, `What are common mistakes with ${subject}?`, `When would you not use ${subject}?`] : [],
    sourceIds: used.map((item) => item.id)
  };
}

async function teach({ request, subject, named, sources }, config) {
  const { llm, signal } = config.configurable;
  const started = Date.now();
  if (llm) {
    try {
      const payload = {
        subject,
        question: request.question,
        earlier: request.earlier,
        sources: sources.map(({ id, title, text }) => ({ id, title, text }))
      };
      let reply = checkedAnswer(await llm.invokeJson(PROFESSOR_PROMPT, payload, signal), sources);
      // Too short to be thorough: sent back once with the problem
      if (!reply || wordCount(reply.answer) < MIN_WORDS) {
        const words = reply ? wordCount(reply.answer) : 0;
        const again = checkedAnswer(await llm.invokeJson(PROFESSOR_PROMPT, {
          ...payload,
          problem: `Your last answer was ${words} words, too short. Fill in every part (answer, howItWorks, example, pitfalls, inPractice) with the sentences asked for, citing the sources you use as [id].`
        }, signal), sources);
        if (again && (!reply || wordCount(again.answer) > words)) reply = again;
      }
      if (reply) return { reply, aiUsed: true, steps: [{ agent: "Professor", did: `Answered with Udovra, citing ${reply.sourceIds.length} source${reply.sourceIds.length === 1 ? "" : "s"}`, ms: Date.now() - started }] };
    } catch (error) {
      if (signal?.aborted) throw error;
    }
    const reply = ruleAnswer(subject, sources, named);
    return { reply, notes: ["Udovra didn't give a usable answer, so this is what the sources say."], steps: [{ agent: "Professor", did: "Quoted the best sources (Udovra's answer wasn't usable)", ms: Date.now() - started }] };
  }
  return { reply: ruleAnswer(subject, sources, named), steps: [{ agent: "Professor", did: "Udovra's writing is off: quoted the best sources", ms: Date.now() - started }] };
}

const tutorGraph = new StateGraph(State)
  .addNode("planner", plan)
  .addNode("researcher", research)
  .addNode("ranker", rank)
  .addNode("professor", teach)
  .addEdge(START, "planner")
  .addEdge("planner", "researcher")
  .addEdge("researcher", "ranker")
  .addEdge("ranker", "professor")
  .addEdge("professor", END)
  .compile();

// -> { subject, question, answer, keyPoints, followUps, sources, steps, notes, aiUsed }
async function askProfessor({ request, llm = null, signal }) {
  const state = await tutorGraph.invoke({ request }, { configurable: { llm, signal }, signal });
  const { reply } = state;
  const used = new Set(reply.sourceIds);
  return {
    subject: state.subject,
    question: request.question,
    answer: reply.answer,
    // The AI's answer in parts with headings; none for an answer from the sources
    sections: reply.sections || [],
    keyPoints: reply.keyPoints,
    followUps: reply.followUps,
    // Every source read, the cited ones marked
    sources: state.sources.map(({ id, title, url, source }) => ({ id, title, url, source, cited: used.has(id) })),
    steps: state.steps,
    notes: state.notes,
    aiUsed: state.aiUsed
  };
}

module.exports = { askProfessor, parseAskRequest, checkedAnswer, tutorGraph, LIMITS, prompts: { PROFESSOR_PROMPT } };
