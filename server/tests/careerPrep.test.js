const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "integration-test-secret-not-for-production";
// Nothing listens here, so the AI always counts as unavailable in tests
process.env.OLLAMA_BASE_URL = "http://127.0.0.1:9";
process.env.AI_PROXY_URL = "";
delete process.env.BRAVE_SEARCH_API_KEY;

const { readPrepInput, placesShowing } = require("../services/careerPrep/topics");
const { lookUp, questionsOnPage, clearResearchCache } = require("../services/careerPrep/research");
const { buildInterviewPrep, parsePrepRequest, asInterviewQuestion } = require("../services/careerPrep/interviewPrep");
const { ruleFeedback, reviewAnswer, withAttempt, practiceProgress, parseAnswer } = require("../services/careerPrep/practice");
const { buildSkillPlan, parsePlanRequest, gapsFromCheck, setStepDone, planProgress } = require("../services/careerPrep/gapPlan");
const { catalogFor } = require("../services/careerPrep/learningCatalog");
const { buildStudySet, parseStudyRequest } = require("../services/careerPrep/study");
const { askProfessor, parseAskRequest, checkedAnswer } = require("../services/careerPrep/tutor");
const { userDbName, runAsUser } = require("../utils/userDatabase");

// ---- The web, as the sources answer it ----
const SO_QUESTIONS = {
  kafka: [
    { title: "When to use RabbitMQ over Kafka?", link: "https://stackoverflow.com/questions/42151544/x", score: 577, tags: ["rabbitmq", "apache-kafka"] },
    { title: "Understanding Kafka Topics and Partitions", link: "https://stackoverflow.com/questions/38024514/x", score: 416, tags: ["apache-kafka"] },
    { title: "Kafka consumer error: connection refused", link: "https://stackoverflow.com/questions/1/x", score: 300, tags: ["apache-kafka"] }
  ],
  kubernetes: [
    { title: "Difference between ClusterIP, NodePort and LoadBalancer service types in Kubernetes?", link: "https://stackoverflow.com/questions/41509439/x", score: 900, tags: ["kubernetes"] }
  ],
  "kafka partitions keep order": [
    { title: "Understanding Kafka Topics and Partitions", link: "https://stackoverflow.com/questions/38024514/x", score: 416, tags: ["apache-kafka"] }
  ],
  "cap theorem": [
    { title: "What is the CAP theorem &amp; why does it matter?", link: "https://stackoverflow.com/questions/12346326/x", score: 200, tags: ["database"] }
  ]
};
const SO_ANSWERS = [
  { question_id: 42151544, score: 900, body: "<p>RabbitMQ is a general-purpose message broker. Kafka is a durable, replayable log built for high throughput.</p><pre>code</pre>" },
  { question_id: 38024514, score: 500, body: "<p>A topic is split into partitions. Each partition is an ordered log, and consumers in a group share the partitions.</p>" },
  { question_id: 12346326, score: 100, body: "<p>A distributed store can give at most two of consistency, availability and partition tolerance at once.</p>" }
];
const WIKI = {
  pulsar: [
    { index: 1, title: "Pulsar", extract: "A pulsar is a highly magnetized rotating neutron star that emits beams of electromagnetic radiation. They are observed from Earth." },
    { index: 2, title: "Apache Pulsar", extract: "Apache Pulsar is a distributed, open-source pub-sub messaging and streaming platform. It was first developed at Yahoo." }
  ],
  'intitle:"apache kafka"': [
    { index: 1, title: "Franz Kafka", extract: "Franz Kafka (3 July 1883 – 3 June 1924) was a German-language writer from Prague. His works fuse realism and the fantastic." },
    { index: 3, title: "Apache Kafka", extract: "Apache Kafka is a distributed event store and stream-processing platform. It is an open-source system developed by the Apache Software Foundation." }
  ],
  kubernetes: [{ index: 1, title: "Kubernetes", extract: "Kubernetes (), also known as K8s, is an open-source container orchestration system for automating software deployment. It was designed by Google." }]
};
const calls = [];
const realFetch = global.fetch;
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function fakeWeb(input, init) {
  const url = new URL(String(input));
  calls.push(url.href);
  const param = (name) => (url.searchParams.get(name) || "").toLowerCase();
  if (url.hostname === "api.stackexchange.com" && url.pathname.endsWith("/answers")) return reply({ items: SO_ANSWERS });
  if (url.hostname === "api.stackexchange.com") return reply({ items: SO_QUESTIONS[param("title") || param("q")] || [] });
  if (url.hostname === "en.wikipedia.org") {
    const pages = WIKI[param("gsrsearch")] || [];
    return reply({ query: { pages: Object.fromEntries(pages.map((page, index) => [String(index), page])) } });
  }
  if (url.hostname === "dev.to") return reply(param("tag") === "kafka" ? [{ title: "Kafka in production", url: "https://dev.to/a/kafka", description: "Lessons", positive_reactions_count: 40 }] : []);
  if (url.hostname === "api.github.com") return reply({ items: [{ full_name: "someone/kubernetes-demo", html_url: "https://github.com/someone/kubernetes-demo", description: "A demo app on Kubernetes", stargazers_count: 500 }] });
  if (url.hostname === "learn.microsoft.com") return reply({ results: [{ title: "Introduction to Kubernetes on Azure - Training", url: "https://learn.microsoft.com/en-us/training/paths/intro-to-kubernetes-on-azure/", description: "Learn Kubernetes basics" }] });
  return realFetch(input, init);
}

