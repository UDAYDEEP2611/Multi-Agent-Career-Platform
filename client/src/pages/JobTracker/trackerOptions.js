// Mirrors server/services/sections/jobApplicationRules.js
export const COLUMNS = [
  { id: "saved", label: "Saved", icon: "bi-bookmark", hint: "Jobs to apply for" },
  { id: "applied", label: "Applied", icon: "bi-send", hint: "Waiting to hear back" },
  { id: "interview", label: "Interview", icon: "bi-chat-dots", hint: "In the interview process" },
  { id: "offer", label: "Offer", icon: "bi-trophy", hint: "Offers received" },
  { id: "rejected", label: "Rejected", icon: "bi-x-circle", hint: "Not this time" }
];

export const TRACKER_LIMITS = { company: 120, role: 150, location: 120, notes: 2000, jobDescription: 20000 };

// The resume file sent: PDF or DOCX, up to 10 MB (server/middleware/uploadMiddleware.js)
export const RESUME_FILE_TYPES = ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const MAX_RESUME_FILE_BYTES = 10 * 1024 * 1024;

// "Dec 3, 2026" from "2026-12-03" (no time zone shift)
export const dayText = (value) => {
  if (!value) return "";
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
};

// The date that matters for a card where it is now
export const cardDate = (item) => {
  if (item.status === "applied" && item.appliedOn) return `Applied ${dayText(item.appliedOn)}`;
  if (item.status === "interview") return item.interviewOn ? `Interview ${dayText(item.interviewOn)}` : item.appliedOn ? `Applied ${dayText(item.appliedOn)}` : "";
  if ((item.status === "offer" || item.status === "rejected") && item.decidedOn) return `${item.status === "offer" ? "Offer" : "Closed"} ${dayText(item.decidedOn)}`;
  if (item.status === "saved") return `Saved ${new Date(item.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  return "";
};

// Resume Check scores: green from 75, amber from 50
export const scoreVariant = (score) => (score >= 75 ? "success" : score >= 50 ? "warning" : "danger");

// Pay limits (server/services/sections/jobApplicationRules.js PAY)
export const PAY_LIMITS = { salary: 10000000, rate: 10000 };

// Whole dollars stay whole; cents show both digits ($90.50, not $90.5)
const dollars = (value, decimals = 0) => {
  const cents = decimals > 0 && !Number.isInteger(value);
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: cents ? decimals : 0, maximumFractionDigits: decimals })}`;
};
// $120,000 -> $120k; $1,250,000 -> $1.25M
const shortDollars = (value) => {
  if (value >= 1000000) return `$${+(value / 1000000).toFixed(2)}M`;
  if (value >= 1000) return `$${+(value / 1000).toFixed(1)}k`;
  return dollars(value);
};
const range = (low, high, format) => {
  if (low != null && high != null) return low === high ? format(low) : `${format(low)}–${format(high)}`;
  if (low != null) return `${format(low)}+`;
  if (high != null) return `up to ${format(high)}`;
  return "";
};

// "$120k–$150k/yr", "$60–$75/hr", or both, for a card
export const payText = (item) => [
  range(item.salaryMin, item.salaryMax, shortDollars) && `${range(item.salaryMin, item.salaryMax, shortDollars)}/yr`,
  range(item.rateMin, item.rateMax, (value) => dollars(value, 2)) && `${range(item.rateMin, item.rateMax, (value) => dollars(value, 2))}/hr`
].filter(Boolean);
