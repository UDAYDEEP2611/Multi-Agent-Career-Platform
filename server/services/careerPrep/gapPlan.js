const { StateGraph, Annotation, START, END } = require("@langchain/langgraph");
const { groupFor } = require("../resume/skillGroups");
const { mentions } = require("../resume/atsRules");
const { evaluateJobMatch } = require("../match/jobMatchAgent");
const { resumeFrom } = require("../resume/coverLetter");
const { lookUp } = require("./research");
const { catalogFor, searchLinks } = require("./learningCatalog");
const { portfolioHas, portfolioPlaces } = require("./topics");

// The Skill Gap Plan: the skills a job asks for that the portfolio doesn't
// show, turned into a plan with courses, certifications and project ideas,
// and the progress made on it. The gaps come from a Resume Check (the Log
// Book), from comparing a job description with the portfolio, or are typed.
// A pipeline of agents (LangGraph):
//   Collector    the gaps, minus skills the portfolio already shows
//   Researcher   courses and certifications (the catalog, Microsoft Learn)
//                and popular example projects (GitHub), per skill, in parallel
//   Planner      a project idea per skill, tied to the person's own work
//                (the language model writes them when it's there)
//   Scheduler    steps in order, required skills first, by week at the
//                hours a week the person chose
// Shared with the demo.

const LIMITS = { skills: 8, skillName: 60, target: 150, jobDescription: 8000, minJobDescription: 50, hoursPerWeek: [1, 40] };
const SOURCES = ["check", "job", "skills"];
const STEP_KINDS = ["learn", "build", "certify", "show"];

const PLAN_PROMPT = [
  "You suggest one portfolio project per skill for a job seeker closing skill gaps.",
  "Input: target (the job), skills (skill, why the job needs it, examples: popular open-source projects),",
  "projects (the person's own projects and jobs, with their skills).",
  "- For each skill: a small project (10-20 hours) that proves it to an employer. Where it fits,",
  "  build on one of the person's own projects and name it.",
  "- title: up to 8 words. description: 1-2 sentences. steps: 3-5 short steps.",
  'Reply with JSON only: {"ideas": [{"skill": string, "title": string, "description": string, "steps": string[]}]}'
].join("\n");

const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();
const keyOf = (name) => clean(name).toLowerCase();

// { from, logId, applicationId, jobDescription, skills, target, hoursPerWeek, useAi } or { error }
function parsePlanRequest(body = {}) {
  const from = SOURCES.includes(body.from) ? body.from : "skills";
  const hours = Number(body.hoursPerWeek ?? 6);
  if (!Number.isInteger(hours) || hours < LIMITS.hoursPerWeek[0] || hours > LIMITS.hoursPerWeek[1]) return { error: `Hours a week must be a whole number from ${LIMITS.hoursPerWeek[0]} to ${LIMITS.hoursPerWeek[1]}.` };
  const request = { from, target: clean(body.target).slice(0, LIMITS.target), hoursPerWeek: hours, useAi: body.useAi !== false };
  if (from === "check") {
    if (typeof body.logId !== "string" || !body.logId) return { error: "Choose a Resume Check." };
    return { ...request, logId: body.logId };
  }
  if (from === "job") {
    const jobDescription = String(body.jobDescription || "").trim();
    if (jobDescription.length < LIMITS.minJobDescription) return { error: `Paste the job description (at least ${LIMITS.minJobDescription} characters).` };
    if (jobDescription.length > LIMITS.jobDescription) return { error: `The job description can be up to ${LIMITS.jobDescription.toLocaleString("en-US")} characters.` };
    return { ...request, jobDescription, applicationId: typeof body.applicationId === "string" ? body.applicationId : "" };
  }
  const list = (Array.isArray(body.skills) ? body.skills : String(body.skills || "").split(/,|\n/))
    .map((name) => clean(name).slice(0, LIMITS.skillName))
    .filter(Boolean)
    .filter((name, index, all) => all.findIndex((other) => keyOf(other) === keyOf(name)) === index);
  if (!list.length) return { error: "Type the skills you want to learn." };
  if (list.length > LIMITS.skills) return { error: `Plan up to ${LIMITS.skills} skills at a time.` };
  return { ...request, skills: list.map((name) => ({ name, importance: "required", why: "You chose it" })) };
}

