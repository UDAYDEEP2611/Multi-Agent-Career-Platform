const User = require("../../models/User");
const { planOf } = require("./accountPlan");

// The daily allowance of Udovra requests (resume and letter writing, job
// matching, interview sets, answer reviews, chat). Each one can mean several
// model calls, so the plan sets how many a day; nothing is unlimited.
//
// Counted with one atomic update on the account, so requests sent at the same
// time can't slip past the limit.

const today = (now = new Date()) => now.toISOString().slice(0, 10);

// Next UTC midnight, when the allowance resets
const resetsAt = (now = new Date()) => {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return next;
};

// Takes one request from today's allowance -> { ok, used, limit }
async function takeUdovraRequest(userId, limit, now = new Date()) {
  const day = today(now);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const same = await User.findOneAndUpdate(
      { _id: userId, "usage.day": day, "usage.udovra": { $lt: limit } },
      { $inc: { "usage.udovra": 1 } },
      { returnDocument: "after", projection: { usage: 1 } }
    ).lean();
    if (same) return { ok: true, used: same.usage.udovra, limit };

    const fresh = await User.findOneAndUpdate(
      { _id: userId, "usage.day": { $ne: day } },
      { $set: { "usage.day": day, "usage.udovra": 1 } },
      { returnDocument: "after", projection: { usage: 1 } }
    ).lean();
    if (fresh) return { ok: true, used: 1, limit };
    // Another request started the day first: count against it
  }

  return { ok: false, used: limit, limit };
}

async function udovraUsage(userId, limit, now = new Date()) {
  const user = await User.findById(userId).select("usage").lean();
  const used = user?.usage?.day === today(now) ? user.usage.udovra : 0;
  return { used, limit, remaining: Math.max(0, limit - used), resetsAt: resetsAt(now) };
}

// Route guard for an expensive Udovra request. Tests skip it unless they
// turn it on (UDOVRA_METER=on), so suites can call these routes freely.
const meterUdovra = async (req, res, next) => {
  if (process.env.NODE_ENV === "test" && process.env.UDOVRA_METER !== "on") return next();

  try {
    const { limits } = await planOf(req);
    const taken = await takeUdovraRequest(req.session.userId, limits.udovraDaily);
    if (taken.ok) return next();

    return res.status(429).json({
      success: false,
      code: "UDOVRA_DAILY_LIMIT",
      limit: limits.udovraDaily,
      resetsAt: resetsAt(),
      message: `You've used today's ${limits.udovraDaily} Udovra requests. They reset at midnight UTC.`
    });
  } catch (error) {
    console.error("Udovra usage error:", error);
    return res.status(500).json({ success: false, message: "We couldn't check your Udovra allowance. Please try again." });
  }
};

module.exports = { meterUdovra, takeUdovraRequest, udovraUsage, today, resetsAt };
