const { inventsNumbers, mentions, resumeText } = require("./atsRules");
const { dictionaryKeywords } = require("./skillDictionary");
const { GENERIC_PHRASES, startingResume, wordCount } = require("./resumeAgent");
const { evaluateJobMatch } = require("../match/jobMatchAgent");
const { experienceYears } = require("../match/evidence");
const { jobInfoOf } = require("../match/jobInfo");

// The Cover Letter Writer: a letter for one job, written only from the
// user's own portfolio. JobPilot's matching (services/match/) finds which of
// the job's requirements the portfolio shows, and where; the letter is built
// on those bullets. The language model writes the paragraphs when it's
// there, and every draft is checked: no number, tool or generic phrase that
// isn't backed by the portfolio. Without the model, or when its drafts keep
// failing the checks, the letter is put together from the same evidence by
// rules. Shared with the demo (client/src/demo/agents/coverLetterReplies.js).

const LENGTHS = {
  short: { label: "Short", paragraphs: 3, points: 2, words: [140, 220] },
  medium: { label: "Medium", paragraphs: 4, points: 4, words: [220, 330] },
  long: { label: "Long", paragraphs: 5, points: 6, words: [320, 450] }
};
const LIMITS = { jobDescription: 8000, minJobDescription: 50, company: 120, jobTitle: 150, hiringManager: 80 };

const LETTER_PROMPT = [
  "You write a cover letter for a job application, using only the applicant's real experience.",
  "- Write exactly paragraphCount paragraphs, about targetWords words in all.",
  "  1st: the role and company, and in one sentence why the applicant fits (years and current work).",
  "  Middle: each builds on one or two items of points: what the applicant did (its evidence)",
  "  and which of the job's needs it meets (its requirement). Say where it was done (its from).",
  "  Last: what they'd bring to the team and a request to talk. Thank the reader in a few words.",
  "- Every fact must come from points, profile or summary: no new numbers, results, years,",
  "  employers, projects or tools. Keep each number exactly as written.",
  "- First person, plain and specific. No generic phrases (passionate, dynamic, results-driven,",
  "  cutting-edge, innovative, eager, thought leader, synergy).",
  "- No greeting, sign-off or name: those are added around your paragraphs.",
  'Reply with JSON only: {"paragraphs": string[]}'
].join("\n");

const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();

// { jobDescription, company, jobTitle, hiringManager, length } or { error }
function parseLetterRequest(body = {}) {
  const jobDescription = String(body.jobDescription || "").trim();
  if (jobDescription.length < LIMITS.minJobDescription) return { error: `Paste the job description (at least ${LIMITS.minJobDescription} characters).` };
  if (jobDescription.length > LIMITS.jobDescription) return { error: `The job description can be up to ${LIMITS.jobDescription.toLocaleString("en-US")} characters.` };
  const field = (key) => clean(body[key]).slice(0, LIMITS[key]);
  const length = LENGTHS[body.length] ? body.length : "medium";
  return { jobDescription, company: field("company"), jobTitle: field("jobTitle"), hiringManager: field("hiringManager"), length, useAi: body.useAi !== false };
}

// The whole portfolio as a resume (every section, as written)
function resumeFrom(source, jobTitle) {
  const sections = Object.fromEntries(["summary", "experience", "education", "projects", "skills", "certifications", "achievements", "volunteering", "publications", "patents", "interests", "courses", "languages", "testScores"].map((key) => [key, true]));
  const showContact = { email: true, phone: true, location: true, linkedin: true, github: true, portfolio: true };
  return startingResume({ source, options: { sections, showContact, targetTitle: jobTitle, useAi: false } }).resume;
}

// Each bullet by the label the match gives it ("ML Engineer at Acme, bullet 2")
function bulletsByPlace(resume) {
  const places = new Map();
  for (const item of resume.experience) {
    item.bullets.forEach((text, index) => places.set(`${item.title} at ${item.organization}, bullet ${index + 1}`, { text, from: `${item.title} at ${item.organization}`, org: item.organization, kind: "job" }));
  }
  for (const item of resume.projects) {
    item.bullets.forEach((text, index) => places.set(`Project "${item.title}", bullet ${index + 1}`, { text, from: `the ${item.title} project`, org: item.title, kind: "project" }));
  }
  return places;
}

const LEVEL_RANK = { strong: 0, demonstrated: 1, partial: 2, missing: 3 };