// A portfolio, as gatherResumeData gives it
const source = () => ({
  contact: { name: "Test User" },
  summary: "",
  experiences: [{ id: "e1", title: "Data Engineer", organization: "Acme", bullets: ["Streamed click events through Kafka into Postgres", "Cut nightly load time by 40% with Airflow"], skills: ["Airflow"], projects: [] }],
  educations: [],
  projects: [{ id: "p1", title: "Movie Recommender", description: "Recommendations with Python", bullets: ["Served it with FastAPI and Docker"], skills: ["Python", "Docker"] }],
  skills: [{ name: "Python" }, { name: "Docker" }, { name: "SQL" }]
});

const password = "a-long-test-password";
let mongoServer;
let app;
let agent;
let userId;

before(async () => {
  global.fetch = fakeWeb;
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  const createApp = require("../app");
  app = createApp({ sessionStore: new session.MemoryStore() });
  await request(app).post("/api/auth/register").send({ username: "prep_user", email: "prep_user@example.com", password, confirmPassword: password }).expect(201);
  agent = request.agent(app);
  await agent.post("/api/auth/login").send({ identifier: "prep_user", password }).expect(200);
  userId = (await agent.get("/api/auth/me").expect(200)).body.user.id;
  const job = await agent.post("/api/experiences").send({ jobTitle: "Data Engineer", organization: "Acme", startYear: 2021, currentlyWorking: true }).expect(201);
  await agent.post(`/api/experiences/${job.body.experience._id}/tasks`).send({ description: "Streamed click events through Kafka into Postgres, handling 2 million events a day" }).expect(201);
  await agent.post("/api/skills").send({ name: "Python" }).expect(201);
});

beforeEach(() => {
  clearResearchCache();
  calls.length = 0;
});

