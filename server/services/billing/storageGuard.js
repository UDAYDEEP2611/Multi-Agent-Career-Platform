const { planOf } = require("./accountPlan");
const { usageOf, reserve, reservedFor, forgetUsage, storageSummary } = require("./storageUsage");

// Checks every request that can add data against the person's plan, before
// it runs (middleware/authMiddleware.js):
//
//   persistent: adds saved data (a new entry, an upload, a chat message).
//               Refused when it would pass the plan's storage.
//   temporary:  makes a temporary result (a match report, a resume, an
//               interview set). Checked against the separate temporary
//               allowance and item count instead.
//   free:       adds nothing that's kept, or checks for itself (saving for
//               review, unlocking a page)
//
// Over the quota (after a downgrade, say), people can still read, export and
// delete everything. Small edits (moving a job card, a visibility switch, at
// most SMALL_EDIT_BYTES) still work, so they can tidy up; nothing that adds
// more does.

const SMALL_EDIT_BYTES = 512;
// What a temporary result is counted as before it's made
const TEMPORARY_ESTIMATE = 32 * 1024;

const ROUTES = [
  ["temporary", "POST", /^\/api\/resume\/(compare|generate|revise)\/?$/],
  ["temporary", "POST", /^\/api\/cover-letter\/?$/],
  ["temporary", "POST", /^\/api\/career-prep\/(interview|study|plans)\/?$/],
  ["temporary", "POST", /^\/api\/career-prep\/interview\/[^/]+\/answer\/?$/],
  ["free", "POST", /^\/api\/resume\/(match|summary-fit|job-info|job-from-url)\/?$/],
  ["free", "POST", /^\/api\/career-prep\/ask\/?$/],
  ["free", "POST", /^\/api\/chat\/feedback\/?$/],
  ["free", "*", /^\/api\/saved(\/|$)/],
  ["free", "*", /^\/api\/documents\/[^/]+\/restore\/?$/],
  ["free", "*", /^\/api\/account(\/|$)/],
  ["free", "*", /^\/api\/mcp(\/|$)/]
];

const WRITES = new Set(["POST", "PUT", "PATCH"]);

function classify(method, path) {
  if (!WRITES.has(method)) return "free";
  const match = ROUTES.find(([, routeMethod, pattern]) => (routeMethod === "*" || routeMethod === method) && pattern.test(path));
  return match ? match[0] : "persistent";
}

const incomingBytes = (req) => Math.max(0, Number(req.headers["content-length"]) || 0);

const full = (res, code, message, storage) => res.status(413).json({ success: false, code, message, storage });

const mb = (bytes) => `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;

async function storageGuard(req, res, next) {
  const kind = classify(req.method, req.originalUrl.split("?")[0]);
  const userId = String(req.session.userId);

  // Anything that changes data makes the next measurement read again
  if (req.method !== "GET" && req.method !== "HEAD") res.on("finish", () => forgetUsage(userId));
  if (kind === "free") return next();

  try {
    const [{ limits }, usage] = await Promise.all([planOf(req), usageOf(userId)]);
    const held = reservedFor(userId, usage.measuredAt);
    const size = incomingBytes(req);
    const summary = () => storageSummary(usage, limits);

    if (kind === "persistent") {
      const used = usage.persistentBytes + held.persistent;
      const small = req.method !== "POST" && size <= SMALL_EDIT_BYTES;
      if (used >= limits.storageBytes && !small) {
        return full(res, "STORAGE_FULL", `Your ${mb(limits.storageBytes)} of storage is full. Delete something you no longer need, or upgrade to Pro for 15 MB.`, summary());
      }
      if (used + size > limits.storageBytes && !small) {
        return full(res, "STORAGE_FULL", `This needs ${mb(size)}, and you have ${mb(Math.max(0, limits.storageBytes - used))} left of your ${mb(limits.storageBytes)}. Free up some space first.`, summary());
      }
      const release = reserve(userId, { persistent: size });
      res.on("finish", release);
      res.on("close", release);
      return next();
    }

    // Temporary results have their own, smaller space and a count
    const estimate = Math.max(size, TEMPORARY_ESTIMATE);
    const creates = !/\/answer\/?$/.test(req.path);
    if (creates && usage.temporaryItems + held.items >= limits.temporaryItems) {
      return full(res, "TEMPORARY_FULL", `You have ${limits.temporaryItems} unsaved results. Save the ones you want to keep or delete some, or wait for older ones to expire.`, summary());
    }
    if (usage.temporaryBytes + held.temporary + estimate > limits.temporaryBytes) {
      return full(res, "TEMPORARY_FULL", `Your space for unsaved results (${mb(limits.temporaryBytes)}) is full. Save or delete some, or wait for older ones to expire.`, summary());
    }
    const release = reserve(userId, { temporary: estimate, items: creates ? 1 : 0 });
    res.on("finish", release);
    res.on("close", release);
    return next();
  } catch (error) {
    console.error("Storage check error:", error);
    return res.status(500).json({ success: false, message: "We couldn't check your storage. Please try again." });
  }
}

module.exports = { storageGuard, classify, SMALL_EDIT_BYTES, TEMPORARY_ESTIMATE };