// The job's requirements the portfolio backs with a bullet, best first, one
// point per bullet: [{ requirement, evidence, from, org, kind }]
function evidencePoints(match, resume, count) {
  const places = bulletsByPlace(resume);
  const used = new Set();
  const points = [];
  const backed = (match?.requirements || [])
    .filter((item) => item.level === "strong" || item.level === "demonstrated")
    .sort((a, b) => (a.importance === "required" ? 0 : 1) - (b.importance === "required" ? 0 : 1) || LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);

  for (const requirement of backed) {
    const place = (requirement.where || []).map((where) => places.get(where)).find((found) => found && !used.has(found.text));
    if (!place) continue;
    used.add(place.text);
    const point = points.find((item) => item.evidence === place.text);
    if (point) continue;
    points.push({ requirement: requirement.text, evidence: place.text, from: place.from, org: place.org, kind: place.kind });
    if (points.length >= count) break;
  }

  // Too little matched: the latest work speaks for itself
  for (const place of places.values()) {
    if (points.length >= count) break;
    if (used.has(place.text)) continue;
    used.add(place.text);
    points.push({ requirement: "", evidence: place.text, from: place.from, org: place.org, kind: place.kind });
  }
  return points;
}

// Why a draft can't be used, or null. A tool or skill the portfolio doesn't
// show may only be the job's own wording ("data pipelines"), and never one
// of the requirements the match found missing (missingText).
function letterRejection(paragraphs, { allowedText, spec, jobText = "", missingText = "" }) {
  if (!Array.isArray(paragraphs) || !paragraphs.length) return "came back empty";
  const text = paragraphs.join("\n");
  if (Math.abs(paragraphs.length - spec.paragraphs) > 1) return `has ${paragraphs.length} paragraphs, not ${spec.paragraphs}`;
  const words = wordCount(text);
  const [low, high] = spec.words;
  if (words < low * 0.8 || words > high * 1.2) return `has ${words} words, not ${low}–${high}`;
  if (inventsNumbers(text, allowedText)) return "has a number that isn't in the portfolio";
  const foreign = dictionaryKeywords(text).filter((tool) => !mentions(allowedText, tool) && (!mentions(jobText, tool) || mentions(missingText, tool)));
  if (foreign.length) return `names tools the portfolio doesn't show (${foreign.slice(0, 4).join(", ")})`;
  if (GENERIC_PHRASES.test(text)) return `uses the generic phrase "${text.match(GENERIC_PHRASES)[0]}"`;
  if (/^(dear|hello|hi)\b/i.test(paragraphs[0]) || /\b(sincerely|best regards)\b/i.test(paragraphs.at(-1))) return "includes a greeting or sign-off";
  return null;
}

// "Built RAG pipelines" -> "built RAG pipelines" (acronyms and names stay)
const asClause = (text) => {
  const sentence = clean(text).replace(/[.;]+$/, "");
  return /^[A-Z][a-z]/.test(sentence) ? sentence.charAt(0).toLowerCase() + sentence.slice(1) : sentence;
};
const listOf = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

// The letter from rules alone, on the same evidence
function ruleLetter({ resume, points, company, jobTitle, years, spec }) {
  const latest = resume.experience[0];
  const role = jobTitle || "this";
  const at = company ? ` at ${company}` : "";
  const needs = [...new Set(points.map((point) => point.requirement).filter(Boolean))].slice(0, 2);
  const background = latest
    ? `${years >= 1 ? `I have ${years} year${years === 1 ? "" : "s"} of experience, ` : ""}${years >= 1 ? "most recently as" : "I work as"} ${/^[aeiou]/i.test(latest.title) ? "an" : "a"} ${latest.title} at ${latest.organization}`
    : "My background is in the projects below";
  const opening = `I'm applying for the ${role} role${at}. ${background}${needs.length ? `, and the role's focus on ${listOf(needs)} is the work I do` : ""}.`;

  // Each middle paragraph: what was done, grouped by where, then which of the
  // job's needs it meets (worded differently each time)
  const MEETS = [
    (needs) => `That is the ${needs} experience this role asks for.`,
    (needs) => `That speaks directly to the role's need for ${needs}.`,
    (needs) => `That work matches what you're looking for in ${needs}.`,
    (needs) => `It's the same ${needs} work the role describes.`
  ];
  const middle = [];
  let lastFrom = "";
  const perParagraph = Math.max(1, Math.ceil(points.length / Math.max(1, spec.paragraphs - 2)));
  for (let index = 0; index < points.length; index += perParagraph) {
    const chunk = points.slice(index, index + perParagraph);
    const places = [];
    for (const point of chunk) {
      const place = places.find((item) => item.from === point.from);
      if (place) place.clauses.push(asClause(point.evidence));
      else places.push({ from: point.from, where: point.kind === "project" ? `In ${point.from}` : `At ${point.org}`, clauses: [asClause(point.evidence)] });
    }
    const said = places.map((place, at) => {
      if (!at && place.from === lastFrom) return `There, I also ${listOf(place.clauses)}.`;
      const where = at ? place.where.replace(/^(In|At)/, (word) => (word === "In" ? "And in" : "And at")) : place.where;
      return `${where}, I ${listOf(place.clauses)}.`;
    });
    lastFrom = places.at(-1).from;
    const met = [...new Set(chunk.map((point) => point.requirement).filter(Boolean))];
    if (met.length) said.push(MEETS[middle.length % MEETS.length](listOf(met)));
    middle.push(said.join(" "));
  }
  // The long letter also names the job's other skills the portfolio lists
  const listed = spec.paragraphs >= 5 ? resume.skills.technical.filter((skill) => !points.some((point) => mentions(point.evidence, skill))).slice(0, 5) : [];
  const alsoListed = `I also work with ${listOf(listed)}, so I can contribute across the stack from the start.`;
  // Its own paragraph when there's room, else the end of the last one
  if (listed.length && middle.length < spec.paragraphs - 2) middle.push(alsoListed);
  else if (listed.length && middle.length) middle[middle.length - 1] += ` ${alsoListed}`;

  const closing = `I'd bring that same hands-on approach to ${company ? `the team at ${company}` : "your team"}. I'd welcome the chance to talk about how my experience fits ${jobTitle ? `the ${jobTitle} role` : "the role"}. Thank you for your time.`;
  return [opening, ...middle.slice(0, Math.max(1, spec.paragraphs - 2)), closing];
}