after(async () => {
  global.fetch = realFetch;
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

const raw = (collection) => mongoose.connection.client.db(userDbName(userId)).collection(collection).find({}).toArray();

test("the input is read as skills, questions, a pasted job, or a role", () => {
  const typed = readPrepInput({ input: "Kafka, Kubernetes and Terraform\nHow do I explain the CAP theorem?" });
  assert.deepEqual(typed.topics.slice(0, 3).map((name) => name.toLowerCase()), ["kafka", "kubernetes", "terraform"]);
  assert.deepEqual(typed.ownQuestions, ["How do I explain the CAP theorem?"]);

  const job = readPrepInput({ input: `Senior Data Engineer\nRequirements:\n${"- Build pipelines with Spark and Airflow\n".repeat(3)}- Python and SQL\nBenefits:\n- Health\n- 401k\n- Remote` });
  assert.ok(job.topics.includes("Spark") && job.topics.includes("Airflow"), "the job's skills");
  assert.ok(!job.topics.some((name) => /requirements|benefits|senior/i.test(name)), "not its headings");

  const role = readPrepInput({ input: "", role: "Data Engineer" });
  assert.ok(role.roleTopics && role.topics.includes("SQL"));
  assert.match(parsePrepRequest({ input: "" }).error, /skills or questions/);
  assert.equal(parsePrepRequest({ input: "", role: "Data Engineer" }).role, "Data Engineer");
});

test("Stack Overflow titles become interview questions; troubleshooting ones don't", () => {
  assert.equal(asInterviewQuestion("Understanding Kafka Topics and Partitions"), "How would you explain Kafka Topics and Partitions?");
  assert.equal(asInterviewQuestion("Difference between a process and a thread"), "What is the difference between a process and a thread?");
  assert.equal(asInterviewQuestion("How to scale a Kafka consumer"), "How would you scale a Kafka consumer?");
  assert.equal(asInterviewQuestion("Kafka vs RabbitMQ"), "When would you choose Kafka over RabbitMQ, and why?");
  assert.equal(asInterviewQuestion("Kafka consumer offsets"), null);
});

test("the research: real questions without the broken-setup ones, and the technology's page, not a namesake", async () => {
  const so = await lookUp("stackoverflow", "kafka");
  assert.deepEqual(so.items.map((item) => item.score), [577, 416], "the troubleshooting question is left out");
  const wiki = await lookUp("wikipedia", "kafka");
  assert.equal(wiki.items[0].title, "Apache Kafka", "a known namesake: the exact page");
  const pulsar = await lookUp("wikipedia", "pulsar");
  assert.equal(pulsar.items[0].title, "Apache Pulsar", "judged by the first sentence, not the search order");
  const k8s = await lookUp("wikipedia", "kubernetes");
  assert.match(k8s.items[0].snippet, /^Kubernetes, also known as K8s/, "empty pronunciation brackets go");
  assert.ok(calls.some((url) => url.includes("origin=*")), "Wikipedia allows the demo's browser to call it");

  const html = "<h2>1. What is a Kafka partition?</h2><li>Explain consumer groups in Kafka?</li><p>Why do we need Docker?</p><h3>Short?</h3>";
  assert.deepEqual(questionsOnPage(html, "Kafka"), ["What is a Kafka partition?", "Explain consumer groups in Kafka?"]);
});

test("Interview Prep pipeline: researched questions, the person's own work, gaps and their own questions", async () => {
  const request = parsePrepRequest({ input: "Kafka, Kubernetes\nHow do I explain the CAP theorem?", role: "Data Engineer", useAi: false });
  const prep = await buildInterviewPrep({ request, source: source() });
  assert.deepEqual(prep.steps.map((step) => step.agent), ["Planner", "Researcher", "Ranker", "Interviewer", "Answerer"]);
  assert.deepEqual(prep.topics, ["Kafka", "Kubernetes"]);

  const own = prep.questions.find((item) => item.kind === "own");
  assert.equal(own.question, "How do I explain the CAP theorem?");
  assert.match(own.answerPoints[0], /at most two of consistency/, "answered from the top-voted answer");
  assert.ok(calls.some((url) => /q=CAP%20theorem/.test(url)), "searched by its key words");

  const real = prep.questions.find((item) => item.question === "When to use RabbitMQ over Kafka?");
  assert.ok(real.real && /durable, replayable log/.test(real.answerPoints[0]), "the top answer, without its code");
  assert.equal(real.sources[0].source, "stackoverflow");
  const concept = prep.questions.find((item) => item.kind === "concept" && item.topic === "Kafka");
  assert.match(concept.answerPoints[0], /distributed event store/);
  const k8sConcept = prep.questions.find((item) => item.kind === "concept" && item.topic === "Kubernetes");
  assert.deepEqual(k8sConcept.answerPoints, ["Kubernetes, also known as K8s, is an open-source container orchestration system for automating software deployment."], "history (\"It was designed by Google\") is left out");

  const project = prep.questions.find((item) => item.kind === "project" && item.topic === "Kafka");
  assert.match(project.question, /Data Engineer at Acme/);
  assert.deepEqual(project.answerPoints, ["Streamed click events through Kafka into Postgres"]);
  const gap = prep.questions.find((item) => item.kind === "project" && item.topic === "Kubernetes");
  assert.ok(gap.gap && gap.answerPoints.some((point) => /Docker/.test(point)), "a gap, tied to a related skill they have");
  assert.equal(prep.questions.filter((item) => item.kind === "behavioral").length, 2);
  assert.equal(prep.questions.filter((item) => item.kind === "concept").length, 2, "one per topic: the role's words don't make them repeats");
  assert.equal(prep.questions.filter((item) => item.kind === "project").length, 2);
  assert.ok(new Set(prep.questions.map((item) => item.id)).size === prep.questions.length);
  assert.equal(prep.aiUsed, false);
});

test("the AI's extra questions are checked: real places only, no invented numbers", async () => {
  const llm = {
    invokeJson: async (system, payload) => {
      if (payload.topic === "Kafka") {
        return {
          questions: [
            { kind: "scenario", question: "How would you handle a consumer that falls behind in Kafka?", answerPoints: ["Check consumer lag", "Add partitions and consumers"] },
            { kind: "project", question: "At Data Engineer at Acme, how did you size the Kafka cluster?", answerPoints: ["You ran 12 brokers"] },
            { kind: "project", question: "Tell me about your Kafka work at Initech", answerPoints: ["Explain the pipeline"] },
            { kind: "scenario", question: "short?", answerPoints: ["x"] },
            { kind: "project", question: "At Acme, how did you keep the Kafka consumers from losing events?", answerPoints: ["Commit offsets after the write to Postgres"] },
            { kind: "technical", question: "When should you use RabbitMQ over Kafka?", answerPoints: ["Routing versus replay"] },
            { kind: "scenario", question: "During your time at Globex, how did you scale Kafka?", answerPoints: ["Explain the partitions"] }
          ]
        };
      }
      if (payload.question) return { answerPoints: ["Pick two of three in a partition", "It happened 99 times"], sourceIds: ["s1"] };
      return { questions: [] };
    }
  };
  const request = parsePrepRequest({ input: "Kafka\nHow do I explain the CAP theorem?", useAi: true });
  const prep = await buildInterviewPrep({ request, source: source(), llm });
  assert.ok(prep.aiUsed);
  const scenario = prep.questions.find((item) => item.question.startsWith("How would you handle a consumer"));
  assert.ok(scenario.ai && scenario.kind === "scenario");
  assert.ok(!prep.questions.some((item) => /size the Kafka cluster/.test(item.question)), "its only point invented a number about their work");
  const initech = prep.questions.find((item) => /Initech/.test(item.question));
  assert.equal(initech.kind, "scenario", "a place they don't have isn't about their work");
  assert.ok(!prep.questions.some((item) => item.question === "short?"));
  const acme = prep.questions.find((item) => /keep the Kafka consumers/.test(item.question));
  assert.equal(acme.kind, "project", "named by the employer alone, it's still about their work");
  assert.equal(acme.place, "Data Engineer at Acme");
  assert.ok(!prep.questions.some((item) => item.question === "When should you use RabbitMQ over Kafka?"), "a near-repeat of a real question");
  assert.ok(!prep.questions.some((item) => /Globex/.test(item.question)), "a made-up past at a company they never worked at");
  assert.match(prep.questions.find((item) => item.question === "When to use RabbitMQ over Kafka?").answerPoints[0], /durable, replayable log/, "real questions keep their top answer");
  assert.deepEqual(prep.questions.find((item) => item.kind === "own").answerPoints, ["Pick two of three in a partition"]);
});

test("practice: answers are scored on the points they cover, specifics, and the story", async () => {
  assert.match(parseAnswer({ answer: "hi" }).error, /answer first/);
  const question = { kind: "technical", topic: "Kafka", question: "What is a partition?", answerPoints: ["A topic is split into partitions, each an ordered log", "Consumers in a group share the partitions"] };
  const weak = ruleFeedback(question, "It is a part of something.");
  assert.equal(weak.score, 1);
  assert.ok(weak.improve.some((tip) => /very short/.test(tip)) && weak.improve.some((tip) => /Kafka by name/.test(tip)));
  const strong = ruleFeedback(question, "In Kafka a topic is split into partitions, and each partition is an ordered, append-only log stored on a broker. Consumers in the same consumer group share the partitions between them, so adding consumers up to the number of partitions scales reading. Ordering is only guaranteed within one partition, which is why I key messages by customer ID when order matters.");
  assert.ok(strong.score >= 4, `scored ${strong.score}`);
  assert.equal(strong.missed.length, 0);

  const story = { kind: "behavioral", topic: "Behavioral", question: "Hardest problem?", answerPoints: [] };
  const noResult = ruleFeedback(story, "At my last job the nightly pipeline kept failing. I rewrote the loader and moved it to Airflow so it retried by itself, and it was much more reliable afterwards for the whole team.");
  assert.ok(!noResult.improve.some((tip) => /Say what you did/.test(tip)));

  const feedback = await reviewAnswer({ question, answer: "A partition is an ordered log in Kafka", llm: { invokeJson: async () => ({ score: 4, strengths: ["Clear"], improve: ["Mention the 3 replicas you set up"] }) } });
  assert.equal(feedback.aiUsed, true);
  assert.deepEqual(feedback.improve, [], "the AI can't claim numbers that aren't there");
  let q = { ...question, attempts: [] };
  for (let index = 0; index < 4; index += 1) q = withAttempt(q, `answer ${index}`, { score: index + 1, strengths: [], improve: [], aiUsed: false });
  assert.equal(q.attempts.length, 3);
  assert.equal(q.attempts[0].answer, "answer 3");
  assert.deepEqual(practiceProgress([q, { ...question, attempts: [] }]), { practiced: 1, total: 2, average: 4 });
});

test("the missing skills come out of a Resume Check, one of an either-or, minus confirmed ones", () => {
  const result = { match: { categories: {
    required: { items: [
      { kind: "years", text: "5+ years", terms: [] },
      { kind: "qualification", text: "Experience with Apache Kafka, Kubernetes and Terraform", terms: [{ term: "Apache Kafka", match: "missing" }, { term: "Kubernetes", match: "missing" }, { term: "Terraform", match: "missing" }] },
      { kind: "qualification", text: "Strong Python", terms: [{ term: "Python", match: "direct" }] }
    ] },
    preferred: { items: [{ kind: "qualification", text: "Snowflake or Databricks preferred", terms: [{ term: "Snowflake", match: "missing" }, { term: "Databricks", match: "missing" }] }] }
  } } };
  const gaps = gapsFromCheck(result, { terraform: "yes" });
  assert.deepEqual(gaps.map((gap) => [gap.name, gap.importance]), [["Apache Kafka", "required"], ["Kubernetes", "required"], ["Snowflake", "preferred"]]);
  assert.match(gaps[2].why, /any one of them/);
});

test("Skill Gap Plan pipeline: courses, a project tied to their work, a certification, a schedule", async () => {
  assert.match(parsePlanRequest({ from: "skills", skills: "" }).error, /skills you want/);
  assert.match(parsePlanRequest({ from: "skills", skills: "a,b,c,d,e,f,g,h,i" }).error, /up to 8/);
  assert.match(parsePlanRequest({ from: "skills", skills: "Go", hoursPerWeek: 0 }).error, /Hours a week/);
  assert.match(parsePlanRequest({ from: "job", jobDescription: "short" }).error, /at least 50/);
  assert.ok(catalogFor("Apache Kafka") && catalogFor("k8s") && !catalogFor("Cobol"));

  const request = parsePlanRequest({ from: "skills", skills: "Kubernetes, Kafka, Cobol", hoursPerWeek: 10, target: "Data Engineer", useAi: false });
  const plan = await buildSkillPlan({ request, source: source(), gaps: request.skills });
  assert.deepEqual(plan.steps.map((step) => step.agent), ["Collector", "Researcher", "Planner", "Scheduler"]);
  assert.deepEqual(plan.skills.map((skill) => skill.name), ["Kubernetes", "Cobol"]);
  assert.match(plan.notes[0], /already shows Kafka/);

  const k8s = plan.skills[0];
  assert.deepEqual(k8s.steps.map((step) => step.kind), ["learn", "learn", "build", "certify", "show"]);
  assert.match(k8s.steps[0].url, /kubernetes\.io/);
  assert.equal(k8s.steps[2].title, "Deploy Movie Recommender with Kubernetes", "built on their own project");
  assert.equal(k8s.steps[2].examples[0].title, "someone/kubernetes-demo");
  assert.ok(k8s.steps[3].optional && /CKAD/.test(k8s.steps[3].title));
  const cobol = plan.skills[1];
  assert.match(cobol.steps[0].url, /coursera\.org\/search/, "an unknown skill gets search links, not made-up courses");
  // Optional steps don't push the schedule back
  const required = plan.skills.flatMap((skill) => skill.steps).filter((step) => !step.optional);
  assert.equal(plan.hoursRequired, required.reduce((sum, step) => sum + step.hours, 0));
  assert.equal(plan.weeks, Math.ceil(plan.hoursRequired / 10));
  assert.ok(Math.max(...plan.skills.flatMap((skill) => skill.steps).map((step) => step.week)) <= plan.weeks);

  const done = setStepDone(plan.skills, "s1-1", true, new Date("2026-01-02"));
  assert.equal(done.skills[0].steps[0].doneAt, "2026-01-02T00:00:00.000Z");
  assert.match(setStepDone(plan.skills, "nope", true).error, /isn't in this plan/);
  let skills = plan.skills;
  for (const step of skills[0].steps.filter((item) => !item.optional)) skills = setStepDone(skills, step.id, true).skills;
  const progress = planProgress(skills);
  assert.equal(progress.skillsDone, 1);
  assert.ok(progress.percent > 0 && progress.percent < 100);
});

test("the AI's project ideas must be about the skill", async () => {
  const llm = { invokeJson: async () => ({ ideas: [
    { skill: "Kubernetes", title: "Run Movie Recommender on Kubernetes", description: "Package Movie Recommender in containers and deploy it to a Kubernetes cluster with health checks.", steps: ["Write the manifests", "Deploy to kind", "Add probes"] },
    { skill: "Terraform", title: "A nice website", description: "Build a portfolio website with a contact form for visitors.", steps: ["Design", "Build"] }
  ] }) };
  const request = parsePlanRequest({ from: "skills", skills: "Kubernetes, Terraform", useAi: true });
  const plan = await buildSkillPlan({ request, source: source(), gaps: request.skills, llm });
  assert.equal(plan.skills[0].steps.find((step) => step.kind === "build").title, "Run Movie Recommender on Kubernetes");
  assert.notEqual(plan.skills[1].steps.find((step) => step.kind === "build").title, "A nice website");
  assert.ok(plan.aiUsed);
});

test("API: interview sets are built, practiced, kept encrypted, and only for their owner", async () => {
  const status = await agent.get("/api/career-prep/status").expect(200);
  assert.equal(status.body.sources.find((item) => item.id === "brave").on, false);
  assert.equal(status.body.sources.find((item) => item.id === "stackoverflow").on, true);
  await agent.post("/api/career-prep/interview").send({ input: "" }).expect(400);

  const created = await agent.post("/api/career-prep/interview").send({ input: "Kafka", role: "Data Engineer", useAi: false }).expect(201);
  const prep = created.body.prep;
  assert.equal(prep.title, "Data Engineer: Kafka");
  const project = prep.questions.find((item) => item.kind === "project");
  assert.match(project.answerPoints[0], /2 million events a day/, "from their own portfolio");

  const stored = (await raw("interview_preps"))[0];
  for (const field of ["title", "role", "input", "questions"]) assert.match(String(stored[field]), /^enc1:/, `${field} is encrypted`);
  assert.match(stored.topics[0], /^enc1:/);
  assert.ok(!JSON.stringify(stored).includes("RabbitMQ"));

  await agent.post(`/api/career-prep/interview/${prep._id}/answer`).send({ questionId: project.id, answer: "x" }).expect(400);
  await agent.post(`/api/career-prep/interview/${prep._id}/answer`).send({ questionId: "q999", answer: "A real answer here." }).expect(404);
  const answered = await agent.post(`/api/career-prep/interview/${prep._id}/answer`).send({ questionId: project.id, answer: "At Acme I streamed click events through Kafka into Postgres, about 2 million events a day. I chose Kafka so the events could be replayed, and the result was a pipeline that never lost data.", useAi: false }).expect(200);
  assert.ok(answered.body.feedback.score >= 3);
  assert.equal(answered.body.progress.practiced, 1);
  const list = await agent.get("/api/career-prep/interview").expect(200);
  assert.equal(list.body.preps[0].progress.practiced, 1);
  assert.equal((await agent.get(`/api/career-prep/interview/${prep._id}`).expect(200)).body.prep.questions.find((item) => item.id === project.id).attempts.length, 1);

  // Someone else can't see or delete it
  await request(app).post("/api/auth/register").send({ username: "other_prep", email: "other_prep@example.com", password, confirmPassword: password }).expect(201);
  const other = request.agent(app);
  await other.post("/api/auth/login").send({ identifier: "other_prep", password }).expect(200);
  await other.get(`/api/career-prep/interview/${prep._id}`).expect(404);
  await other.delete(`/api/career-prep/interview/${prep._id}`).expect(404);
  await agent.get("/api/career-prep/interview/not-an-id").expect(400);
  await agent.delete(`/api/career-prep/interview/${prep._id}`).expect(200);
  assert.equal((await agent.get("/api/career-prep/interview").expect(200)).body.preps.length, 0);
});

test("API: skill plans from typed skills, a Resume Check and a job, with progress ticked off", async () => {
  const typed = await agent.post("/api/career-prep/plans").send({ from: "skills", skills: ["Kubernetes"], hoursPerWeek: 5, useAi: false }).expect(201);
  const plan = typed.body.plan;
  assert.equal(plan.progress.percent, 0);
  const stored = (await raw("skill_plans"))[0];
  for (const field of ["title", "skills"]) assert.match(String(stored[field]), /^enc1:/, `${field} is encrypted`);

  const stepId = plan.skills[0].steps[0].id;
  await agent.patch(`/api/career-prep/plans/${plan._id}/steps/${stepId}`).send({ done: "yes" }).expect(400);
  await agent.patch(`/api/career-prep/plans/${plan._id}/steps/nope`).send({ done: true }).expect(404);
  const ticked = await agent.patch(`/api/career-prep/plans/${plan._id}/steps/${stepId}`).send({ done: true }).expect(200);
  assert.ok(ticked.body.plan.progress.percent > 0);
  assert.ok(ticked.body.plan.skills[0].steps[0].doneAt);
  assert.equal((await agent.get("/api/career-prep/plans").expect(200)).body.plans[0].progress.done, 1);

  // From a Resume Check in the Log Book
  const ResumeMatchLog = require("../models/ResumeMatchLog");
  const log = await runAsUser(userId, () => ResumeMatchLog.create({
    userId, fileName: "cv.txt", fileType: "text/plain", file: Buffer.from("cv"), jobDescription: "A job", jobTitle: "Platform Engineer", company: "Globex",
    result: { match: { categories: { required: { items: [{ kind: "qualification", text: "Terraform and Kubernetes", terms: [{ term: "Terraform", match: "missing" }, { term: "Kubernetes", match: "missing" }] }] } } } }
  }));
  const gaps = await agent.get("/api/career-prep/gaps").expect(200);
  assert.deepEqual(gaps.body.checks[0].skills, ["Terraform", "Kubernetes"]);
  const fromCheck = await agent.post("/api/career-prep/plans").send({ from: "check", logId: String(log._id), useAi: false }).expect(201);
  assert.equal(fromCheck.body.plan.target, "Platform Engineer at Globex");
  assert.deepEqual(fromCheck.body.plan.skills.map((skill) => skill.name), ["Terraform", "Kubernetes"]);
  await agent.post("/api/career-prep/plans").send({ from: "check", logId: new mongoose.Types.ObjectId().toString() }).expect(404);

  // From a job description: compared with the portfolio
  const fromJob = await agent.post("/api/career-prep/plans").send({ from: "job", jobDescription: "Data Engineer. Requirements: Python, Kafka and Snowflake experience. You will build pipelines.", useAi: false }).expect(201);
  const names = fromJob.body.plan.skills.map((skill) => skill.name);
  assert.ok(names.includes("Snowflake"), names.join(","));
  assert.ok(!names.includes("Kafka"), "their portfolio shows Kafka");

  // Plans made from a Job Tracker card name it
  const card = await agent.post("/api/applications").send({ company: "Initech", role: "Analytics Engineer", jobDescription: "We need dbt and Snowflake experience for our analytics platform, plus SQL." }).expect(201);
  const fromCard = await agent.post("/api/career-prep/plans").send({ from: "job", applicationId: card.body.application._id, useAi: false }).expect(201);
  assert.equal(fromCard.body.plan.target, "Analytics Engineer at Initech");
  assert.equal(fromCard.body.plan.applicationId, card.body.application._id);

  await agent.delete(`/api/career-prep/plans/${plan._id}`).expect(200);
  await agent.get(`/api/career-prep/plans/${plan._id}`).expect(404);
});

// ---- Study Questions and Ask a Professor ----

const LONG_ANSWER = Array.from({ length: 6 }, (_, index) => `Point ${index + 1}: a partition is an ordered, append-only log, and each record gets the next offset in it, so consumers read records in the order they were written [1]. `).join("");

test("Study Questions: real questions with their answers, model answers by level, basics first, no repeats", async () => {
  assert.ok(parseStudyRequest({ subject: "" }).error);
  assert.equal(parseStudyRequest({ subject: "Kafka?", level: "nope" }).level, "all");

  const plain = await buildStudySet({ request: parseStudyRequest({ subject: "Kafka" }) });
  assert.equal(plain.title, "Kafka study questions");
  assert.equal(plain.questions[0].question, "What is Kafka?", "what it is comes first, from the encyclopedia");
  const real = plain.questions.filter((item) => item.real);
  assert.ok(real.length >= 2 && real.every((item) => item.answer.length > 20 && item.sources[0].source === "stackoverflow"));
  assert.ok(!plain.questions.some((item) => /connection refused/.test(item.question)), "no broken-setup questions");
  assert.ok(!plain.questions.some((item) => /^Define Kafka/.test(item.question)), "no second 'what is it'");
  const order = ["basics", "intermediate", "advanced", "real"];
  const levels = plain.questions.map((item) => order.indexOf(item.level));
  assert.deepEqual(levels, [...levels].sort((a, b) => a - b), "basics first, real-world last");
  assert.deepEqual(plain.questions.map((item) => item.id), plain.questions.map((_, index) => `q${index + 1}`));

  const asked = [];
  const llm = {
    async invokeJson(system, payload) {
      asked.push(payload.level);
      if (payload.level === "advanced") throw new Error("model down");
      return { questions: [
        payload.level === "basics"
          ? { question: "What does a Kafka broker do?", answer: "A broker is a Kafka server: it stores partitions of topics on disk and serves producers and consumers.", answerPoints: ["Stores partitions", "Serves clients"] }
          : { question: "How does Kafka replicate partitions across brokers?", answer: "Each partition has a leader and followers that copy its log; a write is committed once the in-sync replicas have it.", answerPoints: ["Leader and followers", "In-sync replicas"] },
        { question: "When to use RabbitMQ over Kafka?", answer: "A repeat of a real question that is already in the set, so it should be dropped by the check.", answerPoints: [] },
        { question: "What is a good pizza topping?", answer: "This has nothing to do with the subject at all and should be dropped by the check.", answerPoints: [] },
        { question: "Too short?", answer: "No." }
      ] };
    }
  };
  const withAi = await buildStudySet({ request: parseStudyRequest({ subject: "Kafka" }), llm });
  assert.deepEqual(asked.sort(), ["advanced", "basics", "intermediate"]);
  const ai = withAi.questions.filter((item) => item.ai);
  assert.equal(ai.length, 2, "one good question each for basics and intermediate");
  assert.ok(ai.every((item) => /broker/.test(item.question) && item.answer && item.answerPoints.length === 2));
  assert.equal(withAi.questions.filter((item) => /RabbitMQ over Kafka/.test(item.question)).length, 1);
  assert.ok(withAi.aiUsed);
  assert.match(withAi.notes.join(" "), /advanced/);

  const basics = await buildStudySet({ request: parseStudyRequest({ subject: "Kafka", level: "basics" }) });
  assert.ok(basics.questions.every((item) => ["basics", "real"].includes(item.level)));
  assert.match(basics.title, /\(basics\)/);
});

test("Ask a Professor: researched sources, a thorough answer with real citations, sent back once when short", async () => {
  assert.ok(parseAskRequest({ question: "hi" }).error);
  const request = parseAskRequest({ question: "How do Kafka partitions keep order?", subject: "Kafka", earlier: [{ question: "a", answer: "b" }, { question: "c", answer: "d" }, { question: "e", answer: "f" }] });
  assert.equal(request.earlier.length, 2, "only the last two turns go to the model");

  const plain = await askProfessor({ request });
  assert.equal(plain.subject, "Kafka");
  assert.equal(plain.aiUsed, false);
  assert.ok(plain.sources.some((item) => item.source === "stackoverflow" && item.cited));
  assert.match(plain.answer, /\[\d\]/, "quotes the sources with their numbers");

  const payloads = [];
  const llm = {
    async invokeJson(system, payload) {
      payloads.push(payload);
      if (payloads.length === 1) return { answer: "Partitions are ordered logs, so order holds within one [1].", keyPoints: ["Ordered per partition"], sourceIds: ["1"] };
      return { answer: "Order holds within one partition, not across a topic [1].", howItWorks: `${LONG_ANSWER} A made-up citation [9] goes.`, example: "With three partitions keyed by user id, each user's events stay in order on their own partition.", pitfalls: "Retries with several requests in flight can reorder writes unless the producer is idempotent.", keyPoints: ["Order holds within a partition", "Not across partitions"], followUps: ["How do keys pick a partition?"], sourceIds: ["1", "42"] };
    }
  };
  const taught = await askProfessor({ request, llm });
  assert.equal(payloads.length, 2, "the short answer went back once");
  assert.match(payloads[1].problem, /words/);
  assert.equal(payloads[0].earlier.length, 2);
  assert.ok(taught.aiUsed);
  assert.ok(!/\[9\]/.test(taught.answer), "citations to sources that don't exist come out");
  assert.ok(taught.answer.includes("\n\n"), "a long block is split into paragraphs");
  assert.deepEqual(taught.sections.map((part) => part.title), ["", "How it works", "Example", "Mistakes and trade-offs"], "empty parts are left out");
  assert.deepEqual(taught.sources.filter((item) => item.cited).map((item) => item.id), ["1"]);
  assert.deepEqual(taught.followUps, ["How do keys pick a partition?"]);
  assert.equal(checkedAnswer({ answer: "Too short." }, []), null);
  assert.equal(checkedAnswer({ howItWorks: "A long explanation without the direct answer comes first is not accepted here." }, []), null);
});

test("API: study sets are kept apart from interview sets; the professor answers without keeping anything", async () => {
  await agent.post("/api/career-prep/study").send({ subject: "" }).expect(400);
  const created = await agent.post("/api/career-prep/study").send({ subject: "Kafka", useAi: false }).expect(201);
  assert.equal(created.body.prep.mode, "study");
  assert.ok(created.body.prep.questions.length >= 5);
  assert.ok(created.body.prep.questions.some((item) => item.answer));

  const studyList = await agent.get("/api/career-prep/interview?mode=study").expect(200);
  assert.deepEqual(studyList.body.preps.map((item) => item._id), [created.body.prep._id]);
  assert.equal(studyList.body.preps[0].count, created.body.prep.questions.length);
  const interviewList = await agent.get("/api/career-prep/interview").expect(200);
  assert.ok(!interviewList.body.preps.some((item) => item._id === created.body.prep._id));

  const stored = (await raw("interview_preps")).find((item) => String(item._id) === created.body.prep._id);
  assert.equal(stored.mode, "study");
  assert.match(String(stored.questions), /^enc1:/);

  // Practice works on a study question too
  const question = created.body.prep.questions[0];
  await agent.post(`/api/career-prep/interview/${created.body.prep._id}/answer`).send({ questionId: question.id, answer: "Kafka is a distributed event log that stores streams of records in partitions.", useAi: false }).expect(200);

  await agent.post("/api/career-prep/ask").send({ question: "" }).expect(400);
  const before = (await raw("interview_preps")).length;
  const asked = await agent.post("/api/career-prep/ask").send({ question: "How do Kafka partitions keep order?", subject: "Kafka", useAi: false }).expect(200);
  assert.equal(asked.body.reply.subject, "Kafka");
  assert.ok(asked.body.reply.answer.length > 40);
  assert.equal((await raw("interview_preps")).length, before, "questions to the professor aren't stored");
  await agent.delete(`/api/career-prep/interview/${created.body.prep._id}`).expect(200);
});
