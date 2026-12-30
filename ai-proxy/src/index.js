import allowedPrompts from "./allowedPrompts.json" with { type: "json" };
import { formReply } from "./forms.js";

// The language model for the GitHub Pages demo. The demo's agents run in
// the visitor's browser; when they want the model, they send their system
// prompt and JSON payload here and get JSON back, as they would from Ollama.
//
//   GET  /status     { available, model }
//   POST /invoke     { system, payload } -> { reply }
//   POST /embed      { texts: [string] } -> { model, vectors } (semantic search)
//   POST /contact    the Contact Us form, kept as JSON (src/forms.js)
//   POST /subscribe  the newsletter sign-up, kept as JSON
//   POST /job-page   { url } -> { url, contentType, body }: a job posting's
//                    page, for the demo's job link reader (browsers can't
//                    read other sites' pages themselves)
//   GET  /research   { brave }: whether whole-web search is on
//   POST /research   { source: "mslearn" | "brave", query } -> the source's
//                    JSON, for the demo's Career Prep (Microsoft Learn doesn't
//                    reliably let browsers call it; Brave needs a key,
//                    BRAVE_SEARCH_API_KEY, a Worker secret)
//
// Only the agents' own prompts are run (src/allowedPrompts.json), only for
// the allowed sites, with per-visitor and total rate limits and size caps.

// characters of JSON: a CV Maker call carries the job description and bullets
const MAX_PAYLOAD = 24000;
const MAX_TOKENS = 1024;
// Embeddings: up to 32 texts of 2,000 characters a call
const MAX_EMBED_TEXTS = 32;
const MAX_EMBED_CHARS = 2000;

const allowedOrigin = (request, env) => {
  const origin = request.headers.get("Origin") || "";
  return env.ALLOWED_ORIGINS.split(",").map((item) => item.trim()).includes(origin) ? origin : "";
};

const json = (body, status, origin) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json",
    ...(origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {})
  }
});

