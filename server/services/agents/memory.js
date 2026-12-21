const { bm25Index } = require("./portfolioKnowledge");

// The agents' memory, in three layers:
//
//   short-term  the last few turns of this conversation, inside a character
//               budget; older turns are folded into a one-line summary, so a
//               follow-up ("which of those used Python?") still makes sense
//   long-term   facts about the user that last across conversations: goals,
//               preferences, notes they asked the agents to remember. Each
//               fact has a key, so a newer "I'm targeting ML roles" replaces
//               the older target instead of piling up
//   episodic    each conversation (turns less than 30 minutes apart) kept as
//               an episode: when, what was asked, which agents acted, its
//               topics. Recalled by BM25 relevance blended with recency
//
// Everything here works on one plain memory record
//   { facts: [...], episodes: [...] }
// that a store loads and saves (services/agents/memoryStore.js on the server,
// the demo data in the browser), so the same rules run in both.

const MAX_FACTS = 60;
const MAX_EPISODES = 40;
const MAX_EPISODE_TURNS = 12;
const EPISODE_GAP_MS = 30 * 60 * 1000;
const RECENT_TURNS = 6;
const RECENT_BUDGET = 2400; // characters, about 600 tokens
const RECENCY_HALF_LIFE_DAYS = 14;

const clean = (text, max = 200) => String(text || "").replace(/\s+/g, " ").trim().slice(0, max);
const newId = () => Array.from({ length: 12 }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, "0")).join("");
const nowIso = (at) => new Date(at ?? Date.now()).toISOString();

const emptyMemory = () => ({ facts: [], episodes: [] });

function normalizeMemory(record) {
  return {
    facts: Array.isArray(record?.facts) ? record.facts : [],
    episodes: Array.isArray(record?.episodes) ? record.episodes : []
  };
}

// ---- Long-term facts -------------------------------------------------------

