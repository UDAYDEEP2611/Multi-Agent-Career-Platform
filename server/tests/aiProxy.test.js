const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

// Without Ollama, the server uses the AI proxy when AI_PROXY_URL is set: the
// language model and embeddings, with its key and the signed-in user.
process.env.NODE_ENV = "test";
process.env.OLLAMA_BASE_URL = "http://127.0.0.1:9";

const seen = [];
let proxy;

before(async () => {
  proxy = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      seen.push({ path: req.url, auth: req.headers.authorization, visitor: req.headers["x-visitor"], body: body ? JSON.parse(body) : null });
      res.setHeader("Content-Type", "application/json");
      if (req.headers.authorization !== "Bearer test-server-key") {
        res.statusCode = 403;
        return res.end(JSON.stringify({ error: "This site can't use the proxy" }));
      }
      if (req.url === "/status") return res.end(JSON.stringify({ available: true, model: "mistral-small-3.1-24b-instruct" }));
      if (req.url === "/invoke") return res.end(JSON.stringify({ reply: { agent: "qa" } }));
      if (req.url === "/embed") return res.end(JSON.stringify({ model: "bge-base-en-v1.5", vectors: JSON.parse(body).texts.map(() => [0.1, 0.2, 0.3]) }));
      res.statusCode = 404;
      return res.end("{}");
    });
  });
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  process.env.AI_PROXY_URL = `http://127.0.0.1:${proxy.address().port}/`;
  process.env.AI_PROXY_KEY = "test-server-key";
});

after(() => {
  delete process.env.AI_PROXY_URL;
  delete process.env.AI_PROXY_KEY;
  proxy.close();
});

test("without Ollama, the agents' model is the AI proxy, called with the key and the user", async () => {
  const { ollamaStatus, createOllamaLlm } = require("../services/resume/ollama");
  const { runAsUser } = require("../utils/userDatabase");

  const status = await ollamaStatus();
  assert.deepEqual(status, { available: true, model: "mistral-small-3.1-24b-instruct", message: "" });

  const llm = createOllamaLlm();
  const reply = await runAsUser("user-42", () => llm.invokeJson("SYSTEM PROMPT", { message: "hi" }));
  assert.deepEqual(reply, { agent: "qa" });
  const invoke = seen.find((call) => call.path === "/invoke");
  assert.equal(invoke.auth, "Bearer test-server-key");
  assert.equal(invoke.visitor, "user-42");
  assert.deepEqual(invoke.body, { system: "SYSTEM PROMPT", payload: { message: "hi" } });
});

test("without an Ollama embedding model, the proxy embeds", async () => {
  const { makeEmbedder } = require("../services/agents/embeddings");
  const embedder = await makeEmbedder();
  assert.equal(embedder.modelName, "bge-base-en-v1.5");
  assert.equal(embedder.remote, true);
  assert.deepEqual(await embedder.embedDocuments(["a", "b"]), [[0.1, 0.2, 0.3], [0.1, 0.2, 0.3]]);
  assert.deepEqual(await embedder.embedQuery("c"), [0.1, 0.2, 0.3]);
});
