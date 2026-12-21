// Project-wide limits, settable in .env. Defaults: 10 accounts sharing
// 200 MB, so 20 MB each.
const MB = 1024 * 1024;

const maxUsers = () => Number(process.env.MAX_USERS) || 10;

// Guest accounts are counted apart from maxUsers: at most this many at once,
// each lasting guestHours
const maxGuests = () => Number(process.env.MAX_GUESTS) || 3;
const guestHours = () => Number(process.env.GUEST_HOURS) || 24;

const storageLimits = () => {
  const totalMb = Number(process.env.STORAGE_LIMIT_MB) || 200;

  return {
    totalBytes: totalMb * MB,
    perUserBytes: (Number(process.env.USER_STORAGE_LIMIT_MB) || totalMb / maxUsers()) * MB
  };
};

module.exports = { maxUsers, maxGuests, guestHours, storageLimits };
