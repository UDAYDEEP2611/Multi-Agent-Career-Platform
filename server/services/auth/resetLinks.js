const crypto = require("crypto");

// The rules for password reset links, shared by the server
// (controllers/passwordResetController.js) and the demo, which runs them in
// the browser (client/src/demo/demoPasswordReset.js).
//
// A link carries a random token; only its SHA-256 hash is kept. The latest
// RESET_LINKS links each work for RESET_MINUTES, so asking twice doesn't
// break the first email; using any one of them ends them all.

const RESET_MINUTES = 60;
const RESET_LINKS = 3;

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const newToken = () => {
  const token = crypto.randomBytes(32).toString("hex");
  return { token, hash: hashToken(token) };
};

const isToken = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

const isLive = (link, now = Date.now()) => new Date(link.expiresAt).getTime() > now;

// The links kept after a new one: unexpired ones, the newest few
const withNewLink = (links, hash, now = Date.now()) => [
  ...(links || []).filter((link) => isLive(link, now)),
  { hash, expiresAt: new Date(now + RESET_MINUTES * 60 * 1000) }
].slice(-RESET_LINKS);

// True if token belongs to one of links and hasn't expired
const hasLiveLink = (links, token, now = Date.now()) =>
  isToken(token) && (links || []).some((link) => link.hash === hashToken(token) && isLive(link, now));

const passwordProblem = (password, confirmPassword) => {
  if (typeof password !== "string" || typeof confirmPassword !== "string" || !password) {
    return "Enter and confirm your new password";
  }
  if (password.length < 12 || password.length > 72) {
    return "Password must be between 12 and 72 characters";
  }
  if (password !== confirmPassword) return "Passwords do not match";
  return null;
};

const resetLink = (clientUrl, token) => `${String(clientUrl).replace(/\/$/, "")}/reset-password?token=${token}`;

// The email's words, for mailer.buttonEmail
const resetEmail = ({ username, link }) => ({
  subject: "Reset your password",
  greeting: `Hi ${username},`,
  intro: "We received a request to reset the password for your UltraUnityVerse account.",
  buttonLabel: "Reset password",
  link,
  outro: `This link expires in ${RESET_MINUTES} minutes. If you didn't ask for this, ignore this email; your password won't change.`
});

const MESSAGES = {
  sent: "If an account uses that email, we've sent a link to reset the password. Check your inbox and spam folder.",
  badEmail: "Enter a valid email address",
  failed: "This reset link is invalid or has expired. Request a new one.",
  done: "Your password has been reset. Sign in with your new password."
};

const isEmail = (value) => typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

module.exports = {
  RESET_MINUTES,
  RESET_LINKS,
  MESSAGES,
  hashToken,
  newToken,
  isToken,
  isEmail,
  withNewLink,
  hasLiveLink,
  passwordProblem,
  resetLink,
  resetEmail
};