// The hosted full app's server calls without a browser Origin, carrying
// SERVER_KEY (a Worker secret: npx wrangler secret put SERVER_KEY). Unset,
// only the listed sites can use the proxy.
async function fromServer(request, env) {
  const sent = request.headers.get("Authorization") || "";
  if (!env.SERVER_KEY || !sent.startsWith("Bearer ")) return false;
  const [a, b] = [new TextEncoder().encode(sent.slice(7)), new TextEncoder().encode(env.SERVER_KEY)];
  if (a.byteLength !== b.byteLength) return false;
  // Every byte is compared, so the time taken doesn't hint at the key
  let difference = 0;
  for (let index = 0; index < a.byteLength; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The model's text, from the shapes Workers AI models reply in
const replyText = (result) => (typeof result?.response === "string" ? result.response : JSON.stringify(result?.response ?? ""));

const parseJson = (text) => {
  const raw = String(text || "");
  return JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
};

// A job posting's page for the demo (server/services/match/jobPage.js reads
// it in the browser). Public web pages only: http(s) on the usual ports, no
// IP addresses or local names, every redirect checked, text replies only,
// up to 3 MB.
const MAX_PAGE_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 4;

function publicUrl(value) {
  let url;
  try {
    url = new URL(String(value || ""));
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || (url.port && !["80", "443"].includes(url.port))) return null;
  if (String(value).length > 2000 || !host.includes(".") || /^\[|^\d+(\.\d+){3}$|^0x/i.test(host) || /(^|\.)(localhost|local|internal|intranet|home|lan|corp)$/.test(host)) return null;
  return url;
}

async function jobPage(request, origin) {
  let body;
  try {
    body = JSON.parse((await request.text()).slice(0, 4000));
  } catch {
    return json({ error: "Send JSON" }, 400, origin);
  }
  let url = publicUrl(body?.url);
  if (!url) return json({ error: "Only public job sites can be read." }, 400, origin);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let reply;
    try {
      reply = await fetch(url.href, {
        redirect: "manual",
        headers: { Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5", "User-Agent": "Mozilla/5.0 (compatible; UltraUnityVerse job reader)" },
        signal: AbortSignal.timeout(10000)
      });
    } catch {
      return json({ error: "The job site couldn't be reached. Try again, or paste the job description." }, 502, origin);
    }
    if (reply.status >= 300 && reply.status < 400) {
      url = publicUrl(new URL(reply.headers.get("Location") || "", url).href);
      if (!url) return json({ error: "Only public job sites can be read." }, 400, origin);
      continue;
    }
    if ([404, 410].includes(reply.status)) return json({ error: "That posting wasn't found. It may have been taken down." }, 404, origin);
    if ([401, 403, 429, 999].includes(reply.status)) return json({ error: "That job site doesn't let other apps read its pages. Copy the job description from the page and paste it instead." }, 422, origin);
    if (reply.status >= 400) return json({ error: "The job site couldn't send the page. Try again, or paste the job description." }, 502, origin);
    const contentType = reply.headers.get("Content-Type") || "";
    if (contentType && !/html|json|text\/plain|xml/i.test(contentType)) return json({ error: "That link isn't a web page (it may be a file). Open it and paste the job description instead." }, 422, origin);

    // Read up to the limit
    const reader = reply.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PAGE_BYTES) {
        await reader.cancel();
        return json({ error: "That page is too large to read. Paste the job description instead." }, 413, origin);
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, at);
      at += chunk.byteLength;
    }
    return json({ url: url.href, contentType, body: new TextDecoder().decode(bytes) }, 200, origin);
  }
  return json({ error: "That link redirects too many times." }, 422, origin);
}

// Career Prep's searches for the demo. Only these two, at fixed addresses:
// the visitor sends search words, never a URL.
const RESEARCH = {
  mslearn: (query) => ({ url: `https://learn.microsoft.com/api/search?search=${encodeURIComponent(query)}&locale=en-us&%24top=10`, headers: {} }),
  brave: (query, env) => (env.BRAVE_SEARCH_API_KEY
    ? { url: `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=10&safesearch=strict`, headers: { "X-Subscription-Token": env.BRAVE_SEARCH_API_KEY } }
    : null)
};
const MAX_QUERY = 300;
const MAX_RESEARCH_BYTES = 1024 * 1024;

async function research(request, env, origin) {
  let body;
  try {
    body = JSON.parse((await request.text()).slice(0, 2000));
  } catch {
    return json({ error: "Send JSON" }, 400, origin);
  }
  const query = typeof body?.query === "string" ? body.query.trim() : "";
  if (!Object.hasOwn(RESEARCH, body?.source) || !query || query.length > MAX_QUERY) return json({ error: "Send a source and up to 300 characters to search for" }, 400, origin);
  const target = RESEARCH[body.source](query, env);
  if (!target) return json({ error: "Whole-web search is off" }, 404, origin);
  let reply;
  try {
    reply = await fetch(target.url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; UltraUnityVerse)", ...target.headers }, signal: AbortSignal.timeout(8000) });
  } catch {
    return json({ error: "The source didn't answer" }, 502, origin);
  }
  if (!reply.ok) return json({ error: `The source answered with status ${reply.status}` }, reply.status === 429 ? 429 : 502, origin);
  const text = await reply.text();
  if (text.length > MAX_RESEARCH_BYTES) return json({ error: "The source sent too much" }, 502, origin);
  try {
    return json(JSON.parse(text), 200, origin);
  } catch {
    return json({ error: "The source didn't send JSON" }, 502, origin);
  }
}

// Embeddings for the demo's semantic search (client/src/demo/agents/shims/embeddings.js)
async function embed(request, env, origin) {
  let body;
  try {
    body = JSON.parse((await request.text()).slice(0, MAX_EMBED_TEXTS * MAX_EMBED_CHARS + 2000));
  } catch {
    return json({ error: "Send JSON" }, 400, origin);
  }
  const texts = Array.isArray(body?.texts) ? body.texts : [];
  if (!texts.length || texts.length > MAX_EMBED_TEXTS || texts.some((text) => typeof text !== "string" || !text.trim())) {
    return json({ error: `Send 1-${MAX_EMBED_TEXTS} texts` }, 400, origin);
  }
  try {
    const result = await env.AI.run(env.EMBED_MODEL, { text: texts.map((text) => text.slice(0, MAX_EMBED_CHARS)) });
    if (!Array.isArray(result?.data) || result.data.length !== texts.length) throw new Error("no vectors");
    return json({ model: env.EMBED_MODEL.split("/").pop(), vectors: result.data }, 200, origin);
  } catch {
    // Search falls back to keywords
    return json({ error: "The embedding model didn't answer" }, 502, origin);
  }
}

export default {
  async fetch(request, env) {
    const origin = allowedOrigin(request, env);
    const server = !origin && (await fromServer(request, env));
    if (!origin && !server) return json({ error: "This site can't use the proxy" }, 403, "");

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET, POST",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
          Vary: "Origin"
        }
      });
    }

    const { pathname } = new URL(request.url);
    if (request.method === "GET" && pathname === "/status") return json({ available: true, model: env.MODEL.split("/").pop() }, 200, origin);

    if (request.method === "POST" && ["/contact", "/subscribe"].includes(pathname) && !server) {
      const visitor = request.headers.get("CF-Connecting-IP") || "unknown";
      if (!(await env.FORM_LIMIT.limit({ key: visitor })).success) return json({ success: false, message: "Too many tries; wait a minute and try again." }, 429, origin);
      let body;
      try {
        body = JSON.parse((await request.text()).slice(0, 10000));
      } catch {
        return json({ success: false, message: "Send the form as JSON" }, 400, origin);
      }
      const reply = await formReply(pathname, body, env);
      return json(reply.body, reply.status, origin);
    }
    if (pathname === "/research" && !server) {
      if (request.method === "GET") return json({ brave: Boolean(env.BRAVE_SEARCH_API_KEY) }, 200, origin);
      if (request.method !== "POST") return json({ error: "Not found" }, 404, origin);
      const visitor = request.headers.get("CF-Connecting-IP") || "unknown";
      if (!(await env.RESEARCH_LIMIT.limit({ key: visitor })).success) return json({ error: "Too many searches at once; wait a minute and try again." }, 429, origin);
      return research(request, env, origin);
    }
    if (request.method === "POST" && pathname === "/job-page" && !server) {
      const visitor = request.headers.get("CF-Connecting-IP") || "unknown";
      if (!(await env.PAGE_LIMIT.limit({ key: visitor })).success) return json({ error: "Too many job links at once; wait a minute and try again." }, 429, origin);
      return jobPage(request, origin);
    }
    if (request.method !== "POST" || !["/invoke", "/embed"].includes(pathname)) return json({ error: "Not found" }, 404, origin);

    // The server names its signed-in user, so each has their own limit
    const visitor = server ? `app:${(request.headers.get("X-Visitor") || "anonymous").slice(0, 64)}` : request.headers.get("CF-Connecting-IP") || "unknown";
    const [mine, total] = await Promise.all([env.VISITOR_LIMIT.limit({ key: visitor }), env.TOTAL_LIMIT.limit({ key: "all" })]);
    if (!mine.success || !total.success) return json({ error: "Too many requests; try again in a minute" }, 429, origin);

    if (pathname === "/embed") return embed(request, env, origin);

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Send JSON" }, 400, origin);
    }
    const system = typeof body?.system === "string" ? body.system : "";
    const payload = JSON.stringify(body?.payload ?? {});
    if (!allowedPrompts[await sha256(system)]) return json({ error: "Unknown prompt" }, 400, origin);
    if (payload.length > MAX_PAYLOAD) return json({ error: "Too long" }, 413, origin);

    try {
      const result = await env.AI.run(env.MODEL, {
        messages: [{ role: "system", content: system }, { role: "user", content: payload }],
        max_tokens: MAX_TOKENS,
        temperature: 0.3
      });
      return json({ reply: parseJson(replyText(result)) }, 200, origin);
    } catch {
      // The agents fall back to their rules
      return json({ error: "The model didn't answer with JSON" }, 502, origin);
    }
  }
};
