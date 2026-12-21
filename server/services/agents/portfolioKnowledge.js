const crypto = require("node:crypto");
const { Document } = require("@langchain/core/documents");
const { makeEmbedder, cosine } = require("./embeddings");
const { chunkText } = require("./chunking");

// What the agents know about a user's portfolio, in two forms:
//
// RAG: the portfolio cut into small documents (one per job, school,
// project…), plus the documents the user uploaded on the Knowledge page
// (services/knowledge/ingest.js). Anything long is split into overlapping
// chunks, each headed with what it belongs to (chunking.js). Found by hybrid
// search: BM25 keyword ranking, plus vector similarity when an embedding
// model is available (embeddings.js), merged by reciprocal rank fusion;
// one result per source, its best chunk.
//
// GraphRAG: the same portfolio as a knowledge graph. Nodes are the person,
// jobs, organizations, schools, degrees, projects, skills, certifications…;
// edges say how they connect (WORKED_AT, USED_SKILL, STUDIED_AT…). A
// question is answered from the neighbourhood of the entities it mentions,
// so "Which projects used LangGraph?" follows LangGraph's edges instead of
// hoping the right text chunk ranks first. The data entry agent also uses
// the graph to spot entries the user already has.

const dateText = (date) => (date ? [date.month ? String(date.month).padStart(2, "0") : "", date.year].filter(Boolean).join("/") : "");
const range = (item) => [dateText(item.start), item.current ? "present" : dateText(item.end)].filter(Boolean).join(" – ");
const norm = (text) => String(text || "").toLowerCase().replace(/[^a-z0-9+#.]+/g, " ").trim();

// ---- Documents -------------------------------------------------------------

const CHUNK_SIZE = 800;
const CHUNK_OVERLAP = 120;

// options.chunk: false keeps every entry whole (to compare, in eval/retrieval.js)
function documentsOf(source, { chunk = true } = {}) {
  const docs = [];
  const add = (id, section, title, lines, link) => {
    const body = lines.filter(Boolean).join("\n");
    const whole = [title, body].filter(Boolean).join("\n");
    if (!chunk || whole.length <= CHUNK_SIZE) {
      docs.push(new Document({ pageContent: whole, metadata: { id, section, title, link } }));
      return;
    }
    for (const piece of chunkText(body, { size: CHUNK_SIZE, overlap: CHUNK_OVERLAP, heading: title })) {
      docs.push(new Document({ pageContent: piece.text, metadata: { id, section, title, link, chunk: piece.n } }));
    }
  };

  if (source.summary) add("summary", "about", "About me", [source.summary], "/dashboard/summary");
  for (const job of source.experiences || []) {
    add(`experience:${job.id}`, "experience", `${job.title} at ${job.organization}`, [
      range(job), job.location, job.summary, ...job.bullets, job.skills.length ? `Skills: ${job.skills.join(", ")}` : "",
      ...(job.projects || []).map((project) => `Project: ${project.title}. ${project.description}`)
    ], "/dashboard/experience");
  }
  for (const school of source.educations || []) {
    add(`education:${school.id}`, "education", [school.degree, school.fieldOfStudy && `in ${school.fieldOfStudy}`, `at ${school.institution}`].filter(Boolean).join(" "), [
      range(school), school.grade && `Grade: ${school.grade}`, school.description, ...school.bullets,
      school.courses.length ? `Courses: ${school.courses.join(", ")}` : ""
    ], "/dashboard/education");
  }
  for (const project of source.projects || []) {
    add(`project:${project.id}`, "projects", project.title, [
      project.source, range(project), project.description, ...project.bullets,
      project.skills.length ? `Skills: ${project.skills.join(", ")}` : ""
    ], "/dashboard/projects");
  }
  if (source.skills?.length) {
    const key = source.skills.filter((skill) => skill.isImportant).map((skill) => skill.name);
    add("skills", "skills", "Skills", [
      key.length ? `Key skills: ${key.join(", ")}` : "",
      `All skills: ${source.skills.map((skill) => skill.name).join(", ")}`
    ], "/dashboard/skills");
  }
  const extras = [
    ["certifications", "Certification"], ["achievements", "Achievement"], ["volunteering", "Volunteering"],
    ["publications", "Publication"], ["patents", "Patent"], ["interests", "Interest"]
  ];
  for (const [key, label] of extras) {
    for (const item of source[key] || []) {
      add(`${key}:${item.id}`, key, `${label}: ${item.title}`, [item.subtitle, dateText(item.date) || range(item), item.description, item.detail], `/dashboard/${key}`);
    }
  }
  // Uploaded documents come already chunked, with their vectors when the
  // embedding model was running at upload
  for (const item of source.documents || []) {
    for (const piece of item.chunks || []) {
      docs.push(new Document({
        pageContent: piece.text,
        metadata: { id: `document:${item.id}`, section: "documents", title: item.title, link: "/dashboard/knowledge", chunk: piece.n, vector: piece.vector || null, vectorModel: item.embeddingModel || "" }
      }));
    }
  }
  return docs;
}

// ---- BM25 ------------------------------------------------------------------

const STOP = new Set("a an and are as at be by did do does for from has have how i in is it my of on or that the this to was what when where which who with you your me".split(" "));
// A light suffix stemmer, so "internship" finds "Intern" and "published"
// finds "publish". Short words and tech names (c++, node.js) are left alone.
function stem(word) {
  if (word.length < 5 || /[^a-z]/.test(word)) return word;
  for (const [suffix, keep] of [["ships", 5], ["ship", 4], ["ations", 6], ["ation", 5], ["ments", 5], ["ment", 4], ["ings", 4], ["ing", 3], ["ies", 3], ["ers", 3], ["ed", 2], ["es", 2], ["er", 2], ["s", 1]]) {
    if (word.endsWith(suffix) && word.length - keep >= 4) return suffix === "ies" ? `${word.slice(0, -3)}y` : word.slice(0, -keep);
  }
  return word;
}
const tokens = (text) => norm(text).split(" ").filter((word) => word && !STOP.has(word)).map(stem);

function bm25Index(docs) {
  const docTokens = docs.map((doc) => tokens(doc.pageContent));
  const avg = docTokens.reduce((sum, list) => sum + list.length, 0) / Math.max(1, docTokens.length);
  const df = new Map();
  for (const list of docTokens) for (const word of new Set(list)) df.set(word, (df.get(word) || 0) + 1);

  return (query, k = 5) => {
    const terms = tokens(query);
    const scored = docTokens.map((list, index) => {
      let score = 0;
      for (const term of terms) {
        const tf = list.filter((word) => word === term).length;
        if (!tf) continue;
        const idf = Math.log(1 + (docs.length - df.get(term) + 0.5) / (df.get(term) + 0.5));
        score += idf * ((tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (list.length / avg))));
      }
      return { index, score };
    });
    return scored.filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, k).map((item) => item.index);
  };
}

