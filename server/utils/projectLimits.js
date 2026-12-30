// Project-wide limits, settable in .env. Defaults: 14 accounts in all,
// as 13 regular ones (admins included) and 1 guest. The 13 share 260 MB, so
// 20 MB each.
const MB = 1024 * 1024;

const maxUsers = () => Number(process.env.MAX_USERS) || 13;

// Guest accounts are counted apart from maxUsers: at most this many at once,
// each lasting guestHours
const maxGuests = () => Number(process.env.MAX_GUESTS) || 1;
const guestHours = () => Number(process.env.GUEST_HOURS) || 6;

const storageLimits = () => {
  const totalMb = Number(process.env.STORAGE_LIMIT_MB) || 260;

  return {
    totalBytes: totalMb * MB,
    perUserBytes: (Number(process.env.USER_STORAGE_LIMIT_MB) || totalMb / maxUsers()) * MB
  };
};

module.exports = { maxUsers, maxGuests, guestHours, storageLimits };
