// The embedding model for semantic search: an Ollama model
// (OLLAMA_EMBED_MODEL, default nomic-embed-text) when one is installed.
// OLLAMA_EMBED_MODEL=off turns it off without asking Ollama. Without an
// Ollama model, the AI proxy embeds when AI_PROXY_URL is set
// (services/agents/aiProxy.js). The demo swaps
// this file for one that embeds through the AI proxy on Workers AI
// (client/src/demo/agents/shims/embeddings.js).
//
// makeEmbedder() returns null when there's no model, or
//   { modelName, embedDocuments(texts) -> number[][], embedQuery(text) -> number[] }

const embedModel = () => process.env.OLLAMA_EMBED_MODEL || "nomic-embed-text";
const baseUrl = () => (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/$/, "");

const proxy = require("./aiProxy");

async function embeddingsAvailable() {
  return (await ollamaEmbeddingsAvailable()) || proxy.proxyEmbeddingsAvailable();
}

async function ollamaEmbeddingsAvailable() {
  if (embedModel() === "off") return false;
  try {
    const response = await fetch(`${baseUrl()}/api/tags`, { signal: AbortSignal.timeout(1500) });
    const { models = [] } = await response.json();
    return models.some((entry) => entry.name === embedModel() || entry.name === `${embedModel()}:latest`);
  } catch {
    return false;
  }
}

async function makeEmbedder() {
  if (!(await ollamaEmbeddingsAvailable())) return (await proxy.proxyEmbeddingsAvailable()) ? proxy.createProxyEmbedder() : null;
  const { OllamaEmbeddings } = require("@langchain/ollama");
  const embedder = new OllamaEmbeddings({ model: embedModel(), baseUrl: baseUrl() });
  embedder.modelName = embedModel();
  return embedder;
}

const cosine = (a, b) => {
  let dot = 0;
  let left = 0;
  let right = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    left += a[i] * a[i];
    right += b[i] * b[i];
  }
  return dot / (Math.sqrt(left * right) || 1);
};

module.exports = { makeEmbedder, embeddingsAvailable, cosine };
