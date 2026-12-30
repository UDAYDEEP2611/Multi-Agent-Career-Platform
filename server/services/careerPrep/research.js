// Career Prep's web research: what the internet has on a skill. Each source
// answers [{ id, source, kind, title, url, snippet, score, topic }].
//   Stack Overflow   the most-voted questions about it (kind "question")
//   Wikipedia        what it is (kind "concept")
//   dev.to           well-liked articles (kind "article")
//   GitHub           popular projects built with it (kind "project")
//   Microsoft Learn  training paths and certifications ("course", "certification")
//   Brave Search     the whole web, when BRAVE_SEARCH_API_KEY is set ("web")
// None of the others needs a key; STACKEXCHANGE_KEY raises Stack Overflow's
// daily limit. Shared with the demo, where the browser calls the same
// public APIs itself (all of them allow it) and Brave isn't used.

const TIMEOUT_MS = 8000;
const CACHE_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 400;

const env = (name) => {
  try {
    return (typeof process !== "undefined" && process.env?.[name]) || "";
  } catch {
    return "";
  }
};
const inBrowser = typeof window !== "undefined";
const { relayFor, relayBrave } = require("./relay");

const SOURCES = {
  stackoverflow: { label: "Stack Overflow", needsKey: false },
  wikipedia: { label: "Wikipedia", needsKey: false },
  devto: { label: "dev.to", needsKey: false },
  github: { label: "GitHub", needsKey: false },
  mslearn: { label: "Microsoft Learn", needsKey: false },
  brave: { label: "Brave Search (whole web)", needsKey: true }
};

// On the server with its key; in the demo when the AI proxy has one
const braveOn = () => (inBrowser ? relayBrave() : Boolean(env("BRAVE_SEARCH_API_KEY")));

// [{ id, label, on, needsKey }]
const sourceStatus = () => Object.entries(SOURCES).map(([id, item]) => ({ id, label: item.label, needsKey: item.needsKey, on: id === "brave" ? braveOn() : true }));

// Answers already fetched, for 6 hours: the same skill is often looked up again
const cache = new Map();
function cached(key) {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > CACHE_MS) {
    cache.delete(key);
    return undefined;
  }
  return hit.value;
}
function remember(key, value) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { at: Date.now(), value });
}
const clearResearchCache = () => cache.clear();

class SourceError extends Error {}

async function getJson(url, { headers = {}, signal } = {}) {
  const key = url;
  const hit = cached(key);
  if (hit !== undefined) return hit;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json", ...(inBrowser ? {} : { "User-Agent": "Mozilla/5.0 (compatible; UltraUnityVerse)" }), ...headers },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SourceError("didn't answer");
  }
  if (response.status === 429) throw new SourceError("is over its limit for now");
  if (response.status === 403) throw new SourceError("refused the request (it may be over its limit)");
  if (!response.ok) throw new SourceError(`answered with status ${response.status}`);
  const body = await response.json().catch(() => {
    throw new SourceError("sent something that isn't JSON");
  });
  remember(key, body);
  return body;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
const decode = (text) => String(text || "")
  .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (whole, name) => {
    if (name[0] === "#") {
      const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  })
  .replace(/<[^>]+>/g, " ")
  .replace(/\s+/g, " ")
  .trim();

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const enc = encodeURIComponent;

// Questions about a broken setup, not about how something works
const TROUBLESHOOTING = /\b(error|exception|not working|doesn'?t work|fail(s|ed|ing)?|cannot|can'?t|unable|issue|problem|crash|warning|deprecated|undefined|null pointer|stack ?trace|install|version \d|upgrade|permission denied|timeout|refused)\b/i;

async function stackOverflow(topic, { signal, query, size = 20 } = {}) {
  const key = env("STACKEXCHANGE_KEY");
  const search = query ? `q=${enc(query)}` : `title=${enc(topic)}`;
  const body = await getJson(`https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=votes&${search}&site=stackoverflow&pagesize=${Math.min(100, Math.max(1, size))}${key ? `&key=${enc(key)}` : ""}`, { signal });
  return (body.items || [])
    .map((item) => ({ ...item, title: decode(item.title) }))
    .filter((item) => item.score > 0 && !TROUBLESHOOTING.test(item.title))
    .map((item) => ({
      source: "stackoverflow",
      kind: "question",
      title: clip(item.title, 200),
      url: item.link,
      snippet: `${item.score} votes · ${(item.tags || []).slice(0, 4).join(", ")}`,
      score: item.score,
      tags: (item.tags || []).slice(0, 6)
    }));
}

