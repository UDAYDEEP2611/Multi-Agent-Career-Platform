// The AI proxy (ai-proxy/, Workers AI) as the server's language and
// embedding model, for hosts without Ollama, such as Render's free plan.
//   AI_PROXY_URL  e.g. https://uuv-ai-proxy.<subdomain>.workers.dev
//   AI_PROXY_KEY  the Worker's SERVER_KEY secret
// It runs only the agents' own prompts, as for the demo. Each signed-in user
// has their own rate limit there; over it, the agents use their rules.

const BATCH = 32;
const RETRY_MS = 60000;

const url = () => (process.env.AI_PROXY_URL || "").replace(/\/$/, "");
const configured = () => Boolean(url() && process.env.AI_PROXY_KEY);

// The signed-in user, for the proxy's per-user limit (utils/userDatabase.js)
function visitor() {
  try {
    return require("../../utils/userDatabase").currentUserId() || "anonymous";
  } catch {
    return "anonymous";
  }
}

async function call(path, { method = "POST", body, timeoutMs = 60000, signal } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const response = await fetch(`${url()}${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.AI_PROXY_KEY}`, "X-Visitor": visitor(), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  });
  const reply = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(reply.error || `AI proxy status ${response.status}`);
  return reply;
}

let status = null;
let checkedAt = 0;

// { available, model, message }, checked at most once a minute
async function proxyStatus() {
  if (!configured()) return { available: false, model: "", message: "" };
  if (status && Date.now() - checkedAt < 60000) return status;
  try {
    const body = await call("/status", { method: "GET", timeoutMs: 4000 });
    status = body.available ? { available: true, model: body.model, message: "" } : { available: false, model: "", message: "The AI proxy isn't answering." };
  } catch {
    status = { available: false, model: "", message: "The AI proxy isn't answering." };
  }
  checkedAt = Date.now();
  return status;
}

function createProxyLlm() {
  return {
    model: status?.model || "",
    async invokeJson(system, payload, signal) {
      try {
        return (await call("/invoke", { body: { system, payload }, signal })).reply;
      } catch (error) {
        // Over the limit or down: check again before the next request
        checkedAt = 0;
        throw error;
      }
    }
  };
}

let embedModel = null;
let embedDownUntil = 0;

async function embedTexts(texts) {
  const vectors = [];
  for (let start = 0; start < texts.length; start += BATCH) {
    const body = await call("/embed", { body: { texts: texts.slice(start, start + BATCH).map((text) => String(text).slice(0, 2000)) }, timeoutMs: 20000 });
    embedModel = body.model || embedModel;
    vectors.push(...body.vectors);
  }
  return vectors;
}

async function proxyEmbeddingsAvailable() {
  if (!configured() || Date.now() < embedDownUntil) return false;
  if (embedModel) return true;
  try {
    await embedTexts(["ping"]);
    return true;
  } catch {
    embedDownUntil = Date.now() + RETRY_MS;
    return false;
  }
}

function createProxyEmbedder() {
  const fail = (error) => {
    embedDownUntil = Date.now() + RETRY_MS;
    throw error;
  };
  return {
    modelName: embedModel,
    // Calls count against the user's limit: the intent router skips it
    remote: true,
    embedDocuments: (texts) => embedTexts(texts).catch(fail),
    embedQuery: async (text) => (await embedTexts([text]).catch(fail))[0]
  };
}

module.exports = { configured, proxyStatus, createProxyLlm, proxyEmbeddingsAvailable, createProxyEmbedder };
