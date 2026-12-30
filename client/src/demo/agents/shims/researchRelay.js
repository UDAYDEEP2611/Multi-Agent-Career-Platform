// The demo's Career Prep searches through the AI proxy (ai-proxy/, POST
// /research): Microsoft Learn doesn't reliably let browsers call it, and
// Brave needs the proxy's key. The other sources are called from the
// browser directly. Stands in for server/services/careerPrep/relay.js.
const PROXY = (import.meta.env.VITE_AI_PROXY_URL || "").replace(/\/$/, "");
const RELAYED = ["mslearn", "brave"];

let brave = false;
let checkedAt = 0;

export const relayFor = (sourceId) => {
  if (!PROXY || !RELAYED.includes(sourceId) || (sourceId === "brave" && !brave)) return null;
  return async (query, signal) => {
    const timeout = AbortSignal.timeout(10000);
    const response = await fetch(`${PROXY}/research`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: sourceId, query }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(body.error || `status ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return body;
  };
};

export const relayBrave = () => brave;

// Whether the proxy has whole-web search, checked at most once a minute
export async function refreshRelay() {
  if (!PROXY || Date.now() - checkedAt < 60000) return;
  checkedAt = Date.now();
  try {
    const response = await fetch(`${PROXY}/research`, { signal: AbortSignal.timeout(4000) });
    brave = response.ok && (await response.json()).brave === true;
  } catch {
    brave = false;
  }
}