// What a sentence says about the user that's worth keeping. Each rule gives
// the fact's kind, a key (one fact per key), and its wording.
const FACT_RULES = [
  {
    pattern: /\b(?:i(?:'m| am)\s+(?:targeting|looking for|applying (?:for|to)|aiming for|interested in)|my target (?:role|job) is)\s+(?:an?\s+)?([a-z0-9 +#./-]{3,60}?)\s*(?:roles?|jobs?|positions?|openings?)?(?=[.,!?]|$| at | in | with )/i,
    kind: "goal",
    key: "target-role",
    text: (match) => `Targeting ${clean(match[1], 60)} roles`
  },
  {
    pattern: /\bmy (?:career )?goal is (?:to )?(.{3,120}?)(?=[.!?]|$)/i,
    kind: "goal",
    key: "career-goal",
    text: (match) => `Career goal: ${clean(match[1], 120)}`
  },
  {
    pattern: /\bi want to (?:become|be|move into|switch to|transition to)\s+(?:an?\s+)?(.{3,80}?)(?=[.!?,]|$)/i,
    kind: "goal",
    key: "career-goal",
    text: (match) => `Wants to become ${clean(match[1], 80)}`
  },
  {
    pattern: /\b(?:keep|make) (?:your |the )?(?:answers?|replies|it) (short|brief|concise|detailed|longer)\b/i,
    kind: "preference",
    key: "answer-length",
    text: (match) => `Prefers ${/short|brief|concise/i.test(match[1]) ? "short" : "detailed"} answers`
  },
  {
    pattern: /\buse (british|american|uk|us) (?:english|spelling)\b/i,
    kind: "preference",
    key: "spelling",
    text: (match) => `Uses ${/british|uk/i.test(match[1]) ? "British" : "American"} spelling`
  },
  {
    pattern: /\bi (?:prefer|like|love)\s+(dark|light|minimal|colou?rful|bold|classic|modern)\s+(?:themes?|designs?|looks?|styles?)\b/i,
    kind: "preference",
    key: "design-style",
    text: (match) => `Likes ${match[1].toLowerCase()} designs`
  },
  {
    pattern: /\b(?:i(?:'m| am) (?:based in|relocating to|moving to)|i live in)\s+([a-z .,'-]{2,50}?)(?=[.!?]|$| and )/i,
    kind: "profile",
    key: "location",
    text: (match) => `Based in or moving to ${clean(match[1], 50)}`
  },
  {
    pattern: /\bi(?:'m| am) open to (remote|hybrid|on-?site|relocation)\b/i,
    kind: "preference",
    key: "work-mode",
    text: (match) => `Open to ${match[1].toLowerCase()} work`
  }
];

// Explicit commands, handled by the supervisor's memory node
const REMEMBER = /^\s*(?:please\s+)?(?:remember|note|keep in mind)(?: that)?\s+(.{3,300})$/i;
const FORGET_ALL = /^\s*(?:please\s+)?forget (?:everything|all(?: of it)?|what you know about me)\b/i;
const FORGET = /^\s*(?:please\s+)?forget(?: that| about)?\s+(.{2,200})$/i;
const RECALL_FACTS = /\bwhat (?:do|did) you (?:remember|know) about me\b|\bshow (?:me )?(?:your|my) memor(?:y|ies)\b|\bwhat have you remembered\b/i;
const RECALL_EPISODES = /\bwhat (?:did|have) we (?:talk(?:ed)?|discuss(?:ed)?|do|did|work(?:ed)? on)(?: about)?\b.*\b(?:last time|before|earlier|yesterday|previously|last week)\b|\b(?:last|previous) (?:conversation|chat|session)\b/i;

function memoryCommand(text) {
  const value = String(text || "").trim();
  if (FORGET_ALL.test(value)) return { type: "forget-all" };
  if (RECALL_FACTS.test(value)) return { type: "recall-facts" };
  if (RECALL_EPISODES.test(value)) return { type: "recall-episodes" };
  const remember = REMEMBER.exec(value);
  if (remember && !/\bwhat\b.*\?$/.test(value)) return { type: "remember", text: clean(remember[1].replace(/[.!]+$/, ""), 300) };
  const forget = FORGET.exec(value);
  if (forget) return { type: "forget", text: clean(forget[1].replace(/[.!?]+$/, ""), 200) };
  return null;
}

// The facts a message states, without a command
function extractFacts(text) {
  const found = [];
  for (const rule of FACT_RULES) {
    const match = rule.pattern.exec(String(text || ""));
    if (match) found.push({ kind: rule.kind, key: rule.key, text: rule.text(match) });
  }
  return found;
}

// Adds or replaces facts by key; returns the facts that were new or changed
function upsertFacts(memory, facts, { source = "chat", at } = {}) {
  const changed = [];
  for (const fact of facts) {
    const text = clean(fact.text, 300);
    if (!text) continue;
    const key = fact.key || `note:${text.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60)}`;
    const existing = memory.facts.find((item) => item.key === key);
    if (existing) {
      if (existing.text === text) continue;
      Object.assign(existing, { text, kind: fact.kind || existing.kind, source, updatedAt: nowIso(at) });
      changed.push(existing);
    } else {
      const added = { id: newId(), kind: fact.kind || "note", key, text, source, createdAt: nowIso(at), updatedAt: nowIso(at) };
      memory.facts.push(added);
      changed.push(added);
    }
  }
  // Oldest first out when full
  memory.facts.sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)));
  memory.facts.splice(0, Math.max(0, memory.facts.length - MAX_FACTS));
  return changed;
}

