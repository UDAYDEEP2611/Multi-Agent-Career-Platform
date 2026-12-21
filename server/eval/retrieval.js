const { portfolio } = require("./memoryTools");
const { buildIndex } = require("../services/agents/portfolioKnowledge");
const { chunkText } = require("../services/agents/chunking");

// Retrieval evaluation for the Q&A agent's search (search_portfolio): real
// questions over the made-up Alex Morgan portfolio plus one long uploaded
// design document, each with the source that answers it.
//
//   npm run eval:retrieval            keyword configurations
//   npm run eval:retrieval -- --json  machine-readable
//
// Metrics, over all questions:
//   recall@k        the answering source is in the top k
//   MRR             mean of 1 / rank of the answering source
//   nDCG@5          rank-discounted gain (one relevant source per question)
//   answer-in-context  the top 3 results' text, as the model is given it
//                   (first 1,200 characters each), contains the answer
//
// Configurations add one part at a time: whole entries with BM25; chunking;
// section hints; and embeddings (hybrid, reciprocal rank fusion) when an
// embedding model is available.

const CONTEXT_CHARS = 1200; // what qaAgent gives the model of each result

// A long design document: the answers are deep inside, past what a whole
// document would show the model
const DESIGN_DOC = {
  id: "design-doc",
  title: "Knowledge Assistant design notes",
  text: [
    "Overview. The Knowledge Assistant answers employee questions from internal documentation. It started as a hackathon project and became a supported internal product with an on-call rotation.",
    "Goals. Answer within a few seconds, cite the source page for every claim, and refuse when the documents don't cover the question. Non-goals include writing code or taking actions in other systems.",
    "Users. Support engineers, solution architects and new hires during onboarding. Most questions are about configuration, limits and troubleshooting steps for the cloud console.",
    "Ingestion. A nightly job crawls the wiki and the product docs, removes navigation and boilerplate, and splits pages on headings first, then on sentences. Tables are flattened into one row per line so each row stays searchable.",
    "Access control. Every chunk keeps the access groups of its source page, and the retriever filters by the asking user's groups before ranking, so nobody is shown text they could not open themselves.",
    "Change history. The first version used fixed 1,000 character windows without overlap and lost answers that straddled two windows. Moving to sentence-aware chunks of about 800 characters with 120 characters of overlap fixed most of those misses.",
    "Index. Dense vectors live in an HNSW index with M set to 32 and efConstruction set to 200; keyword search runs on a separate BM25 index, and results are merged with reciprocal rank fusion.",
    "Reranking. The top 40 fused results are reranked by a cross-encoder (ms-marco-MiniLM-L-6-v2) and the best 6 are given to the model.",
    "Latency. Median end-to-end latency is 1.1 seconds and p95 latency is 420 milliseconds for retrieval alone; generation dominates the rest.",
    "Evaluation. A golden set of 350 questions written by support engineers is run on every change; a release needs recall at 5 of at least 0.9 and no drop in faithfulness as judged by a second model.",
    "Incidents. In March the embedding service was rate limited after a bulk re-index, and answers fell back to keyword search for two hours; the runbook now staggers re-indexing across the night.",
    "Costs. Caching answers to repeated questions for 24 hours cut model spend by 31 percent with no change in user ratings."
  ].join("\n\n")
};

// [question, title of the answering source, answer text that should reach the model]
const CASES = [
  ["Where did I do my master's degree?", "Master of Science in Computer Science at University of North Texas", "University of North Texas"],
  ["Which project used PyTorch?", "Grade Predictor", "PyTorch"],
  ["What did I build with XGBoost and PySpark?", "Software Engineer at PayPal", "fraud detection"],
  ["Which job cut inference cost with batching?", "AI Engineer at Oracle", "27%"],
  ["Where did I add RBAC and audit logging?", "Software Engineer at PayPal", "RBAC"],
  ["What did I do in my internship?", "Machine Learning Intern at Acme Labs", "data cleaning"],
  ["Which project matched blood donors with hospitals?", "Blood Bank Management System", "donors"],
  ["What explains fraud scores with SHAP?", "Fraud Lens", "SHAP"],
  ["Do I have an AWS certification?", "Certification: AWS Solutions Architect", "AWS"],
  ["Which Google Cloud certificate do I hold?", "Certification: Google Cloud Professional Machine Learning Engineer", "Google Cloud"],
  ["What award did I win?", "Achievement: Best Paper Award", "Best Paper"],
  ["Where do I mentor students?", "Volunteering: Mentor", "Mentor"],
  ["What paper did I publish?", "Publication: Agents that Explain Themselves", "Agents that Explain Themselves"],
  ["What do I do for fun, like chess?", "Interest: Chess", "Chess"],
  ["Which courses did I take in distributed systems?", "Master of Science in Computer Science at University of North Texas", "Distributed Systems"],
  ["What is the agentic portfolio platform I built with MCP and A2A?", "UltraUnityVerse", "MCP"],
  ["What are my key skills?", "Skills", "Key skills"],
  ["How long is my B.Tech?", "B.Tech in Computer Science at JNTU Hyderabad", "2015"],
  // The design document: answers past the first 1,200 characters
  ["What HNSW parameters does the vector index use?", DESIGN_DOC.title, "M set to 32"],
  ["Which cross-encoder reranks the results?", DESIGN_DOC.title, "ms-marco-MiniLM"],
  ["What is the p95 retrieval latency?", DESIGN_DOC.title, "420 milliseconds"],
  ["How many questions are in the golden evaluation set?", DESIGN_DOC.title, "350 questions"],
  ["What happened when the embedding service was rate limited?", DESIGN_DOC.title, "rate limited"],
  ["How much did caching answers save on model spend?", DESIGN_DOC.title, "31 percent"],
  ["What chunk size and overlap fixed the missed answers?", DESIGN_DOC.title, "120 characters of overlap"],
  ["How does the retriever enforce access groups?", DESIGN_DOC.title, "access groups"]
];

