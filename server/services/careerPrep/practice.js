const { dictionaryKeywords } = require("../resume/skillDictionary");
const { inventsNumbers } = require("../resume/atsRules");
const { wordsOf } = require("./research");

// Interview practice: the person types an answer and gets a score (1-5)
// with what was good and what to add. Rules check it against the question's
// answer points (from the research and the portfolio): which points it
// covers, how specific it is (tools, numbers), its length, and for project
// and behavioral questions, a situation-action-result story. The language
// model, when it's there, reviews it as an interviewer would; its feedback
// can't claim facts the answer and points don't have. Shared with the demo.

const LIMITS = { answer: 4000, minAnswer: 10, attempts: 3 };

const FEEDBACK_PROMPT = [
  "You are an interviewer giving feedback on a candidate's practice answer.",
  "Input: question, kind, answerPoints (what a strong answer covers), answer.",
  "- score: 1 (weak) to 5 (excellent), for accuracy, coverage of the answerPoints, specifics and clarity.",
  "- strengths: 1-3 short points on what the answer did well (empty if nothing).",
  "- improve: 1-3 short, concrete things to add or change. For project or behavioral answers,",
  "  check it tells a story: situation, what the candidate did, and the result.",
  "- Don't invent facts about the candidate.",
  'Reply with JSON only: {"score": number, "strengths": string[], "improve": string[]}'
].join("\n");

const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();

// { answer } or { error }
function parseAnswer(body = {}) {
  const answer = String(body.answer || "").trim();
  if (answer.length < LIMITS.minAnswer) return { error: "Type your answer first." };
  if (answer.length > LIMITS.answer) return { error: `Answers can be up to ${LIMITS.answer.toLocaleString("en-US")} characters.` };
  return { answer };
}

const STORY = {
  situation: /\b(when|while|at (my|our|the)|the (team|project|company|client)|we (had|needed)|there was|our)\b/i,
  action: /\bI\s+(?:\w+\s+){0,3}?(built|designed|wrote|rewrote|led|created|added|moved|migrated|replaced|set up|chose|decided|found|fixed|changed|automated|implemented|used|made|owned|started|reduced|improved|refactored|introduced|debugged|tested|deployed|shipped)\b/i,
  result: /(\d+\s?%|\d+x\b|\b(result(ed)?|so that|which (cut|reduced|saved|improved|let)|saved|reduced|improved|faster|cut|increased|decreased|launched|shipped)\b)/i
};

// Which answer points the answer covers: half of a point's key words
function coverage(answer, points) {
  const said = new Set(wordsOf(answer));
  return points.map((point) => {
    const words = [...new Set(wordsOf(point).filter((word) => word.length > 3))];
    if (!words.length) return { point, covered: false };
    const hit = words.filter((word) => said.has(word) || [...said].some((other) => other.length > 4 && (other.startsWith(word.slice(0, 5)) || word.startsWith(other.slice(0, 5))))).length;
    return { point, covered: hit / words.length >= 0.5 || hit >= 4 };
  });
}

