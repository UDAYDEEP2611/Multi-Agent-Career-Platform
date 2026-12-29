const bcrypt = require("bcryptjs");
const User = require("../models/User");
const ActivityLog = require("../models/ActivityLog");
const { recordAuthEvent } = require("../utils/activityLog");
const { verifyGoogleCredential } = require("../services/googleAuth");
const { listSessions, deleteOtherSessions } = require("../utils/sessionRecords");
const { userDbName } = require("../utils/userDatabase");
const { storageLimits, describeDatabase } = require("../utils/databaseStorage");
const { PIN_LENGTH, MAX_PIN_FAILURES, PIN_LOCK_MINUTES, LOCKED_AREAS, pinProblem, isPinShaped } = require("../services/auth/pinRules");

// The locked pages (Activity Log, Agent Memory, Knowledge Docs, MCP Access)
// open for this long (per session) after two checks: the account password
// (or the connected Google account), then the user's 4-digit PIN
// (services/auth/pinRules.js). The first time, the user sets the PIN.
const UNLOCK_MINUTES = 10;
// A Google confirmation must be this fresh to open them
const GOOGLE_FRESH_SECONDS = 5 * 60;

const lockStatus = (req) => {
  const until = req.session.secureUnlockedUntil || 0;
  return until > Date.now()
    ? { unlocked: true, unlockedUntil: new Date(until).toISOString() }
    : { unlocked: false, unlockedUntil: null };
};

// Lets a request through only while the pages are unlocked. A guest account
// has no password to confirm, and only lasts a day, so its pages are open.
exports.requireUnlocked = (req, res, next) => {
  if (req.accountIsGuest || lockStatus(req).unlocked) return next();

  return res.status(423).json({
    success: false,
    locked: true,
    message: "This page is locked. Confirm it's you with your password and PIN to open it."
  });
};

const pinLockedFor = (user) => {
  const until = user?.pinLockedUntil ? new Date(user.pinLockedUntil).getTime() : 0;
  return until > Date.now() ? Math.ceil((until - Date.now()) / 60000) : 0;
};

// GET /api/account/lock
exports.getLock = async (req, res) => {
  try {
    const user = await User.findById(req.session.userId).select("+passwordHash +pinHash +pinLockedUntil googleId isGuest").lean();
    return res.json({
      success: true,
      unlockMinutes: UNLOCK_MINUTES,
      areas: LOCKED_AREAS,
      // How this account can confirm it's them
      hasPassword: Boolean(user?.passwordHash),
      hasGoogle: Boolean(user?.googleId),
      // No PIN yet: the first unlock sets one
      hasPin: Boolean(user?.pinHash),
      pinLength: PIN_LENGTH,
      pinLockedMinutes: pinLockedFor(user),
      ...(user?.isGuest ? { unlocked: true, unlockedUntil: null, isGuest: true } : lockStatus(req))
    });
  } catch (error) {
    console.error("Lock status error:", error);
    return res.status(500).json({ success: false, message: "Unable to check the lock" });
  }
};

// Step one: the password, or a fresh Google confirmation for the account's
// own Google account. { user } or { status, message }
async function confirmIdentity(req, { password, credential }, what) {
  const user = await User.findById(req.session.userId).select("+passwordHash +pinHash +pinFailures +pinLockedUntil googleId");
  if (!user) return { status: 401, message: "Sign in again" };

  if (credential !== undefined) {
    const google = await verifyGoogleCredential(credential);
    const fresh = google && Date.now() / 1000 - google.issuedAt <= GOOGLE_FRESH_SECONDS;
    if (!user.googleId || !fresh || google.googleId !== user.googleId) {
      await recordAuthEvent(req, user._id, "unlock_failed", `Google confirmation ${what} failed`);
      return { status: 401, message: "That Google account couldn't confirm it's you" };
    }
    return { user };
  }

  if (typeof password !== "string" || !password) return { status: 400, message: "Enter your password" };
  if (!user.passwordHash) return { status: 400, message: "This account has no password to check" };
  if (!(await bcrypt.compare(password, user.passwordHash))) {
    await recordAuthEvent(req, user._id, "unlock_failed", `Wrong password ${what}`);
    return { status: 401, message: "Incorrect password" };
  }
  return { user };
}

// Step two: the PIN. A wrong one counts; too many in a row and the PIN is
// refused for PIN_LOCK_MINUTES. null when it's right, else { status, message }
async function checkPin(req, user, pin, what) {
  if (!isPinShaped(pin)) return { status: 400, message: `Enter your ${PIN_LENGTH}-digit PIN` };
  if (await bcrypt.compare(pin, user.pinHash)) {
    if (user.pinFailures || user.pinLockedUntil) {
      user.pinFailures = 0;
      user.pinLockedUntil = null;
      await user.save();
    }
    return null;
  }
  user.pinFailures = (user.pinFailures || 0) + 1;
  const locking = user.pinFailures >= MAX_PIN_FAILURES;
  if (locking) {
    user.pinFailures = 0;
    user.pinLockedUntil = new Date(Date.now() + PIN_LOCK_MINUTES * 60 * 1000);
  }
  await user.save();
  await recordAuthEvent(req, user._id, "unlock_failed", `Wrong PIN ${what}`);
  return locking
    ? { status: 429, message: `Too many wrong PINs. Try again in ${PIN_LOCK_MINUTES} minutes, or reset your password by email to set a new PIN.` }
    : { status: 401, message: `Incorrect PIN (${MAX_PIN_FAILURES - user.pinFailures} ${MAX_PIN_FAILURES - user.pinFailures === 1 ? "try" : "tries"} left)` };
}

const refuse = (res, problem) => res.status(problem.status).json({ success: false, message: problem.message });