const CONFIGS = [
  { name: "BM25, whole entries", options: { chunk: false, hints: false, embeddings: false } },
  { name: "BM25 + chunking", options: { chunk: true, hints: false, embeddings: false } },
  { name: "BM25 + chunking + section hints", options: { chunk: true, hints: true, embeddings: false } },
  { name: "Hybrid: + embeddings (RRF)", options: { chunk: true, hints: true, embeddings: true }, needsEmbeddings: true }
];

// The fixture as search reads it; the document chunked as ingestion would,
// or kept whole for the whole-entries configuration
function sourceFor({ chunk }) {
  const chunks = chunk
    ? chunkText(DESIGN_DOC.text, { size: 800, overlap: 120, heading: DESIGN_DOC.title }).map(({ n, text }) => ({ n, text }))
    : [{ n: 0, text: `${DESIGN_DOC.title}\n${DESIGN_DOC.text}` }];
  return { ...portfolio(), documents: [{ id: DESIGN_DOC.id, title: DESIGN_DOC.title, chunks, embeddingModel: "" }] };
}

const round = (value) => Math.round(value * 1000) / 1000;

async function evaluate(config) {
  const index = await buildIndex(sourceFor(config.options), config.options);
  if (config.needsEmbeddings && !index.mode.startsWith("hybrid")) return null;
  const rows = [];
  for (const [question, title, answer] of CASES) {
    const results = await index.search(question, 5);
    const rank = results.findIndex((doc) => doc.metadata.title === title) + 1;
    const inContext = results.slice(0, 3).some((doc) => doc.pageContent.slice(0, CONTEXT_CHARS).toLowerCase().includes(answer.toLowerCase()));
    rows.push({ question, expected: title, rank, inContext, got: results.slice(0, 3).map((doc) => doc.metadata.title) });
  }
  const share = (test) => round(rows.filter(test).length / rows.length);
  return {
    name: config.name,
    mode: index.mode,
    chunks: index.stats.chunks,
    metrics: {
      "recall@1": share((row) => row.rank === 1),
      "recall@3": share((row) => row.rank >= 1 && row.rank <= 3),
      "recall@5": share((row) => row.rank >= 1),
      MRR: round(rows.reduce((sum, row) => sum + (row.rank ? 1 / row.rank : 0), 0) / rows.length),
      "nDCG@5": round(rows.reduce((sum, row) => sum + (row.rank ? 1 / Math.log2(row.rank + 1) : 0), 0) / rows.length),
      "answer-in-context": share((row) => row.inContext)
    },
    misses: rows.filter((row) => row.rank !== 1 || !row.inContext)
  };
}

async function runRetrievalEval({ embeddings = false } = {}) {
  const reports = [];
  for (const config of CONFIGS) {
    if (config.needsEmbeddings && !embeddings) continue;
    const report = await evaluate(config);
    if (report) reports.push(report);
  }
  return { cases: CASES.length, reports };
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.includes("--embeddings")) process.env.OLLAMA_EMBED_MODEL ||= "off";
  const { cases, reports } = await runRetrievalEval({ embeddings: args.includes("--embeddings") });
  if (args.includes("--json")) {
    console.log(JSON.stringify({ cases, reports }, null, 2));
    return;
  }
  const keys = Object.keys(reports[0].metrics);
  console.log(`Retrieval evaluation: ${cases} questions\n`);
  console.log(["Configuration".padEnd(34), "chunks", ...keys.map((key) => key.padStart(9))].join(" "));
  for (const report of reports) {
    console.log([report.name.padEnd(34), String(report.chunks).padStart(6), ...keys.map((key) => report.metrics[key].toFixed(3).padStart(Math.max(9, key.length)))].join(" "));
  }
  if (args.includes("--verbose")) {
    for (const report of reports) {
      console.log(`\n${report.name}: misses`);
      for (const miss of report.misses) console.log(`  rank ${miss.rank || "-"}${miss.inContext ? "" : ", answer not in context"}: ${miss.question} → ${miss.got.join(" | ")}`);
    }
  }
  if (!args.includes("--embeddings")) console.log("\nAdd --embeddings to include the hybrid configuration (needs an Ollama embedding model).");
}

if (require.main === module) main().catch((error) => {
  console.error(error);
  process.exit(1);
});

module.exports = { runRetrievalEval, CASES };
