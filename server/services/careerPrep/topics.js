const { dictionaryKeywords } = require("../resume/skillDictionary");
const { mentions } = require("../resume/atsRules");

// Reads what someone typed into Career Prep: skills ("Kafka, Kubernetes"),
// their own questions ("How do I explain the CAP theorem?"), a job title,
// or a pasted job description. Also finds where the portfolio shows a skill.
// Shared with the demo.

const MAX_TOPICS = 6;
const MAX_OWN_QUESTIONS = 5;

// What interviewers ask about for common roles, when only a role is given
const ROLE_TOPICS = [
  [/data engineer/i, ["SQL", "Python", "Apache Spark", "Apache Airflow", "Data Modeling", "Apache Kafka"]],
  [/data scien/i, ["Python", "Statistics", "Machine Learning", "SQL", "Pandas", "A/B Testing"]],
  [/data analyst|business analyst|bi (developer|analyst)/i, ["SQL", "Excel", "Power BI", "Tableau", "Statistics", "Python"]],
  [/(ml|machine learning|mlops) engineer/i, ["Machine Learning", "Python", "PyTorch", "MLOps", "Docker", "System Design"]],
  [/(ai|genai|llm|generative ai) engineer/i, ["LLMs", "RAG", "LangChain", "Python", "Vector Databases", "Prompt Engineering"]],
  [/devops|site reliability|sre|platform engineer/i, ["Kubernetes", "Docker", "Terraform", "CI/CD", "Linux", "AWS"]],
  [/cloud (engineer|architect)/i, ["AWS", "Microsoft Azure", "Terraform", "Kubernetes", "Networking", "Security"]],
  [/front.?end|ui (engineer|developer)/i, ["JavaScript", "React", "TypeScript", "CSS", "Web Performance", "Accessibility"]],
  [/back.?end/i, ["System Design", "REST APIs", "SQL", "Node.js", "Caching", "Microservices"]],
  [/full.?stack/i, ["JavaScript", "React", "Node.js", "SQL", "REST APIs", "System Design"]],
  [/security|cyber/i, ["Network Security", "OWASP", "Identity and Access Management", "Incident Response", "Encryption", "Cloud Security"]],
  [/software (engineer|developer)|developer|programmer/i, ["Data Structures", "Algorithms", "System Design", "Object-Oriented Programming", "SQL", "Git"]]
];

const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();
const QUESTION_START = /^(what|how|why|when|where|which|who|explain|describe|tell me|walk me|can you|could you|should|is|are|do|does|difference|compare)\b/i;

// { topics: [names], ownQuestions: [text], roleTopics: boolean }
function readPrepInput({ input = "", role = "", jobDescription = "" } = {}) {
  // A pasted job description: only its skills are topics, not its headings
  const pasted = String(input || "").length > 400 || String(input || "").split(/\r?\n/).filter((line) => line.trim()).length > 8;
  if (pasted) {
    jobDescription = [input, jobDescription].filter(Boolean).join("\n");
    input = "";
  }
  const lines = String(input || "")
    .split(/\r?\n|;|(?<=\?)\s+/)
    .map(clean)
    .filter(Boolean);

  const ownQuestions = [];
  const loose = [];
  for (const line of lines) {
    if (/\?$/.test(line) || (QUESTION_START.test(line) && line.split(" ").length >= 4)) {
      if (ownQuestions.length < MAX_OWN_QUESTIONS && line.length >= 8) ownQuestions.push(line.slice(0, 300).replace(/\s*\?*$/, "?"));
    } else {
      // "Kafka, Kubernetes and Terraform"
      loose.push(...line.split(/,|\band\b|\//i).map(clean).filter(Boolean));
    }
  }

  const seen = new Set();
  const topics = [];
  const add = (name) => {
    const value = clean(name).replace(/^(the|a|an)\s+/i, "").replace(/[.:!]+$/, "");
    const key = value.toLowerCase();
    if (!value || value.length > 60 || value.split(" ").length > 5 || seen.has(key) || topics.length >= MAX_TOPICS) return;
    seen.add(key);
    topics.push(value);
  };

  // Known skills, wherever they are; then the short items typed as skills
  const known = dictionaryKeywords([input, jobDescription].join("\n"));
  const knownKeys = new Set(known.map((name) => name.toLowerCase()));
  known.forEach(add);
  loose.filter((item) => item.split(" ").length <= 4 && !knownKeys.has(item.toLowerCase()) && !known.some((name) => mentions(item, name))).forEach(add);

  let roleTopics = false;
  if (!topics.length && role) {
    dictionaryKeywords(role).forEach(add);
    const preset = ROLE_TOPICS.find(([pattern]) => pattern.test(role));
    if (preset) {
      preset[1].forEach(add);
      roleTopics = true;
    }
  }
  // Questions alone: their skills are topics too
  if (!topics.length && ownQuestions.length) dictionaryKeywords(ownQuestions.join("\n")).forEach(add);

  return { topics, ownQuestions, roleTopics };
}

const lower = (text) => String(text || "").toLowerCase();

// Every place the portfolio has: jobs and projects, with their bullets
function portfolioPlaces(source) {
  const jobs = (source?.experiences || []).map((item) => ({
    id: `job:${item.id}`,
    kind: "job",
    name: `${item.title} at ${item.organization}`,
    // What a question may call it instead ("at Acme")
    alias: item.organization || "",
    skills: item.skills || [],
    points: [...(item.bullets || []), ...(item.projects || []).flatMap((project) => project.tasks || [])].filter(Boolean)
  }));
  const projects = (source?.projects || []).map((item) => ({
    id: `project:${item.id}`,
    kind: "project",
    name: item.title,
    skills: item.skills || [],
    points: [item.description, ...(item.bullets || [])].filter(Boolean)
  }));
  return [...projects, ...jobs].filter((place) => place.name);
}

// The places that show a skill, best first: [{ ...place, hits: [bullets] }]
function placesShowing(source, topic, places = portfolioPlaces(source)) {
  const name = String(topic || "");
  const short = name.replace(/^apache /i, "");
  const named = (text) => mentions(text, name) || (short !== name && mentions(text, short));
  return places
    .map((place) => ({ ...place, hits: place.points.filter(named), listed: place.skills.some((skill) => lower(skill) === lower(name) || lower(skill) === lower(short)) }))
    .filter((place) => place.hits.length || place.listed)
    .sort((a, b) => b.hits.length - a.hits.length || Number(b.listed) - Number(a.listed));
}

// True when the portfolio lists or shows the skill anywhere
function portfolioHas(source, skill) {
  const name = lower(skill);
  if ((source?.skills || []).some((item) => lower(item.name) === name || lower(item.name).replace(/^apache /, "") === name.replace(/^apache /, ""))) return true;
  return placesShowing(source, skill).length > 0;
}

module.exports = { readPrepInput, portfolioPlaces, placesShowing, portfolioHas, ROLE_TOPICS, MAX_TOPICS };