// Forgets the facts that mention every word of the phrase
function forgetFacts(memory, phrase) {
  const words = String(phrase || "").toLowerCase().split(/[^a-z0-9+#]+/).filter((word) => word.length > 1 && !["my", "the", "that", "about", "i", "am"].includes(word));
  if (!words.length) return [];
  const removed = memory.facts.filter((fact) => words.every((word) => fact.text.toLowerCase().includes(word)));
  memory.facts = memory.facts.filter((fact) => !removed.includes(fact));
  return removed;
}

// ---- Episodes --------------------------------------------------------------

const STOP = new Set("a an and are as at be by can could did do does for from has have how i in is it its me my of on or our please should so that the their them then there these they this those to us was we were what when where which who why will with would you your add make show tell give change want need".split(" "));

function topicsOf(texts, limit = 6) {
  const counts = new Map();
  for (const text of texts) {
    for (const word of String(text).toLowerCase().match(/[a-z][a-z0-9+#.]{2,}/g) || []) {
      if (STOP.has(word)) continue;
      counts.set(word, (counts.get(word) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([word]) => word);
}

const AGENT_DID = { "data-entry": "prepared portfolio entries", design: "changed designs", qa: "answered questions", supervisor: "chatted", memory: "updated memory" };

function summarizeEpisode(episode) {
  const asked = episode.turns.map((turn) => clean(turn.user, 80)).filter(Boolean);
  const did = [...new Set(episode.turns.map((turn) => AGENT_DID[turn.agent]).filter(Boolean))];
  const first = asked.slice(0, 3).map((text) => `"${text}"`).join(", ");
  return clean(`${asked.length} message${asked.length === 1 ? "" : "s"}${first ? `: ${first}${asked.length > 3 ? "…" : ""}` : ""}${did.length ? `. The agents ${did.join(", ")}.` : ""}`, 600);
}

function closeEpisode(episode) {
  if (!episode || !episode.open) return;
  episode.open = false;
  episode.summary = summarizeEpisode(episode);
  episode.topics = topicsOf(episode.turns.map((turn) => turn.user));
}

// Records one turn: facts it states, and the conversation it belongs to.
// Returns { facts: the facts it added or changed, episode }
function observeTurn(memory, { userText, agent = "", reply = "", at = Date.now() }) {
  const facts = upsertFacts(memory, extractFacts(userText), { source: "chat", at });
  const last = memory.episodes[memory.episodes.length - 1];
  let episode = last;
  if (!last || !last.open || at - new Date(last.endedAt).getTime() > EPISODE_GAP_MS) {
    closeEpisode(last);
    episode = { id: newId(), startedAt: nowIso(at), endedAt: nowIso(at), open: true, turns: [], agents: [], topics: [], summary: "" };
    memory.episodes.push(episode);
  }
  episode.turns.push({ user: clean(userText, 300), agent, reply: clean(reply, 300), at: nowIso(at) });
  episode.turns.splice(0, Math.max(0, episode.turns.length - MAX_EPISODE_TURNS));
  episode.endedAt = nowIso(at);
  if (agent && !episode.agents.includes(agent)) episode.agents.push(agent);
  // Kept current, so an open episode can be recalled too
  episode.summary = summarizeEpisode(episode);
  episode.topics = topicsOf(episode.turns.map((turn) => turn.user));
  memory.episodes.splice(0, Math.max(0, memory.episodes.length - MAX_EPISODES));
  return { facts, episode };
}

// Ends the current conversation (the user cleared the chat)
function endEpisode(memory) {
  closeEpisode(memory.episodes[memory.episodes.length - 1]);
}

// ---- Recall ----------------------------------------------------------------

const daysAgo = (iso, at) => Math.max(0, (at - new Date(iso).getTime()) / 86400000);
const recency = (iso, at) => 0.5 ** (daysAgo(iso, at) / RECENCY_HALF_LIFE_DAYS);

// Past episodes for a query: BM25 relevance (rank-normalized) blended with an
// exponential recency decay; with no query, simply the latest ones
function recallEpisodes(memory, query = "", { k = 3, at = Date.now(), excludeOpen = true } = {}) {
  const episodes = memory.episodes.filter((episode) => !(excludeOpen && episode.open) && episode.summary);
  if (!episodes.length) return [];
  const docs = episodes.map((episode) => ({ pageContent: `${episode.summary} ${episode.topics.join(" ")}` }));
  const ranked = query ? bm25Index(docs)(query, episodes.length) : [];
  const relevance = new Map(ranked.map((index, rank) => [index, 1 - rank / Math.max(1, ranked.length)]));
  return episodes
    .map((episode, index) => ({
      episode,
      relevance: relevance.get(index) || 0,
      score: (query ? 0.7 * (relevance.get(index) || 0) : 0) + (query ? 0.3 : 1) * recency(episode.endedAt, at)
    }))
    .filter((item) => !query || item.relevance > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map(({ episode, score }) => ({ id: episode.id, when: episode.startedAt, summary: episode.summary, topics: episode.topics, score: Number(score.toFixed(3)) }));
}

// Facts for a query: preferences and goals always (they shape every answer),
// notes when they share words with the query
function recallFacts(memory, query = "", { k = 8 } = {}) {
  const always = memory.facts.filter((fact) => fact.kind !== "note");
  const notes = memory.facts.filter((fact) => fact.kind === "note");
  const hits = query && notes.length ? bm25Index(notes.map((fact) => ({ pageContent: fact.text })))(query, k).map((index) => notes[index]) : [];
  return [...always, ...hits].slice(-k).map((fact) => ({ id: fact.id, kind: fact.kind, text: fact.text }));
}

// ---- Short-term context ----------------------------------------------------

// The last turns of the thread inside the budget, newest kept first; older
// user messages are folded into one summary line
function shortTermContext(messages = [], { turns = RECENT_TURNS, budget = RECENT_BUDGET } = {}) {
  const list = messages.filter((message) => message && message.text && ["user", "assistant"].includes(message.role));
  const recent = [];
  let used = 0;
  for (let index = list.length - 1; index >= 0 && recent.length < turns * 2; index -= 1) {
    const text = clean(list[index].text, 600);
    if (used + text.length > budget && recent.length) break;
    used += text.length;
    recent.unshift({ role: list[index].role, text });
  }
  const older = list.slice(0, list.length - recent.length).filter((message) => message.role === "user");
  const summary = older.length ? `Earlier in this chat the user asked about: ${topicsOf(older.map((message) => message.text), 8).join(", ") || "other things"}.` : "";
  return { recent, summary, chars: used };
}

// A short follow-up ("which of those used Python?", "and the second one?")
// leans on the previous question; for retrieval, its key words are added
const FOLLOW_UP = /\b(those|these|them|that one|this one|the (?:first|second|third|last|other) one|it|they|their|same)\b|^\s*(?:and|what about|how about|also)\b/i;

function resolveFollowUp(text, recent = []) {
  const value = String(text || "").trim();
  if (!FOLLOW_UP.test(value) || value.split(/\s+/).length > 14) return { text: value, rewritten: false };
  const previous = [...recent].reverse().find((message) => message.role === "user" && message.text.trim() !== value);
  if (!previous) return { text: value, rewritten: false };
  const carried = topicsOf([previous.text], 5).filter((word) => !value.toLowerCase().includes(word));
  return carried.length ? { text: `${value} (${carried.join(" ")})`, rewritten: true, carried } : { text: value, rewritten: false };
}

// What the agents get each turn
function contextFor(memory, query, messages, { at = Date.now() } = {}) {
  const short = shortTermContext(messages);
  return {
    facts: recallFacts(memory, query),
    episodes: recallEpisodes(memory, query, { at }),
    recent: short.recent,
    earlier: short.summary
  };
}

// What the memory page shows
function memoryView(memory) {
  return {
    facts: [...memory.facts].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).map(({ id, kind, text, source, createdAt, updatedAt }) => ({ id, kind, text, source, createdAt, updatedAt })),
    episodes: [...memory.episodes].reverse().map(({ id, startedAt, endedAt, open, summary, topics, agents, turns }) => ({ id, startedAt, endedAt, open: Boolean(open), summary, topics, agents, turns: turns.length })),
    limits: { facts: MAX_FACTS, episodes: MAX_EPISODES, episodeGapMinutes: EPISODE_GAP_MS / 60000, recentTurns: RECENT_TURNS, recentBudgetChars: RECENT_BUDGET, recencyHalfLifeDays: RECENCY_HALF_LIFE_DAYS }
  };
}

function removeFact(memory, id) {
  const before = memory.facts.length;
  memory.facts = memory.facts.filter((fact) => fact.id !== id);
  return memory.facts.length < before;
}

function removeEpisode(memory, id) {
  const before = memory.episodes.length;
  memory.episodes = memory.episodes.filter((episode) => episode.id !== id);
  return memory.episodes.length < before;
}

module.exports = {
  emptyMemory,
  normalizeMemory,
  memoryCommand,
  extractFacts,
  upsertFacts,
  forgetFacts,
  observeTurn,
  endEpisode,
  recallEpisodes,
  recallFacts,
  shortTermContext,
  resolveFollowUp,
  contextFor,
  memoryView,
  removeFact,
  removeEpisode,
  topicsOf
};
