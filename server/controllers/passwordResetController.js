const bcrypt = require("bcryptjs");
const User = require("../models/User");
const { sendMail, buttonEmail } = require("../services/mailer");
const { recordAuthEvent } = require("../utils/activityLog");
const { deleteSessionsForUser, deleteOtherSessions } = require("../utils/sessionRecords");
const {
  MESSAGES, hashToken, newToken, isToken, isEmail, withNewLink, passwordProblem, resetLink, resetEmail
} = require("../services/auth/resetLinks");

// Forgotten passwords, by the rules in services/auth/resetLinks.js (the
// demo runs the same rules in the browser). Signed-in users can also set a
// new password directly.

// A user with this reset link, still unexpired
const liveLink = (token) => ({
  resetPasswordTokens: { $elemMatch: { hash: hashToken(token), expiresAt: { $gt: new Date() } } }
});

const invalidLink = (res, message) => res.status(400).json({ success: false, message });

// POST /api/auth/forgot-password  { email }
// The reply is the same whether or not the email belongs to an account, so
// it can't be used to find out who has signed up.
const forgotPassword = async (req, res) => {
  const { email } = req.body || {};

  if (!isEmail(email)) return res.status(400).json({ success: false, message: MESSAGES.badEmail });

  const reply = () => res.json({ success: true, message: MESSAGES.sent });

  try {
    const user = await User.findOne({ email: email.trim().toLowerCase() }).select("username email role isDisabled +resetPasswordTokens");

    if (!user || user.isDisabled) return reply();

    const { token, hash } = newToken();

    await User.updateOne({ _id: user._id }, { $set: { resetPasswordTokens: withNewLink(user.resetPasswordTokens, hash) } });

    const mail = resetEmail({ username: user.username, link: resetLink(process.env.CLIENT_URL || "http://localhost:5173", token) });
    // Not awaited: a slow mail server shouldn't make known emails reply
    // slower than unknown ones
    sendMail({ to: user.email, subject: mail.subject, ...buttonEmail(mail) }).catch((error) => console.error("Reset email error:", error));

    if (user.role !== "admin") await recordAuthEvent(req, user._id, "password_reset_requested");

    return reply();
  } catch (error) {
    console.error("Forgot password error:", error);
    return res.status(500).json({ success: false, message: "Unable to start the password reset" });
  }
};

const resetFailed = MESSAGES.failed;

// POST /api/auth/reset-password/check  { token }
// Lets the reset page say the link is dead before the user types a password
const checkResetToken = async (req, res) => {
  try {
    const { token } = req.body || {};
    if (!isToken(token)) return invalidLink(res, resetFailed);

    const exists = await User.exists({ ...liveLink(token), isDisabled: { $ne: true } });

    if (!exists) return invalidLink(res, resetFailed);
    return res.json({ success: true });
  } catch (error) {
    console.error("Check reset token error:", error);
    return res.status(500).json({ success: false, message: "Unable to check the reset link" });
  }
};

// POST /api/auth/reset-password  { token, password, confirmPassword }
const resetPassword = async (req, res) => {
  try {
    const { token, password, confirmPassword } = req.body || {};

    if (!isToken(token)) return invalidLink(res, resetFailed);

    const problem = passwordProblem(password, confirmPassword);
    if (problem) return res.status(400).json({ success: false, message: problem });

    const passwordHash = await bcrypt.hash(password, 12);

    // Proving the email this way also clears the PIN, for a forgotten one.
    // Matching on the token and clearing every link in one update means a
    // link can only be used once, even by two requests at the same moment
    const user = await User.findOneAndUpdate(
      { ...liveLink(token), isDisabled: { $ne: true } },
      {
        $set: { passwordHash, passwordChangedAt: new Date(), resetPasswordTokens: [], pinHash: null, pinFailures: 0, pinLockedUntil: null },
        $addToSet: { authProviders: "local" }
      },
      { returnDocument: "after" }
    );

    if (!user) return invalidLink(res, resetFailed);

    // Anyone signed in with the old password is signed out
    try {
      await deleteSessionsForUser(user._id);
    } catch (error) {
      console.error("Session cleanup after reset failed:", error);
    }

    if (user.role !== "admin") await recordAuthEvent(req, user._id, "password_reset");

    return res.json({ success: true, message: MESSAGES.done });
  } catch (error) {
    console.error("Reset password error:", error);
    return res.status(500).json({ success: false, message: "Unable to reset your password" });
  }
};

// POST /api/auth/change-password  { password, confirmPassword }  (signed in)
// This device stays signed in; every other session is signed out.
const changePassword = async (req, res) => {
  try {
    const { password, confirmPassword } = req.body || {};

    const problem = passwordProblem(password, confirmPassword);
    if (problem) return res.status(400).json({ success: false, message: problem });

    const passwordHash = await bcrypt.hash(password, 12);
    const changedAt = new Date();

    const user = await User.findByIdAndUpdate(
      req.session.userId,
      {
        $set: { passwordHash, passwordChangedAt: changedAt, resetPasswordTokens: [] },
        $addToSet: { authProviders: "local" }
      },
      { returnDocument: "after" }
    );

    if (!user) return res.status(401).json({ success: false, message: "User no longer exists" });

    // Sessions started before passwordChangedAt stop working
    // (middleware/requireSignedIn.js), so this one counts as started now
    req.session.device = { ...req.session.device, signedInAt: changedAt.toISOString() };

    try {
      await deleteOtherSessions(user._id, req.sessionID);
    } catch (error) {
      console.error("Session cleanup after password change failed:", error);
    }

    if (user.role !== "admin") await recordAuthEvent(req, user._id, "password_changed");

    return req.session.save((error) => {
      if (error) console.error("Session save after password change failed:", error);
      return res.json({ success: true, message: "Your password has been changed. Other devices were signed out." });
    });
  } catch (error) {
    console.error("Change password error:", error);
    return res.status(500).json({ success: false, message: "Unable to change your password" });
  }
};

module.exports = {
  changePassword,
  forgotPassword,
  checkResetToken,
  resetPassword
};