// The skills a Resume Check found missing: [{ name, importance, why }]
// result: the Log Book entry's result; confirmations: the person's answers
function gapsFromCheck(result, confirmations = {}) {
  const said = new Map(Object.entries(confirmations || {}).map(([key, value]) => [keyOf(key), value]));
  const gaps = [];
  const add = (name, importance, why) => {
    const value = clean(name);
    if (!value || value.length > LIMITS.skillName || said.get(keyOf(value)) === "yes" || gaps.some((item) => keyOf(item.name) === keyOf(value))) return;
    gaps.push({ name: value, importance, why: clean(why).slice(0, 200) });
  };
  const categories = result?.match?.categories || {};
  for (const [key, category] of Object.entries(categories)) {
    const importance = key === "preferred" ? "preferred" : "required";
    for (const item of category?.items || []) {
      if (["years", "degree"].includes(item.kind) || item.duplicate) continue;
      const terms = (item.terms || []).filter((term) => !term.alternative && !term.alternativeLikely);
      const missing = terms.filter((term) => term.match === "missing" || term.match === "uncertain");
      // "Snowflake or Databricks": one of them is enough
      const either = /\bor\b|\//i.test(item.text || "") && terms.length > 1 && missing.length === terms.length;
      if (either) {
        add(missing[0].term, importance, `${item.text} (any one of them)`);
        continue;
      }
      missing.forEach((term) => add(term.term, importance, item.text));
    }
  }
  if (!gaps.length) {
    for (const item of result?.match?.keywords?.items || []) {
      if (!item.present && item.text.split(" ").length <= 3) add(item.text, item.importance === "preferred" ? "preferred" : "required", "A keyword in the job");
    }
  }
  return gaps.sort((a, b) => (a.importance === "required" ? 0 : 1) - (b.importance === "required" ? 0 : 1)).slice(0, LIMITS.skills);
}

// The job's skills the portfolio doesn't back up, by the Job Match agent.
// Skills only listed (not shown in any bullet) get a project step only.
async function gapsFromJob(source, jobDescription, { llm = null, signal } = {}) {
  const match = await evaluateJobMatch({ resume: resumeFrom(source, ""), jobDescription, llm, signal });
  return (match?.requirements || [])
    .filter((item) => item.kind === "skill" && ["missing", "partial"].includes(item.level))
    .sort((a, b) => (a.importance === "required" ? 0 : 1) - (b.importance === "required" ? 0 : 1) || (a.level === "missing" ? 0 : 1) - (b.level === "missing" ? 0 : 1))
    .slice(0, LIMITS.skills)
    .map((item) => ({ name: item.text, importance: item.importance === "preferred" ? "preferred" : "required", why: item.level === "partial" ? "Listed in your skills, but no job or project shows it" : "The job asks for it", proveOnly: item.level === "partial" }));
}

const DATA_TOOLS = /(kafka|spark|airflow|dbt|snowflake|databricks|etl|elt|bigquery|redshift|flink|glue|data pipeline|data warehous|hadoop|hive|delta lake|iceberg|fivetran|airbyte|event streaming)/i;
const DEPLOY_TOOLS = /(docker|kubernetes|k8s|terraform|ansible|helm|pulumi|aws|azure|gcp|google cloud|cloud|ci\/cd|jenkins|github actions|gitlab|argo|serverless|lambda|linux|nginx)/i;
const DATABASES = /(sql|postgres|mysql|mongodb|redis|dynamodb|cassandra|database|sqlite|cosmos|nosql|elasticsearch)/i;
const BI_TOOLS = /(power bi|tableau|looker|excel|data visualization|dashboard)/i;

