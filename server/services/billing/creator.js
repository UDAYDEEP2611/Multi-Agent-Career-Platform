// The site's creator: accounts listed in CREATOR_EMAILS (comma-separated, in
// .env and on the host, never in the code) switch between plans freely and
// are never charged.
//
// An email only counts once it is verified (signed in with Google at least
// once), so nobody can claim it by registering that address with a password.
// Taking an address off the list ends its creator plan on the next request.

const creatorEmails = (env = process.env) => new Set(
  String(env.CREATOR_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)
);

// user: { email, isEmailVerified }
const isCreator = (user, env = process.env) => Boolean(
  user?.email &&
  user.isEmailVerified === true &&
  creatorEmails(env).has(String(user.email).trim().toLowerCase())
);

// The subscription that counts: a creator plan held by an account that is no
// longer a creator falls back to Free
function checkedSubscription(user, env = process.env) {
  const subscription = user?.subscription || null;
  if (subscription?.source === "creator" && !isCreator(user, env)) {
    return { ...subscription, plan: "free", source: "none" };
  }
  return subscription;
}

module.exports = { creatorEmails, isCreator, checkedSubscription };