// POST /api/account/unlock  { password } or { credential }, plus { pin }, or
// { newPin } the first time (no PIN yet)
// The user is already signed in; the password (or the connected Google
// account) and then the PIN open the locked pages
exports.unlock = async (req, res) => {
  try {
    const body = req.body || {};
    // A locked-out PIN is refused before the password is even checked
    const current = await User.findById(req.session.userId).select("+pinLockedUntil").lean();
    const waiting = pinLockedFor(current);
    if (waiting) return res.status(429).json({ success: false, message: `Too many wrong PINs. Try again in ${waiting} minute${waiting === 1 ? "" : "s"}, or reset your password by email to set a new PIN.` });

    const identity = await confirmIdentity(req, body, "on the locked pages");
    if (identity.status) return refuse(res, identity);
    const { user } = identity;

    if (!user.pinHash) {
      // The first unlock sets the PIN
      if (body.newPin === undefined) return res.status(428).json({ success: false, needsPin: true, message: `Create a ${PIN_LENGTH}-digit PIN to finish` });
      const problem = pinProblem(body.newPin);
      if (problem) return res.status(400).json({ success: false, needsPin: true, message: problem });
      user.pinHash = await bcrypt.hash(body.newPin, 12);
      user.pinFailures = 0;
      user.pinLockedUntil = null;
      await user.save();
      await recordAuthEvent(req, user._id, "pin_set", "Set a PIN for the locked pages");
    } else {
      const wrong = await checkPin(req, user, body.pin, "on the locked pages");
      if (wrong) return refuse(res, wrong);
    }

    req.session.secureUnlockedUntil = Date.now() + UNLOCK_MINUTES * 60 * 1000;
    delete req.session.activityUnlockedUntil;
    await recordAuthEvent(req, user._id, "unlocked", "Opened the locked pages");
    return res.json({ success: true, ...lockStatus(req) });
  } catch (error) {
    console.error("Unlock error:", error);
    return res.status(500).json({ success: false, message: "Unable to unlock" });
  }
};

// POST /api/account/pin  { password } or { credential }, { pin, newPin }
// Changes the PIN: the password (or Google) and the current PIN first
exports.changePin = async (req, res) => {
  try {
    const body = req.body || {};
    const identity = await confirmIdentity(req, body, "changing the PIN");
    if (identity.status) return refuse(res, identity);
    const { user } = identity;
    if (!user.pinHash) return res.status(400).json({ success: false, message: "There's no PIN yet. Open a locked page to create one." });
    if (pinLockedFor(user)) return res.status(429).json({ success: false, message: "Too many wrong PINs. Try again later." });

    const wrong = await checkPin(req, user, body.pin, "changing the PIN");
    if (wrong) return refuse(res, wrong);
    const problem = pinProblem(body.newPin);
    if (problem) return res.status(400).json({ success: false, message: problem });
    if (body.newPin === body.pin) return res.status(400).json({ success: false, message: "Pick a new PIN that's different from the current one" });

    user.pinHash = await bcrypt.hash(body.newPin, 12);
    await user.save();
    await recordAuthEvent(req, user._id, "pin_changed", "Changed the PIN for the locked pages");
    return res.json({ success: true, message: "Your PIN is changed" });
  } catch (error) {
    console.error("PIN change error:", error);
    return res.status(500).json({ success: false, message: "Unable to change the PIN" });
  }
};

// POST /api/account/lock
exports.lock = (req, res) => {
  delete req.session.secureUnlockedUntil;
  delete req.session.activityUnlockedUntil;
  return res.json({ success: true, unlocked: false, unlockedUntil: null });
};

// GET /api/account/activity?kind=data|auth&limit=200
exports.getActivity = async (req, res) => {
  try {
    const filter = ["data", "auth"].includes(req.query.kind) ? { kind: req.query.kind } : {};
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 200, 1), 1000);

    const entries = await ActivityLog.find(filter, { userId: 0, __v: 0 })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    return res.json({ success: true, entries });
  } catch (error) {
    console.error("Activity error:", error);
    return res.status(500).json({ success: false, message: "Unable to load activity" });
  }
};

// GET /api/account/sessions  (where this account is signed in now)
exports.getSessions = async (req, res) => {
  try {
    const sessions = (await listSessions())
      .filter((session) => session.userId === String(req.session.userId))
      .map((session) => ({
        handle: session.handle,
        expires: session.expires,
        isCurrent: session.id === req.sessionID,
        userAgent: session.device?.userAgent || "",
        ip: session.device?.ip || "",
        signedInAt: session.device?.signedInAt || null
      }));

    return res.json({ success: true, sessions });
  } catch (error) {
    console.error("Account sessions error:", error);
    return res.status(500).json({ success: false, message: "Unable to load sessions" });
  }
};

// POST /api/account/sessions/sign-out-others
exports.signOutOthers = async (req, res) => {
  try {
    const ended = await deleteOtherSessions(req.session.userId, req.sessionID);
    await recordAuthEvent(req, req.session.userId, "signed_out_others", `${ended} other session(s) ended`);

    return res.json({ success: true, ended });
  } catch (error) {
    console.error("Sign out others error:", error);
    return res.status(500).json({ success: false, message: "Unable to sign out other sessions" });
  }
};

// GET /api/account/storage  (space this user's database takes)
exports.getStorage = async (req, res) => {
  try {
    const database = await describeDatabase(userDbName(req.session.userId));

    return res.json({
      success: true,
      limitBytes: storageLimits().perUserBytes,
      database
    });
  } catch (error) {
    console.error("Account storage error:", error);
    return res.status(500).json({ success: false, message: "Unable to read storage" });
  }
};