// ---- Knowledge graph -------------------------------------------------------

function graphOf(source) {
  const nodes = new Map();
  const edges = [];
  const node = (type, label, extra = {}) => {
    const id = `${type}:${norm(label)}`;
    if (!nodes.has(id)) nodes.set(id, { id, type, label, ...extra });
    return id;
  };
  const link = (from, rel, to) => edges.push({ from, rel, to });
  const me = node("person", source.contact?.name || "Me");

  for (const job of source.experiences || []) {
    const role = node("job", `${job.title} at ${job.organization}`, { section: "experience", recordId: job.id, title: job.title, organization: job.organization, when: range(job) });
    link(me, "HELD", role);
    link(role, "AT", node("organization", job.organization));
    link(role, "TITLE", node("title", job.title));
    for (const skill of job.skills) link(role, "USED_SKILL", node("skill", skill));
    for (const project of job.projects || []) link(role, "INCLUDED_PROJECT", node("project", project.title));
  }
  for (const school of source.educations || []) {
    const study = node("education", `${school.degree} at ${school.institution}`, { section: "education", recordId: school.id, institution: school.institution, degree: school.degree, fieldOfStudy: school.fieldOfStudy || "", when: range(school) });
    link(me, "STUDIED", study);
    link(study, "AT", node("school", school.institution));
    if (school.degree) link(study, "DEGREE", node("degree", school.degree));
    if (school.fieldOfStudy) link(study, "FIELD", node("field", school.fieldOfStudy));
    for (const course of school.courses) link(study, "TOOK_COURSE", node("course", course));
  }
  for (const project of source.projects || []) {
    const id = node("project", project.title, { section: "projects", recordId: project.id, when: range(project) });
    link(me, "BUILT", id);
    for (const skill of project.skills) link(id, "USED_SKILL", node("skill", skill));
  }
  for (const skill of source.skills || []) link(me, skill.isImportant ? "KEY_SKILL" : "HAS_SKILL", node("skill", skill.name));
  for (const item of source.certifications || []) {
    const id = node("certification", item.title, { section: "certifications", recordId: item.id });
    link(me, "CERTIFIED", id);
    if (item.subtitle) link(id, "ISSUED_BY", node("organization", item.subtitle));
  }
  for (const [key, type, rel] of [["achievements", "achievement", "ACHIEVED"], ["volunteering", "volunteering", "VOLUNTEERED"],
    ["publications", "publication", "PUBLISHED"], ["patents", "patent", "INVENTED"], ["interests", "interest", "INTERESTED_IN"]]) {
    for (const item of source[key] || []) link(me, rel, node(type, item.title, { section: key, recordId: item.id }));
  }
  return { nodes, edges };
}