// source: gatherResumeData's (or the demo's gather) portfolio. Returns
// { letter, match, aiUsed, notes }
async function writeCoverLetter({ source, request, llm = null, signal }) {
  const spec = LENGTHS[request.length];
  const info = jobInfoOf(request.jobDescription);
  const company = request.company || info.company;
  const jobTitle = request.jobTitle || info.title;
  const resume = resumeFrom(source, jobTitle);
  const match = await evaluateJobMatch({ resume, jobDescription: request.jobDescription, llm, signal });
  const points = evidencePoints(match, resume, spec.points);
  const years = Math.floor(experienceYears(resume.experience));
  const notes = [...(match?.notes || [])];

  let paragraphs = null;
  let aiUsed = false;
  if (llm && points.length) {
    const allowedText = `${resumeText(resume)}\n${source.summary || ""}\n${years} years\n${company}\n${jobTitle}`;
    const missingText = (match?.requirements || []).filter((item) => item.level === "missing" || item.level === "partial").map((item) => item.text).join("\n");
    const checks = { allowedText, spec, jobText: request.jobDescription, missingText };
    const payload = {
      company,
      jobTitle,
      paragraphCount: spec.paragraphs,
      targetWords: Math.round((spec.words[0] + spec.words[1]) / 2),
      profile: { name: source.contact?.name || "", currentTitle: resume.experience[0]?.title || "", yearsOfExperience: years, skills: resume.skills.technical.slice(0, 20) },
      summary: resume.summary,
      points: points.map(({ requirement, evidence, from }) => ({ requirement, evidence, from }))
    };
    try {
      let draft = ((await llm.invokeJson(LETTER_PROMPT, payload, signal)).paragraphs || []).map(clean).filter(Boolean);
      let problem = letterRejection(draft, checks);
      if (problem) {
        draft = ((await llm.invokeJson(LETTER_PROMPT, { ...payload, lastDraft: draft, fix: `Your last draft ${problem}. Fix that.` }, signal)).paragraphs || []).map(clean).filter(Boolean);
        problem = letterRejection(draft, checks);
      }
      if (problem) notes.push(`Udovra's letter ${problem}, so this one is put together from your portfolio by rules.`);
      else {
        paragraphs = draft;
        aiUsed = true;
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      notes.push("Udovra couldn't write the letter, so this one is put together from your portfolio by rules.");
    }
  }
  if (!paragraphs) paragraphs = ruleLetter({ resume, points, company, jobTitle, years, spec });

  const contact = source.contact || {};
  const name = clean(contact.name) || "";
  return {
    letter: {
      name,
      contact: ["email", "phone", "location", "linkedin"].map((key) => clean(contact[key])).filter(Boolean),
      recipient: [request.hiringManager, company ? `${company}` : ""].filter(Boolean),
      greeting: request.hiringManager ? `Dear ${request.hiringManager},` : company ? `Dear ${company} Hiring Team,` : "Dear Hiring Manager,",
      paragraphs,
      closing: "Sincerely,",
      signature: name
    },
    job: { company, jobTitle },
    match: {
      overall: match?.overall ?? null,
      used: points.filter((point) => point.requirement).map(({ requirement, from }) => ({ requirement, from })),
      // Required and not shown: worth adding to the portfolio, only if true
      gaps: (match?.requirements || []).filter((item) => item.level === "missing" && item.importance === "required").map((item) => item.text).slice(0, 6)
    },
    aiUsed,
    notes
  };
}

module.exports = { writeCoverLetter, parseLetterRequest, letterRejection, evidencePoints, resumeFrom, LENGTHS, LIMITS, prompts: { LETTER_PROMPT } };