// Sentences about the post, not the subject
const META = /\b(this (post|question) (already )?has|already been answered|I wrote|my blog|blog (post|series)|(^|\s)(update|edit)d?\s*(\(|:|\d)|hope (this|that|it) helps|thanks? (you|for)|see (also|my|the) (answer|comment)|as (mentioned|noted) (above|below|in))/i;

// The top-voted answer to each question, as a short excerpt: one call for
// all of them. { [questionUrl]: excerpt }. long: a fuller excerpt (to study from)
async function stackOverflowAnswers(questions, { signal, long = false } = {}) {
  const ids = [...new Set(questions.map((item) => String(item.url || "").match(/\/questions\/(\d+)/)?.[1]).filter(Boolean))].slice(0, 60);
  if (!ids.length) return {};
  const key = env("STACKEXCHANGE_KEY");
  let body;
  try {
    body = await getJson(`https://api.stackexchange.com/2.3/questions/${ids.join(";")}/answers?order=desc&sort=votes&site=stackoverflow&pagesize=100&filter=withbody${key ? `&key=${enc(key)}` : ""}`, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    return {};
  }
  const best = new Map();
  for (const answer of body.items || []) {
    const current = best.get(answer.question_id);
    if (!current || answer.score > current.score) best.set(answer.question_id, answer);
  }
  const excerpts = {};
  for (const item of questions) {
    const id = Number(String(item.url || "").match(/\/questions\/(\d+)/)?.[1]);
    const answer = best.get(id);
    if (!answer) continue;
    // Prose only: code blocks and quotes are left out
    const text = decode(String(answer.body || "").replace(/<pre[\s\S]*?<\/pre>/gi, " ").replace(/<blockquote[\s\S]*?<\/blockquote>/gi, " ").replace(/<code>([\s\S]*?)<\/code>/gi, "$1"));
    // Sentences end at a stop followed by a space, so "max.in.flight" and
    // "1.0" stay whole; lines about the post itself are left out
    const sentences = (text.match(/\S.*?(?:[.!?]+(?=\s|$)|$)/g) || [text]).map((line) => line.trim()).filter((line) => line && !META.test(line));
    const excerpt = long ? clip(sentences.slice(0, 7).join(" ").trim(), 1100) : clip(sentences.slice(0, 3).join(" ").trim(), 420);
    if (excerpt.length >= 40) excerpts[item.url] = excerpt;
  }
  return excerpts;
}

// Pages about technology, not a namesake ("Kafka" the writer)
const TECHNICAL = /\b(software|computing|computer|programming|open.source|framework|library|platform|database|data|system|protocol|programming language|query language|algorithm|service|cloud|network|engineering|statistic|mathemat|theorem|method|model|tool|application|developer|web|server|infrastructure|security|learning)\b/i;

const BIOGRAPHY = /\(\s*(born|b\.)|\d{4}\s*[–-]\s*\d{4}\)|\b(was|is) an? [\w\s,-]{0,40}\b(writer|novelist|poet|actor|actress|singer|painter|politician|footballer|player|author|musician|philosopher|character|film|novel|album|song|band|surname|given name)\b/i;

// Skills whose names are also everyday words or other things
const WIKI_PAGES = {
  go: "Go (programming language)", golang: "Go (programming language)", rust: "Rust (programming language)", r: "R (programming language)",
  swift: "Swift (programming language)", ruby: "Ruby (programming language)", java: "Java (programming language)", julia: "Julia (programming language)",
  dart: "Dart (programming language)", scala: "Scala (programming language)", kotlin: "Kotlin (programming language)", snowflake: "Snowflake Inc.",
  "power bi": "Microsoft Power BI", excel: "Microsoft Excel", tableau: "Tableau Software", terraform: "Terraform (software)", ansible: "Ansible (software)",
  jenkins: "Jenkins (software)", helm: "Helm (package manager)", spring: "Spring Framework", flask: "Flask (web framework)", express: "Express.js",
  statistics: "Statistics", llms: "Large language model", llm: "Large language model", rag: "Retrieval-augmented generation",
  "system design": "Systems design", "ci/cd": "CI/CD", "rest apis": "REST", k8s: "Kubernetes", nlp: "Natural language processing",
  gcp: "Google Cloud Platform", aws: "Amazon Web Services", "a/b testing": "A/B testing", pandas: "Pandas (software)", airflow: "Apache Airflow", spark: "Apache Spark", kafka: "Apache Kafka", hadoop: "Apache Hadoop"
};

async function wikipedia(topic, { signal } = {}) {
  const exact = WIKI_PAGES[topic.toLowerCase()];
  const body = await getJson(`https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${enc(exact ? `intitle:"${exact}"` : topic)}&gsrlimit=8&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exsentences=4&format=json&origin=*`, { signal });
  const pages = Object.values(body.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
  const words = wordsOf(topic);
  // The page about the technology, not a namesake ("Kafka" the writer):
  // judged by its title and first sentence
  const scoreOf = (item) => {
    if (!item.extract || /may refer to/.test(item.extract) || /disambiguation|\((surname|given name|name)\)/i.test(item.title)) return -1;
    const title = wordsOf(item.title);
    const first = (item.extract.match(/^[\s\S]*?[.!?](\s|$)/) || [item.extract])[0];
    const shared = words.filter((word) => title.includes(word)).length;
    if (exact && item.title === exact) return 10;
    if (!shared || !TECHNICAL.test(item.extract)) return -1;
    return (shared === words.length ? 2 : 1) + (item.title.toLowerCase() === topic.toLowerCase() ? 1 : 0) + (TECHNICAL.test(first) ? 2 : 0) + (/\((software|programming language|computing|framework|database)\)|^Apache /i.test(item.title) ? 1 : 0) - (BIOGRAPHY.test(first) ? 5 : 0) - (item.index || 0) * 0.05;
  };
  const page = pages.map((item) => ({ item, score: scoreOf(item) })).filter((entry) => entry.score >= 3).sort((a, b) => b.score - a.score)[0]?.item;
  if (!page) return [];
  return [{
    source: "wikipedia",
    kind: "concept",
    title: page.title,
    url: page.fullurl || `https://en.wikipedia.org/wiki/${enc(page.title.replace(/ /g, "_"))}`,
    // Pronunciation brackets left empty by the plain-text extract go
    snippet: clip(decode(page.extract).replace(/\s*\([\s;,]*\)/g, "").replace(/\s+([,.])/g, "$1"), 700),
    score: 1
  }];
}

async function devTo(topic, { signal } = {}) {
  const tag = topic.toLowerCase().replace(/^apache /, "").replace(/[^a-z0-9]/g, "");
  if (tag.length < 2) return [];
  const body = await getJson(`https://dev.to/api/articles?tag=${enc(tag)}&top=365&per_page=6`, { signal });
  return (Array.isArray(body) ? body : []).map((item) => ({
    source: "devto",
    kind: "article",
    title: clip(decode(item.title), 200),
    url: item.url,
    snippet: clip(decode(item.description || ""), 240),
    score: item.positive_reactions_count || 0
  }));
}

// Example and tutorial projects (the tool's own repository isn't an example).
// GITHUB_TOKEN raises GitHub's search limit (10 a minute without it).
async function github(topic, { signal } = {}) {
  const name = topic.replace(/^apache /i, "").replace(/"/g, "");
  const token = env("GITHUB_TOKEN");
  const body = await getJson(`https://api.github.com/search/repositories?q=${enc(`${name} example OR ${name} tutorial OR ${name} demo in:name stars:>5`)}&sort=stars&order=desc&per_page=8`, {
    signal,
    headers: { Accept: "application/vnd.github+json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }
  });
  return (body.items || [])
    .filter((item) => !item.archived && !item.fork)
    .map((item) => ({
      source: "github",
      kind: "project",
      title: item.full_name,
      url: item.html_url,
      snippet: clip(decode(item.description || `${item.stargazers_count} stars${item.language ? ` · ${item.language}` : ""}`), 240),
      score: item.stargazers_count || 0,
      language: item.language || ""
    }));
}

// Relayed answers are cached like direct ones
async function relayed(sourceId, query, signal) {
  const relay = relayFor(sourceId);
  if (!relay) return null;
  const key = `relay:${sourceId}:${query}`;
  const hit = cached(key);
  if (hit !== undefined) return hit;
  try {
    const body = await relay(query, signal);
    remember(key, body);
    return body;
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SourceError(error.status === 429 ? "is over its limit for now" : "didn't answer");
  }
}

async function msLearn(topic, { signal } = {}) {
  const query = `${topic} training`;
  const body = (await relayed("mslearn", query, signal)) || await getJson(`https://learn.microsoft.com/api/search?search=${enc(query)}&locale=en-us&%24top=10`, { signal });
  return (body.results || [])
    .filter((item) => /learn\.microsoft\.com\/[a-z-]+\/(training|credentials)\//.test(item.url || ""))
    .map((item) => ({
      source: "mslearn",
      kind: /\/credentials\//.test(item.url) ? "certification" : "course",
      title: clip(decode(item.title).replace(/ - Training$/, ""), 200),
      url: item.url,
      snippet: clip(decode(item.description || "").replace(/^.*?At a glance\s*/, ""), 240),
      score: 1
    }));
}

async function brave(query, { signal } = {}) {
  if (!braveOn()) return [];
  const body = (await relayed("brave", query, signal)) || await getJson(`https://api.search.brave.com/res/v1/web/search?q=${enc(query)}&count=10&safesearch=strict`, { signal, headers: { "X-Subscription-Token": env("BRAVE_SEARCH_API_KEY") } });
  return (body.web?.results || []).map((item) => ({
    source: "brave",
    kind: "web",
    title: clip(decode(item.title), 200),
    url: item.url,
    snippet: clip(decode(item.description || ""), 300),
    score: 1
  }));
}

const FINDERS = { stackoverflow: stackOverflow, wikipedia, devto: devTo, github, mslearn: msLearn, brave };

const STOP = new Set(["the", "and", "for", "with", "what", "how", "why", "when", "does", "you", "your", "are", "between", "difference", "use", "using", "from", "into", "that", "this", "can", "which", "is", "of", "in", "on", "to", "a", "an", "vs", "or"]);
function wordsOf(text) {
  return String(text || "").toLowerCase().replace(/^apache /, "").split(/[^a-z0-9+#.]+/).map((word) => word.replace(/\.$/, "")).filter((word) => word.length > 1 && !STOP.has(word));
}

// Calls one source; a failure becomes a note, never an error for the whole run
async function lookUp(sourceId, topic, { signal, query, size } = {}) {
  const started = Date.now();
  try {
    const items = await FINDERS[sourceId](query || topic, { signal, query: sourceId === "stackoverflow" ? query : undefined, size });
    return { sourceId, items: items.map((item) => ({ ...item, topic })), ms: Date.now() - started };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { sourceId, items: [], ms: Date.now() - started, failed: `${SOURCES[sourceId].label} ${error instanceof SourceError ? error.message : "didn't answer"}` };
  }
}

// Questions written on a web page (an interview-questions article): the
// headings, list items and bold lines that end in "?" and name the topic
function questionsOnPage(html, topic, max = 6) {
  const words = wordsOf(topic);
  const found = [];
  const seen = new Set();
  const body = String(html || "").replace(/<(script|style|nav|footer|header)[\s\S]*?<\/\1>/gi, " ");
  for (const match of body.matchAll(/<(h[1-6]|li|strong|b|dt|summary|p)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const text = decode(match[2]).replace(/^(q(uestion)?\s*\d*[.:)-]|\d+[.)-])\s*/i, "");
    if (text.length < 20 || text.length > 220 || !/\?$/.test(text)) continue;
    if (!wordsOf(text).some((word) => words.includes(word))) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(text);
    if (found.length >= max) break;
  }
  return found;
}

module.exports = { clip, SOURCES, sourceStatus, lookUp, stackOverflowAnswers, questionsOnPage, wordsOf, decode, clearResearchCache, braveOn, TROUBLESHOOTING };
