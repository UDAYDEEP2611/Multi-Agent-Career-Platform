// The server's embeddings.js in the demo: embeddings from the AI proxy
// (ai-proxy/, Workers AI) when the build names one in VITE_AI_PROXY_URL.
// Without it, or when it can't be reached, search is keyword-only (BM25),
// as on the server without an embedding model.

const PROXY = (import.meta.env.VITE_AI_PROXY_URL || "").replace(/\/$/, "");
const BATCH = 32; // texts per call, as the proxy allows
const RETRY_MS = 60000;

let model = null; // the proxy's embedding model, once it has answered
let downUntil = 0;

async function post(texts) {
  const response = await fetch(`${PROXY}/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ texts }),
    signal: AbortSignal.timeout(20000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(body.vectors)) throw new Error(body.error || `AI proxy status ${response.status}`);
  model = body.model || model;
  // Four decimals: the same ranking, a third of the space in localStorage
  return body.vectors.map((vector) => vector.map((value) => Math.round(value * 10000) / 10000));
}

async function embedAll(texts) {
  const vectors = [];
  for (let start = 0; start < texts.length; start += BATCH) {
    vectors.push(...(await post(texts.slice(start, start + BATCH).map((text) => String(text).slice(0, 2000)))));
  }
  return vectors;
}

export async function embeddingsAvailable() {
  if (!PROXY || Date.now() < downUntil) return false;
  if (model) return true;
  try {
    await post(["ping"]);
    return true;
  } catch {
    // An older proxy without /embed, or over its limit: try again later
    downUntil = Date.now() + RETRY_MS;
    return false;
  }
}

export async function makeEmbedder() {
  if (!(await embeddingsAvailable())) return null;
  const fail = (error) => {
    downUntil = Date.now() + RETRY_MS;
    throw error;
  };
  return {
    modelName: model,
    // Calls cost a visitor's rate limit: the intent router skips it
    remote: true,
    embedDocuments: (texts) => embedAll(texts).catch(fail),
    embedQuery: async (text) => (await embedAll([text]).catch(fail))[0]
  };
}

export const cosine = (a, b) => {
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