// Nodes the question names (whole-label match), then everything within two
// hops of them, as readable facts
function graphFacts({ nodes, edges }, question, limit = 30) {
  const text = ` ${norm(question)} `;
  const seeds = [...nodes.values()].filter((item) => item.type !== "person" && norm(item.label).length > 1 && text.includes(` ${norm(item.label)} `));
  if (!seeds.length) return { seeds: [], facts: [] };

  // How many hops each node is from what the question names
  const hops = new Map(seeds.map((item) => [item.id, 0]));
  for (let hop = 0; hop < 2; hop += 1) {
    const reached = [...hops.keys()];
    for (const edge of edges) {
      if (reached.includes(edge.from) && nodes.get(edge.from).type !== "person" && !hops.has(edge.to)) hops.set(edge.to, hop + 1);
      if (reached.includes(edge.to) && !hops.has(edge.from)) hops.set(edge.from, hop + 1);
    }
  }
  // Facts about the named things first: "PayPal" lists the PayPal job's
  // facts before another job that shares a skill with it
  const facts = edges
    .filter((edge) => hops.has(edge.from) && hops.has(edge.to))
    .map((edge) => ({ fact: `${nodes.get(edge.from).label} —${edge.rel}→ ${nodes.get(edge.to).label}`, near: Math.min(hops.get(edge.from), hops.get(edge.to)), far: Math.max(hops.get(edge.from), hops.get(edge.to)) }))
    .sort((a, b) => (a.near - b.near) || (a.far - b.far))
    .map((item) => item.fact);
  return { seeds: seeds.map((item) => item.label), facts: [...new Set(facts)].slice(0, limit) };
}

// A degree's level, however it's written: "MS", "M.Sc.", "Master of Science" -> "master"
const DEGREE_LEVELS = [
  ["doctorate", /^(?:ph\.?\s?d|doctor|d\.?\s?phil)/],
  ["master", /^(?:m\.?\s?s\.?c?\b|m\.?\s?tech|m\.?\s?eng|m\.?\s?a\b|mba|master)/],
  ["bachelor", /^(?:b\.?\s?s\.?c?\b|b\.?\s?tech|b\.?\s?e\b|b\.?\s?a\b|bachelor)/],
  ["associate", /^(?:a\.?\s?s\b|a\.?\s?a\b|associate)/]
];
const degreeLevel = (degree) => DEGREE_LEVELS.find(([, pattern]) => pattern.test(String(degree || "").trim().toLowerCase()))?.[0] || "";

