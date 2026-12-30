import accounts from "./demoAccounts.json";
import { GUEST, browserUsers, forgetStores, guestEnded, newId, savedBytes, storeFor } from "./demoStore";

// The admin's Overview, Databases, Storage and System pages, worked out live
// from the demo data instead of a recording, so they change as visitors
// edit. Each demo account stands for a user database, as on the server
// (utils/userDatabase.js), with one collection per kind of record. Sizes are
// the records' JSON size, as kept in this browser.

const MAIN = "uuv_demo";
const PREFIX = "user_db_";
// Browsers give a site about 5 MB of localStorage
const LIMITS = { totalBytes: 5 * 1024 * 1024, perUserBytes: 1024 * 1024 };
const startedAt = Date.now();

const listAt = (store, key) => (Array.isArray(store[`/api/${key}`]?.[key]) ? store[`/api/${key}`][key] : []);
const values = (value) => (Array.isArray(value) ? value : Object.values(value || {}));
const one = (value) => (value ? [value] : []);

// The collections in a user database (server/models/userModels.js), and where
// the demo keeps each one's records
const USER_COLLECTIONS = [
  ["profiles", (store) => one(store["/api/profile"]?.profile)],
  ["summaries", (store) => one(store["/api/summary"]?.summary?.content ? store["/api/summary"].summary : null)],
  ["hero_summaries", (store) => values(store.heroSummaries)],
  ["drafts", (store) => Object.keys(store).filter((key) => key.startsWith("/api/drafts")).flatMap((key) => store[key]?.drafts || [])],
  ["custom_designs", (store) => store["/api/custom-designs"]?.designs || []],
  ["chat_threads", (store) => one(store.chatThread?.messages?.length ? store.chatThread : null)],
  ["agent_memory", (store) => one(store.agentMemory)],
  ["knowledge_documents", (store) => store.knowledgeDocs || []],
  ["intent_events", (store) => store.intentEvents || []],
  ["resume_settings", (store) => one(store["/api/resume-settings"]?.settings)],
  ["experiences", (store) => listAt(store, "experiences")],
  ["educations", (store) => listAt(store, "educations")],
  ["projects", (store) => listAt(store, "projects")],
  ["user_skills", (store) => listAt(store, "skills")],
  ["certifications", (store) => listAt(store, "certifications")],
  ["recommendations", (store) => listAt(store, "recommendations")],
  ["volunteering", (store) => listAt(store, "volunteering")],
  ["activity_achievements", (store) => listAt(store, "achievements")],
  ["interests", (store) => listAt(store, "interests")],
  ["publications", (store) => listAt(store, "publications")],
  ["patents", (store) => listAt(store, "patents")],
  ["courses", (store) => listAt(store, "courses")],
  ["languages", (store) => listAt(store, "languages")],
  ["test_scores", (store) => listAt(store, "testScores")],
  ["job_applications", (store) => listAt(store, "applications")],
  ["resume_match_logs", (store) => [...(store.jobLogs || []), ...(store["/api/resume/match-logs"]?.logs || [])]]
];

const sizeOf = (records) => (records.length ? new Blob([JSON.stringify(records)]).size : 0);

function collectionStats(name, records) {
  const dataBytes = sizeOf(records);
  return { name, records: records.length, dataBytes, storageBytes: dataBytes, indexBytes: 0, totalBytes: dataBytes };
}

// The accounts with a database: every sample person, the accounts made in
// this browser, and the guest while its account lasts
async function liveAccounts() {
  const found = [];
  const made = browserUsers().map((user) => ({ id: user.id, role: "user" }));
  for (const account of [...accounts, ...made]) {
    if (account.guest && !savedBytes(GUEST)) continue;
    const store = await storeFor(account.id);
    if (account.guest && guestEnded(store)) continue;
    found.push({ ...account, store, user: store["/api/auth/me"]?.user || {} });
  }
  return found;
}

function userDatabase({ id, store, user }) {
  const collections = USER_COLLECTIONS.map(([name, read]) => collectionStats(name, read(store)));
  const dataBytes = collections.reduce((sum, item) => sum + item.dataBytes, 0);
  return {
    name: `${PREFIX}${user.id || id}`,
    kind: "user",
    userId: user.id || id,
    owner: { id: user.id || id, username: user.username || id, email: user.email || "" },
    collections,
    records: collections.reduce((sum, item) => sum + item.records, 0),
    dataBytes,
    totalBytes: dataBytes
  };
}

function readIncidents() {
  try {
    return JSON.parse(localStorage.getItem("uuv-demo-mcp-incidents")) || [];
  } catch {
    return [];
  }
}

