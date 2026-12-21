const mongoose = require("mongoose");
const User = require("../models/User");
const { userDbName, forgetUserDatabase } = require("./userDatabase");
const { deleteSessionsForUser } = require("./sessionRecords");

// Guest accounts: tried without signing up, then deleted with everything in
// them. Their portfolio data, files and activity log all live in their own
// database, so dropping it removes the lot.

const SWEEP_MINUTES = 15;

const isExpired = (user) => Boolean(user?.isGuest && user.expiresAt && user.expiresAt.getTime() <= Date.now());

// Deletes a guest account, its database and its sessions
async function removeGuest(userId) {
  const user = await User.findOneAndDelete({ _id: userId, isGuest: true });
  if (!user) return false;

  await mongoose.connection.client.db(userDbName(user._id)).dropDatabase();
  forgetUserDatabase(user._id);
  try {
    await deleteSessionsForUser(user._id);
  } catch (error) {
    console.error("Guest session cleanup failed:", error);
  }
  return true;
}

// Deletes every guest account past its time; returns how many
async function removeExpiredGuests() {
  const expired = await User.find({ isGuest: true, expiresAt: { $lte: new Date() } }, { _id: 1 }).lean();
  let removed = 0;
  for (const { _id } of expired) {
    try {
      if (await removeGuest(_id)) removed += 1;
    } catch (error) {
      console.error("Removing an expired guest failed:", error);
    }
  }
  return removed;
}

// Runs the clean-up now and every SWEEP_MINUTES (server.js)
function startGuestSweep() {
  const sweep = () => removeExpiredGuests().catch((error) => console.error("Guest clean-up failed:", error));
  sweep();
  return setInterval(sweep, SWEEP_MINUTES * 60 * 1000).unref();
}

module.exports = { isExpired, removeGuest, removeExpiredGuests, startGuestSweep };