// An existing record that looks like the same entry, or null
function findExisting({ nodes }, section, data) {
  if (section === "skills" && data.name) {
    const skill = nodes.get(`skill:${norm(data.name)}`);
    return skill ? { ...skill, label: skill.label, section: "skills" } : null;
  }
  if (section === "profile" || section === "summary") return null;
  // "M.S." and "MS" are the same degree
  const flat = (text) => norm(text).replace(/[^a-z0-9+#]/g, "");
  const same = (a, b) => a && b && (flat(a) === flat(b) || flat(a).includes(flat(b)) || flat(b).includes(flat(a)));
  // So are "MS" and "Master of Science", unless they're in different fields
  const sameDegree = (item) => !data.degree || same(item.degree, data.degree) ||
    (degreeLevel(item.degree) && degreeLevel(item.degree) === degreeLevel(data.degree) && (!item.fieldOfStudy || !data.fieldOfStudy || same(item.fieldOfStudy, data.fieldOfStudy)));
  for (const item of nodes.values()) {
    if (item.section !== section) continue;
    if (section === "education" && same(item.institution, data.institution) && sameDegree(item)) return item;
    if (section === "experience" && same(item.organization, data.organization) && (!data.jobTitle || same(item.title, data.jobTitle))) return item;
    const key = data.title || data.name;
    if (!["education", "experience"].includes(section) && key && same(item.label, key)) return item;
  }
  return null;
}

// ---- The index -------------------------------------------------------------

const SECTION_HINTS = {
  education: /\b(stud(?:y|ied|ying)|school|college|universit\w*|degree|graduat\w*|gpa|major)\b/i,
  experience: /\b(work(?:ed|ing)?|jobs?|compan\w*|employ\w*|role|career|positions?)\b/i,
  projects: /\b(projects?|built|build|made)\b/i,
  skills: /\b(skills?|technolog\w*|tools?|languages?|stack)\b/i,
  certifications: /\b(certif\w*|credentials?)\b/i,
  about: /\b(summary|about me|who am i|bio)\b/i,
  documents: /\b(documents?|files?|uploads?|uploaded|notes?|pdfs?)\b/i,
  publications: /\b(publish\w*|papers?|journals?|articles?)\b/i,
  achievements: /\b(awards?|won|honou?rs?|prizes?)\b/i,
  volunteering: /\b(volunteer\w*|mentor\w*|non-?profit)\b/i
};

const cache = new Map(); // userId -> { key, index }

// options: { chunk, hints, embeddings } turn parts off, to compare them
async function buildIndex(source, { chunk = true, hints = true, embeddings = true } = {}) {
  const docs = documentsOf(source, { chunk });
  const graph = graphOf(source);
  const bm25 = bm25Index(docs);
  let vectors = null;
  let embedder = null;

  try {
    embedder = docs.length && embeddings ? await makeEmbedder() : null;
    if (embedder) {
      // Stored vectors from the same model are reused; the rest are embedded now
      const reuse = (doc) => doc.metadata.vector && doc.metadata.vectorModel === embedder.modelName;
      const missing = docs.filter((doc) => !reuse(doc));
      const fresh = missing.length ? await embedder.embedDocuments(missing.map((doc) => doc.pageContent)) : [];
      const byDoc = new Map(missing.map((doc, index) => [doc, fresh[index]]));
      vectors = docs.map((doc) => (reuse(doc) ? doc.metadata.vector : byDoc.get(doc)));
    }
  } catch {
    embedder = null;
    vectors = null;
  }

  // Hybrid search: BM25 and vector ranks merged by reciprocal rank fusion,
  // plus the documents of any section the question is about ("Where did I
  // study?" is about education even though no document says "study")
  async function search(query, k = 5) {
    const rankings = [bm25(query, 20)];
    const hinted = hints ? Object.entries(SECTION_HINTS).filter(([, pattern]) => pattern.test(query)).map(([section]) => section) : [];
    if (hinted.length) rankings.push(docs.map((doc, index) => (hinted.includes(doc.metadata.section) ? index : -1)).filter((index) => index >= 0));
    if (embedder && vectors) {
      try {
        const queryVector = await embedder.embedQuery(query);
        rankings.push(vectors.map((vector, index) => ({ index, score: cosine(queryVector, vector) }))
          .sort((a, b) => b.score - a.score).slice(0, 20).map((item) => item.index));
      } catch {
        // keyword ranking alone
      }
    }
    const fused = new Map();
    for (const ranking of rankings) ranking.forEach((index, rank) => fused.set(index, (fused.get(index) || 0) + 1 / (60 + rank)));
    // One result per source: its best-ranked chunk
    const seen = new Set();
    const results = [];
    for (const [index] of [...fused.entries()].sort((a, b) => b[1] - a[1])) {
      const doc = docs[index];
      if (seen.has(doc.metadata.id)) continue;
      seen.add(doc.metadata.id);
      results.push(doc);
      if (results.length >= k) break;
    }
    return results;
  }

  const chunked = docs.filter((doc) => doc.metadata.chunk !== undefined).length;
  const mode = vectors ? `hybrid (BM25 + ${embedder.modelName} embeddings)` : "keyword (BM25)";
  return { docs, graph, search, mode, stats: { chunks: docs.length, chunked, sources: new Set(docs.map((doc) => doc.metadata.id)).size } };
}

// The user's index, rebuilt only when their portfolio changes
async function knowledgeFor(userId, source) {
  const key = crypto.createHash("sha1").update(JSON.stringify(source)).digest("hex");
  const hit = cache.get(String(userId));
  if (hit?.key === key) return hit.index;
  const index = await buildIndex(source);
  cache.set(String(userId), { key, index });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return index;
}

module.exports = { knowledgeFor, buildIndex, documentsOf, graphOf, graphFacts, findExisting, bm25Index, makeEmbedder };