// The rules' review: { score, strengths, improve, covered, missed }
function ruleFeedback(question, answer) {
  const words = clean(answer).split(" ").length;
  const points = question.answerPoints || [];
  const checked = coverage(answer, points);
  const covered = checked.filter((item) => item.covered).map((item) => item.point);
  const missed = checked.filter((item) => !item.covered).map((item) => item.point);
  const tools = dictionaryKeywords(answer);
  const numbers = /\d/.test(answer);
  const story = ["project", "behavioral"].includes(question.kind);
  const storyParts = Object.entries(STORY).filter(([, pattern]) => pattern.test(answer)).map(([part]) => part);
  const topicNamed = !question.topic || ["Behavioral", "Your questions"].includes(question.topic) || wordsOf(question.topic).some((word) => wordsOf(answer).includes(word));

  const strengths = [];
  const improve = [];
  if (points.length && covered.length) strengths.push(`Covers ${covered.length} of the ${points.length} key points.`);
  if (tools.length) strengths.push(`Names specific tools: ${tools.slice(0, 4).join(", ")}.`);
  if (numbers && story) strengths.push("Backs it up with a number.");
  if (story && storyParts.length === 3) strengths.push("Tells a full story: the situation, what you did, and the result.");

  if (words < 25) improve.push("It's very short. Aim for 4-6 sentences (about a minute spoken).");
  if (words > 350) improve.push("It's long for a spoken answer. Keep it to the main points (about 2 minutes).");
  if (!topicNamed) improve.push(`Say ${question.topic} by name, so it's clear you're answering the question asked.`);
  if (missed.length) improve.push(`Add: ${missed.slice(0, 2).map((point) => point.replace(/\.$/, "")).join("; ")}.`);
  if (story && !storyParts.includes("action")) improve.push("Say what you did yourself: \"I built...\", \"I chose...\".");
  if (story && !storyParts.includes("result")) improve.push("End with the result, with a number if you have one (time saved, % faster, users).");
  if (!story && !tools.length && words >= 25) improve.push("Name the specific tools or techniques you'd use.");

  let score = 1;
  const share = points.length ? covered.length / points.length : 0.5;
  score += share >= 0.75 ? 2 : share >= 0.4 ? 1 : 0;
  if (words >= 30 && words <= 350) score += 1;
  if (story ? storyParts.length >= 2 : tools.length > 0) score += 1;
  if (words < 15) score = 1;
  return { score: Math.max(1, Math.min(5, score)), strengths: strengths.slice(0, 3), improve: improve.slice(0, 3), covered, missed };
}

// { score, strengths, improve, missed, aiUsed }
async function reviewAnswer({ question, answer, llm = null, signal }) {
  const rules = ruleFeedback(question, answer);
  if (llm) {
    try {
      const reply = await llm.invokeJson(FEEDBACK_PROMPT, {
        question: question.question,
        kind: question.kind,
        answerPoints: (question.answerPoints || []).slice(0, 5).map((point) => point.slice(0, 400)),
        answer: answer.slice(0, 3000)
      }, signal);
      const facts = `${answer}\n${(question.answerPoints || []).join("\n")}\n${question.question}`;
      const list = (value) => (Array.isArray(value) ? value : [])
        .filter((item) => typeof item === "string" && item.trim().length >= 4)
        .map((item) => clean(item).slice(0, 300))
        .filter((item) => !inventsNumbers(item, facts))
        .slice(0, 3);
      const score = Math.round(Number(reply?.score));
      const strengths = list(reply?.strengths);
      const improve = list(reply?.improve);
      if (score >= 1 && score <= 5 && (strengths.length || improve.length)) {
        return { score, strengths, improve, missed: rules.missed, aiUsed: true };
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }
  return { score: rules.score, strengths: rules.strengths, improve: rules.improve, missed: rules.missed, aiUsed: false };
}

// The question with this attempt added (the newest 3 are kept)
function withAttempt(question, answer, feedback, at = new Date()) {
  const attempt = { answer, score: feedback.score, strengths: feedback.strengths, improve: feedback.improve, aiUsed: feedback.aiUsed, at: new Date(at).toISOString() };
  return { ...question, attempts: [attempt, ...(question.attempts || [])].slice(0, LIMITS.attempts) };
}

// { practiced, total, average } over each question's newest attempt
function practiceProgress(questions = []) {
  const latest = questions.map((item) => item.attempts?.[0]).filter(Boolean);
  return {
    practiced: latest.length,
    total: questions.length,
    average: latest.length ? Math.round((latest.reduce((sum, item) => sum + item.score, 0) / latest.length) * 10) / 10 : null
  };
}

module.exports = { parseAnswer, reviewAnswer, ruleFeedback, withAttempt, practiceProgress, LIMITS, prompts: { FEEDBACK_PROMPT } };
