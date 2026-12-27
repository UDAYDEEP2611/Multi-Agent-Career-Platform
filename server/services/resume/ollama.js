const { ChatOllama } = require("@langchain/ollama");
const proxy = require("../agents/aiProxy");

// The agents' language model: the local Ollama server, or the AI proxy
// (services/agents/aiProxy.js) when Ollama isn't there and AI_PROXY_URL is
// set, as on a host without Ollama.
//   OLLAMA_BASE_URL (default http://127.0.0.1:11434)
//   OLLAMA_MODEL    (default mistral)

// Which one the last status check found: createOllamaLlm uses it
let provider = "ollama";

const baseUrl = () => (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
const modelName = () => process.env.OLLAMA_MODEL || "mistral";

// { available, model, message }
async function ollamaStatus() {
  const local = await localStatus();
  if (local.available || !proxy.configured()) {
    provider = "ollama";
    return local;
  }
  const remote = await proxy.proxyStatus();
  provider = remote.available ? "proxy" : "ollama";
  return remote.available ? remote : local;
}

async function localStatus() {
  const model = modelName();

  try {
    const response = await fetch(`${baseUrl()}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!response.ok) throw new Error(`status ${response.status}`);

    const { models = [] } = await response.json();
    const installed = models.some((entry) => entry.name === model || entry.name === `${model}:latest`);

    return {
      available: installed,
      model,
      message: installed ? "" : `Ollama is running but the "${model}" model isn't installed. Run: ollama pull ${model}`
    };
  } catch {
    return { available: false, model, message: "Ollama isn't running. Start it with: ollama serve" };
  }
}

const parseJson = (text) => {
  const raw = String(text || "");
  return JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
};

// The agent's model: send a system prompt and a JSON payload, get JSON back
function createOllamaLlm() {
  if (provider === "proxy") return proxy.createProxyLlm();
  const chat = new ChatOllama({
    model: modelName(),
    baseUrl: baseUrl(),
    format: "json",
    temperature: 0.3
  });

  return {
    model: modelName(),
    async invokeJson(system, payload, signal) {
      const reply = await chat.invoke(
        [["system", system], ["human", JSON.stringify(payload)]],
        { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(120000)]) : AbortSignal.timeout(120000) }
      );
      return parseJson(reply.content);
    }
  };
}

module.exports = { ollamaStatus, createOllamaLlm, modelName };