// The main database: accounts, this browser's session, MCP tokens and
// incidents, the admin audit log. Contact messages and sign-ups go to the
// AI proxy, not here.
function mainDatabase(live, adminStore) {
  const users = live.map(({ user }) => user);
  const audit = adminStore?.["/api/admin/audit?limit=500"]?.entries || [];
  const collections = [
    collectionStats("users", users),
    collectionStats("sessions", [{ account: "this browser" }]),
    collectionStats("mcp_tokens", live.flatMap(({ store }) => (store.mcpTokens || []).map((doc) => ({ ...doc, hash: undefined })))),
    collectionStats("mcp_incidents", values(readIncidents())),
    collectionStats("admin_audit_log", audit),
    collectionStats("contact_messages", []),
    collectionStats("subscribers", []),
    collectionStats("skill_catalog", [])
  ];
  const dataBytes = collections.reduce((sum, item) => sum + item.dataBytes, 0);
  return { name: MAIN, kind: "main", owner: null, collections, records: collections.reduce((sum, item) => sum + item.records, 0), dataBytes, totalBytes: dataBytes };
}

async function snapshot() {
  const live = await liveAccounts();
  const admin = live.find((account) => account.role === "admin");
  const main = mainDatabase(live, admin?.store);
  const users = live.filter((account) => account.role !== "admin").map(userDatabase);
  // The admin account has a database too, with no portfolio in it
  if (admin) users.push(userDatabase(admin));
  return { live, main, users };
}

export async function adminDataReply(method, area) {
  if (method !== "get") return null;

  if (area === "databases") {
    const { main, users } = await snapshot();
    return {
      success: true,
      main: { name: main.name, collections: main.collections.length, records: main.records, dataBytes: main.dataBytes, collectionCounts: main.collections.map(({ name, records }) => ({ name, records })) },
      usersWithoutDatabase: [],
      databases: users.map((db) => ({ name: db.name, userId: db.userId, sizeBytes: db.totalBytes, collections: db.collections.length, records: db.records, dataBytes: db.dataBytes, owner: db.owner, orphaned: false }))
    };
  }

  if (area === "storage") {
    const { main, users } = await snapshot();
    const databases = [main, ...users];
    return { success: true, limits: LIMITS, usedBytes: databases.reduce((sum, db) => sum + db.totalBytes, 0), databases };
  }

  if (area === "system") {
    const { live } = await snapshot();
    const memory = performance.memory || {};
    return {
      success: true,
      server: {
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        nodeVersion: "none (runs in your browser)",
        platform: navigator.userAgentData?.platform || navigator.platform || "Browser",
        environment: "demo",
        memory: { rssBytes: memory.totalJSHeapSize || 0, heapUsedBytes: memory.usedJSHeapSize || 0, heapTotalBytes: memory.totalJSHeapSize || 0 }
      },
      database: { state: "connected", mongoVersion: "browser storage (no MongoDB in the demo)", mainDatabase: MAIN, userDatabasePrefix: PREFIX },
      cache: { preparedDatabases: live.map(({ id, user }) => `${PREFIX}${user.id || id}`) },
      aiSkillCheck: false
    };
  }

  return null;
}

// The overview's counts, kept live; the rest of the recording stays
export async function liveOverview(recorded) {
  const { live, main, users } = await snapshot();
  const people = live.map(({ user }) => user);
  const weekAgo = Date.now() - 7 * 86400000;
  return {
    ...recorded,
    users: {
      ...recorded?.users,
      total: people.filter((user) => !user.isGuest).length,
      guests: people.filter((user) => user.isGuest).length,
      admins: people.filter((user) => user.role === "admin").length,
      newThisWeek: people.filter((user) => Date.parse(user.createdAt) > weekAgo).length
    },
    sessions: { active: 1, signedInUsers: 1 },
    databases: {
      userDatabases: users.length,
      orphaned: 0,
      totalSizeBytes: [main, ...users].reduce((sum, db) => sum + db.totalBytes, 0),
      main: { name: main.name, collections: main.collections.length, records: main.records, dataBytes: main.dataBytes }
    },
    server: { uptimeSeconds: Math.round((Date.now() - startedAt) / 1000), cachedDatabases: users.length }
  };
}

// POST /api/admin/system/clear-cache: drops the other accounts' loaded data,
// and logs it, as the server logs clearing its database cache
export function clearCacheReply(account, adminStore) {
  const cleared = forgetStores(account);
  const audit = (adminStore["/api/admin/audit?limit=500"] ||= { success: true, entries: [] });
  audit.entries.unshift({
    _id: newId(),
    createdAt: new Date().toISOString(),
    adminUsername: adminStore["/api/auth/me"]?.user?.username || account,
    action: "Clear database cache",
    target: "",
    details: `${cleared} entries cleared`
  });
  return { success: true, cleared };
}
