// The site's creator: accounts listed in CREATOR_EMAILS (comma-separated, in
// .env and on the host, never in the code) switch between plans freely and
// are never charged.
//
// An email only counts once it is verified (signed in with Google at least
// once), so nobody can claim it by registering that address with a password.
// Taking an address off the list ends its creator plan on the next request.
//
// An admin can also make any account a creator from the admin console
// (isCreator on the account), whatever its email. Admins themselves are
// creators: they run the site, and use it as users too.

const creatorEmails = (env = process.env) => new Set(
  String(env.CREATOR_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)
);

// Listed in CREATOR_EMAILS, with the email verified
const listedCreator = (user, env = process.env) => Boolean(
  user?.email &&
  user.isEmailVerified === true &&
  creatorEmails(env).has(String(user.email).trim().toLowerCase())
);

// user: { role, email, isEmailVerified, isCreator }
const isCreator = (user, env = process.env) =>
  user?.role === "admin" || user?.isCreator === true || listedCreator(user, env);

// The subscription that counts: a creator plan held by an account that is no
// longer a creator falls back to Free
function checkedSubscription(user, env = process.env) {
  const subscription = user?.subscription || null;
  if (subscription?.source === "creator" && !isCreator(user, env)) {
    return { ...subscription, plan: "free", source: "none" };
  }
  return subscription;
}

module.exports = { creatorEmails, listedCreator, isCreator, checkedSubscription };