// The project idea by rules: { title, description, steps }
function ruleIdea(skill, place) {
  const name = skill.name;
  // Built on one of their own projects (a job isn't something to redeploy)
  const own = place?.kind === "project" ? place.name : "";
  const group = groupFor(name);
  if (DATA_TOOLS.test(name)) {
    return { title: `A data pipeline with ${name}`, description: `Ingest a public dataset (for example NYC taxi trips or GitHub events), transform it with ${name}, load it into a database, and schedule it to run daily.`, steps: ["Pick a public dataset that updates often", `Ingest and transform it with ${name}`, "Load the result into a database and query it", "Schedule it, add data checks, and write the README with a diagram"] };
  }
  if (DEPLOY_TOOLS.test(name)) {
    return { title: `Deploy ${own || "a small app"} with ${name}`, description: `Take ${own || "a small web app you've built"} and run it with ${name}, so it can be rebuilt and deployed from the repository with one command.`, steps: [`Learn the ${name} basics on a sample app`, `Set ${name} up for ${own || "your app"}`, "Deploy it and check it's healthy", "Document the steps and the architecture in the README"] };
  }
  if (BI_TOOLS.test(name)) {
    return { title: `A ${name} dashboard on real data`, description: `Build a ${name} dashboard on a public dataset that answers 3-4 business questions, with a short write-up of the findings.`, steps: ["Choose a dataset and the questions it should answer", "Clean and model the data", `Build the dashboard in ${name}`, "Write up the findings with screenshots"] };
  }
  if (DATABASES.test(name)) {
    return { title: `Model and query data with ${name}`, description: `Design a schema in ${name} for ${own || "an app you know well"}, load sample data, and write the queries the app needs, with indexes for the slow ones.`, steps: ["Design the schema", "Load realistic sample data", "Write and time the main queries", "Add indexes and show the before and after timings"] };
  }
  const byGroup = {
    "Machine Learning": { title: `Train and evaluate a model with ${name}`, description: `Pick a public dataset (Kaggle), train a baseline and an improved model with ${name}, and report the metrics and what made the difference.`, steps: ["Pick a dataset and a metric", "Train a simple baseline", `Improve it with ${name}`, "Report the results and the trade-offs in the README"] },
    "Generative AI & Agentic AI": { title: `An assistant built with ${name}`, description: `Build an assistant with ${name} that answers questions over documents you choose${own ? ` (such as ${own}'s docs)` : ""}, with a small test set to measure its answers.`, steps: [`Set up ${name} with a model`, "Load a small document set", "Answer questions with sources", "Measure answer quality on 20 test questions"] },
    "RAG & Vector Search": { title: `Document search with ${name}`, description: `Index a set of documents with ${name} and build a search that finds answers by meaning, then compare it with keyword search.`, steps: ["Chunk and embed the documents", `Store and search them with ${name}`, "Compare with keyword search on test queries", "Show the results in the README"] },
    "MLOps, LLMOps, Evaluation & Responsible AI": { title: `Track and monitor a model with ${name}`, description: `Add ${name} to a model you've trained, so its runs, metrics and versions are tracked and its predictions are monitored.`, steps: ["Train or reuse a small model", `Add ${name} tracking`, "Serve the model and log predictions", "Show a dashboard or report of the runs"] },
    "Security & Compliance": { title: `Secure ${own || "a small app"} with ${name}`, description: `Apply ${name} to ${own || "a small web app"} and document the threats it addresses and how you tested it.`, steps: ["List the threats it should stop", `Add ${name}`, "Test that it works (and fails safely)", "Write up what changed"] }
  };
  return byGroup[group] || { title: `Build something real with ${name}`, description: `Build a small, complete project with ${name}${own ? `, or add it to ${own}` : ""}: one feature end to end, with tests and a README that explains your choices.`, steps: [`Work through the ${name} getting-started guide`, "Plan one feature end to end", "Build it with tests", "Publish it on GitHub with a README"] };
}

const State = Annotation.Root({
  request: Annotation(),
  source: Annotation(),
  gaps: Annotation(),
  skills: Annotation(),
  found: Annotation(),
  ideas: Annotation(),
  plan: Annotation(),
  aiUsed: Annotation({ reducer: (a, b) => a || b, default: () => false }),
  notes: Annotation({ reducer: (all, added) => all.concat(added), default: () => [] }),
  steps: Annotation({ reducer: (all, added) => all.concat(added), default: () => [] })
});

// Collector
function collect({ gaps, source }) {
  const shown = [];
  const skills = [];
  for (const gap of gaps) {
    if (!gap.proveOnly && portfolioHas(source, gap.name)) shown.push(gap.name);
    else skills.push(gap);
  }
  return {
    skills,
    notes: shown.length ? [`Your portfolio already shows ${shown.join(", ")}, so ${shown.length === 1 ? "it isn't" : "they aren't"} in the plan.`] : [],
    steps: [{ agent: "Collector", did: `${skills.length} skill${skills.length === 1 ? "" : "s"} to plan${shown.length ? `; ${shown.length} already on your profile` : ""}`, ms: 0 }]
  };
}

// Researcher
async function researchSkills({ skills }, config) {
  const { signal } = config.configurable;
  const started = Date.now();
  const answers = await Promise.all(skills.map(async (skill) => {
    const [learn, projects] = await Promise.all([lookUp("mslearn", skill.name, { signal }), lookUp("github", skill.name, { signal })]);
    return { skill: skill.name, learn, projects };
  }));
  const found = Object.fromEntries(answers.map((answer) => [keyOf(answer.skill), {
    courses: answer.learn.items.filter((item) => item.kind === "course" && mentions(`${item.title} ${item.snippet}`, answer.skill)).slice(0, 2),
    certs: answer.learn.items.filter((item) => item.kind === "certification" && mentions(`${item.title} ${item.snippet}`, answer.skill)).slice(0, 1),
    projects: answer.projects.items.slice(0, 3)
  }]));
  const failed = [...new Set(answers.flatMap((answer) => [answer.learn.failed, answer.projects.failed]).filter(Boolean))];
  const catalogued = skills.filter((skill) => catalogFor(skill.name)).length;
  const counts = Object.values(found).reduce((sum, entry) => ({ courses: sum.courses + entry.courses.length, certs: sum.certs + entry.certs.length, projects: sum.projects + entry.projects.length }), { courses: 0, certs: 0, projects: 0 });
  return {
    found,
    notes: failed.map((text) => `${text}, so its results are missing.`),
    steps: [{ agent: "Researcher", did: `${catalogued} skill${catalogued === 1 ? "" : "s"} in the learning catalog; Microsoft Learn ${counts.courses + counts.certs}, GitHub ${counts.projects}`, ms: Date.now() - started }]
  };
}

// The person's place that best fits a skill: same skill group, else their first project
function placeFor(skill, places) {
  const group = groupFor(skill.name);
  return places.find((place) => place.skills.some((name) => groupFor(name) === group)) || places.find((place) => place.kind === "project") || null;
}

// Planner
async function planProjects({ request, source, skills, found }, config) {
  const { llm, signal } = config.configurable;
  const started = Date.now();
  const places = portfolioPlaces(source);
  const ideas = Object.fromEntries(skills.map((skill) => [keyOf(skill.name), { ...ruleIdea(skill, placeFor(skill, places)), ai: false }]));
  let aiUsed = false;
  const notes = [];
  if (llm && skills.length) {
    try {
      const reply = await llm.invokeJson(PLAN_PROMPT, {
        target: request.target || "",
        skills: skills.map((skill) => ({ skill: skill.name, why: skill.why, examples: (found[keyOf(skill.name)]?.projects || []).map((item) => `${item.title}: ${item.snippet}`.slice(0, 160)) })),
        projects: places.slice(0, 6).map((place) => ({ name: place.name, skills: place.skills.slice(0, 8) }))
      }, signal);
      for (const item of Array.isArray(reply?.ideas) ? reply.ideas : []) {
        const skill = skills.find((entry) => keyOf(entry.name) === keyOf(item?.skill));
        const title = clean(item?.title).slice(0, 100);
        const description = clean(item?.description).slice(0, 500);
        const steps = (Array.isArray(item?.steps) ? item.steps : []).filter((step) => typeof step === "string" && step.trim()).map((step) => clean(step).slice(0, 200)).slice(0, 5);
        const short = skill?.name.replace(/^apache /i, "");
        if (!skill || title.length < 5 || description.length < 20 || steps.length < 2 || !(mentions(`${title} ${description}`, skill.name) || mentions(`${title} ${description}`, short))) continue;
        ideas[keyOf(skill.name)] = { title, description, steps, ai: true };
        aiUsed = true;
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      notes.push("Udovra didn't answer, so the project ideas come from templates.");
    }
  }
  const byAi = Object.values(ideas).filter((idea) => idea.ai).length;
  return { ideas, aiUsed, notes, steps: [{ agent: "Planner", did: `${skills.length} project idea${skills.length === 1 ? "" : "s"}${byAi ? ` (${byAi} by Udovra)` : ""}`, ms: Date.now() - started }] };
}

const PROJECT_HOURS = 15;

// Scheduler: the steps for each skill, in order, with the week each starts
function schedule({ request, skills, found, ideas }) {
  let hoursBefore = 0;
  const weekAt = (hours) => Math.floor(hours / request.hoursPerWeek) + 1;
  const planned = skills.map((skill, index) => {
    const id = `s${index + 1}`;
    const research = found[keyOf(skill.name)] || { courses: [], certs: [], projects: [] };
    const catalog = catalogFor(skill.name);
    const steps = [];
    const add = (step) => {
      steps.push({ id: `${id}-${steps.length + 1}`, done: false, doneAt: null, week: weekAt(hoursBefore), ...step });
      // Optional steps are extra: the schedule doesn't wait for them
      if (!step.optional) hoursBefore += step.hours;
    };

    if (!skill.proveOnly) {
      const courses = [...(catalog?.courses || []), ...research.courses.map((item) => ({ title: item.title, url: item.url, provider: "Microsoft Learn", hours: 6, free: true }))];
      const picked = (courses.length ? courses : searchLinks(skill.name)).slice(0, 2);
      picked.forEach((item, at) => add({ kind: "learn", title: item.title, detail: `${item.provider}${item.free ? " · free" : ""}${at > 0 ? " · optional" : ""}`, url: item.url, hours: item.hours, optional: at > 0 }));
    }

    const idea = ideas[keyOf(skill.name)];
    add({
      kind: "build",
      title: idea.title,
      detail: idea.description,
      tasks: idea.steps,
      examples: research.projects.map((item) => ({ title: item.title, url: item.url, note: item.snippet })),
      hours: PROJECT_HOURS,
      ai: idea.ai
    });

    const certification = catalog?.certs?.[0] || (research.certs[0] && { title: research.certs[0].title, url: research.certs[0].url, provider: "Microsoft", hours: 30 });
    if (certification) add({ kind: "certify", title: certification.title, detail: `${certification.provider} · paid exam · optional`, url: certification.url, hours: certification.hours, optional: true });

    add({ kind: "show", title: `Add ${skill.name} to your portfolio`, detail: "Add the project with a bullet that names the skill and the result, and add the skill on the Skills page.", hours: 1 });

    return { id, name: skill.name, importance: skill.importance, why: skill.why, group: groupFor(skill.name), proveOnly: Boolean(skill.proveOnly), steps };
  });
  const required = planned.reduce((sum, skill) => sum + skill.steps.filter((step) => !step.optional).reduce((total, step) => total + step.hours, 0), 0);
  return {
    plan: { skills: planned, hoursRequired: required, weeks: Math.max(1, Math.ceil(required / request.hoursPerWeek)) },
    steps: [{ agent: "Scheduler", did: `${planned.reduce((sum, skill) => sum + skill.steps.length, 0)} steps; about ${Math.max(1, Math.ceil(required / request.hoursPerWeek))} weeks at ${request.hoursPerWeek} hours a week (optional steps not counted)`, ms: 0 }]
  };
}

const gapGraph = new StateGraph(State)
  .addNode("collector", collect)
  .addNode("researcher", researchSkills)
  .addNode("planner", planProjects)
  .addNode("scheduler", schedule)
  .addEdge(START, "collector")
  .addConditionalEdges("collector", (state) => (state.skills.length ? "researcher" : END))
  .addEdge("researcher", "planner")
  .addEdge("planner", "scheduler")
  .addEdge("scheduler", END)
  .compile();

// gaps: [{ name, importance, why, proveOnly? }]
// { title, target, hoursPerWeek, skills, weeks, hoursRequired, steps, notes, aiUsed } or { error }
async function buildSkillPlan({ request, source, gaps, llm = null, signal }) {
  if (!gaps.length) return { error: "No missing skills were found, so there's nothing to plan. Type skills to plan them anyway." };
  const state = await gapGraph.invoke({ request, source, gaps }, { configurable: { llm, signal }, signal });
  if (!state.skills.length) return { error: `${state.notes[0] || "Your portfolio already shows these skills."} Type other skills to plan them.` };
  const names = state.plan.skills.map((skill) => skill.name);
  return {
    title: (request.target ? `${request.target}: ${names.slice(0, 3).join(", ")}` : names.slice(0, 4).join(", ")).slice(0, 150),
    target: request.target,
    hoursPerWeek: request.hoursPerWeek,
    skills: state.plan.skills,
    weeks: state.plan.weeks,
    hoursRequired: state.plan.hoursRequired,
    steps: state.steps,
    notes: state.notes,
    aiUsed: state.aiUsed
  };
}

// The plan's skills with one step marked done or not, or { error }
function setStepDone(skills, stepId, done, at = new Date()) {
  let found = false;
  const next = (skills || []).map((skill) => ({
    ...skill,
    steps: skill.steps.map((step) => {
      if (step.id !== stepId) return step;
      found = true;
      return { ...step, done: Boolean(done), doneAt: done ? new Date(at).toISOString() : null };
    })
  }));
  return found ? { skills: next } : { error: "That step isn't in this plan." };
}

// { done, total, percent, hoursDone, hoursTotal, skillsDone } (optional steps
// count when done, and aren't needed for 100%)
function planProgress(skills = []) {
  const all = skills.flatMap((skill) => skill.steps);
  const needed = all.filter((step) => !step.optional);
  const doneNeeded = needed.filter((step) => step.done);
  const skillsDone = skills.filter((skill) => skill.steps.filter((step) => !step.optional).every((step) => step.done)).length;
  return {
    done: all.filter((step) => step.done).length,
    total: all.length,
    percent: needed.length ? Math.round((doneNeeded.length / needed.length) * 100) : 0,
    hoursDone: all.filter((step) => step.done).reduce((sum, step) => sum + step.hours, 0),
    hoursTotal: needed.reduce((sum, step) => sum + step.hours, 0),
    skillsDone
  };
}

module.exports = { buildSkillPlan, parsePlanRequest, gapsFromCheck, gapsFromJob, setStepDone, planProgress, ruleIdea, gapGraph, LIMITS, STEP_KINDS, prompts: { PLAN_PROMPT } };
