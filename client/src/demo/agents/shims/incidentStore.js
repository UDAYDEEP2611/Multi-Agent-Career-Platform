// The server's mcp/incidentStore.js in the demo: the MCP incidents kept in
// this browser, shared by the demo accounts (the admin account reads them)

const KEY = "uuv-demo-mcp-incidents";

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

function write(items) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items.slice(-50)));
  } catch {
    // Without storage they last until the page reloads
  }
}

let items = read();
let next = items.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;

export async function listOpen() {
  return structuredClone(items.filter((item) => item.status !== "resolved"));
}

export async function list(limit = 50) {
  return structuredClone([...items].reverse().slice(0, limit));
}

export async function get(id) {
  return structuredClone(items.find((item) => item.id === String(id)) || null);
}

export async function create(doc) {
  const item = { ...doc, id: String(next++) };
  items.push(item);
  write(items);
  return structuredClone(item);
}

export async function update(id, set, entry) {
  const item = items.find((candidate) => candidate.id === String(id));
  if (!item) return;
  Object.assign(item, set || {});
  if (entry) item.timeline = [...(item.timeline || []), entry].slice(-100);
  write(items);
}
