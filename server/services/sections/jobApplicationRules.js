const validUrl = require("../../utils/validUrl");

// The rules for the Job Tracker, shared by the server
// (controllers/jobApplicationController.js) and the demo, which keeps the
// board in the browser (client/src/demo/demoSections.js).
//
// A job application moves across the board: Saved -> Applied -> Interview ->
// Offer or Rejected. Each card can keep the job description and the resume
// file sent (uploaded on its own: routes/jobApplicationRoutes.js), name the
// resume version sent and keep a copy of that job's Resume Check score (the Log Book deletes its entries
// when unsaved results expire, so the score is copied, not linked).

const STATUSES = ["saved", "applied", "interview", "offer", "rejected"];
const MAX_APPLICATIONS = 200;
const LIMITS = { company: 120, role: 150, location: 120, notes: 2000, jobDescription: 20000, resumeName: 80 };

// The date a column stands for, filled in with today the first time a card
// gets there. Not the interview: reaching that stage doesn't mean one is
// booked, and the board orders by it, so that date is only ever set by hand.
// The board sends the user's own date for these (a server's "today" is UTC,
// a day ahead in a US evening); this is the fallback.
const STATUS_DATES = { applied: "appliedOn", offer: "decidedOn", rejected: "decidedOn" };
const DATE_FIELDS = ["appliedOn", "interviewOn", "decidedOn"];

// The pay offered, in US dollars: a yearly salary range and an hourly rate
// range, each end optional
const PAY = {
  salary: { fields: ["salaryMin", "salaryMax"], max: 10000000, decimals: 0, label: "Salary" },
  rate: { fields: ["rateMin", "rateMax"], max: 10000, decimals: 2, label: "Hourly rate" }
};
const PAY_FIELDS = [...PAY.salary.fields, ...PAY.rate.fields];

const editableFields = ["company", "role", "jobUrl", "location", "status", "notes", "jobDescription", "resume", ...DATE_FIELDS, ...PAY_FIELDS];

const text = (value) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : value);
const isDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const today = (now = new Date()) => now.toISOString().slice(0, 10);

// Merges the request onto the existing application (PATCH) and validates the
// result. Returns { data } or { error }. The Resume Check copy (check) is
// set by the caller, which can look the log up.
function validateApplication(body, existing = null, now = new Date()) {
  for (const key of Object.keys(body)) {
    if (!editableFields.includes(key) && key !== "matchLogId") {
      return { error: `Unsupported field: ${key}` };
    }
  }

  const pick = (key, fallback) =>
    body[key] === undefined ? existing?.[key] ?? fallback : body[key];

  const company = text(pick("company", ""));
  const role = text(pick("role", ""));
  const jobUrl = text(pick("jobUrl", ""));
  const location = text(pick("location", ""));
  const status = pick("status", "saved");
  const rawNotes = pick("notes", "");
  const notes = typeof rawNotes === "string" ? rawNotes.trim() : rawNotes;
  // The job post as pasted: line breaks are kept
  const rawDescription = pick("jobDescription", "");
  const jobDescription = typeof rawDescription === "string" ? rawDescription.trim() : rawDescription;
  const resume = pick("resume", null);

  if (typeof company !== "string" || !company || company.length > LIMITS.company) {
    return { error: `Company must be 1–${LIMITS.company} characters` };
  }
  if (typeof role !== "string" || !role || role.length > LIMITS.role) {
    return { error: `Job title must be 1–${LIMITS.role} characters` };
  }
  if (typeof jobUrl !== "string" || jobUrl.length > 2048 || (jobUrl && !validUrl(jobUrl))) {
    return { error: "Job link must start with http:// or https://" };
  }
  if (typeof location !== "string" || location.length > LIMITS.location) {
    return { error: `Location must be at most ${LIMITS.location} characters` };
  }
  if (!STATUSES.includes(status)) {
    return { error: `Status is one of ${STATUSES.join(", ")}` };
  }
  if (typeof notes !== "string" || notes.length > LIMITS.notes) {
    return { error: `Notes must be at most ${LIMITS.notes.toLocaleString("en-US")} characters` };
  }
  if (typeof jobDescription !== "string" || jobDescription.length > LIMITS.jobDescription) {
    return { error: `The job description must be at most ${LIMITS.jobDescription.toLocaleString("en-US")} characters` };
  }

  // The resume version sent: one of the My Resumes designs, by id and name
  let resumeVersion = null;
  if (resume !== null && resume !== "") {
    const designId = typeof resume?.designId === "string" ? resume.designId.trim() : "";
    const name = typeof resume?.name === "string" ? text(resume.name) : "";
    if (!/^[a-z0-9-]{1,40}$/.test(designId) || !name || name.length > LIMITS.resumeName) {
      return { error: "Choose the resume version from your resumes" };
    }
    resumeVersion = { designId, name };
  }

  // Pay: a number (or a numeric string) from 0 up, or empty
  const pay = {};
  for (const { fields, max, decimals, label } of Object.values(PAY)) {
    for (const field of fields) {
      const raw = pick(field, null);
      if (raw === null || raw === "") {
        pay[field] = null;
        continue;
      }
      const value = typeof raw === "string" ? Number(raw.replace(/[$,\s]/g, "")) : raw;
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max) {
        return { error: `${label} must be a number from 0 to ${max.toLocaleString("en-US")}` };
      }
      const factor = 10 ** decimals;
      pay[field] = Math.round(value * factor) / factor;
    }
    const [low, high] = fields;
    if (pay[low] !== null && pay[high] !== null && pay[low] > pay[high]) {
      return { error: `${label}: the minimum can't be more than the maximum` };
    }
  }

  const dates = {};
  for (const field of DATE_FIELDS) {
    const value = pick(field, null);
    if (value !== null && value !== "" && !isDate(value)) return { error: "Dates are written YYYY-MM-DD" };
    dates[field] = value || null;
  }
  // Reaching a column for the first time dates it today
  const dateField = STATUS_DATES[status];
  if (dateField && !dates[dateField] && status !== existing?.status) dates[dateField] = today(now);

  const data = { company, role, jobUrl, location, status, notes, jobDescription, resume: resumeVersion, ...pay, ...dates };
  if (status !== existing?.status) data.statusChangedAt = now;
  return { data };
}

// A Resume Check log -> the copy a card keeps
const checkFrom = (log) => ({
  logId: String(log._id ?? log.id),
  overall: typeof log.overall === "number" ? log.overall : null,
  atsScore: typeof log.atsScore === "number" ? log.atsScore : null,
  jobTitle: log.jobTitle || "",
  company: log.company || "",
  checkedAt: log.createdAt
});

// The card moved to its column last comes first
const byLatestMove = (a, b) => new Date(b.statusChangedAt || b.createdAt) - new Date(a.statusChangedAt || a.createdAt);

// Within a column, jobs with an interview coming up (today or later) come
// first, the soonest at the top; the rest, the card moved there last first.
// Mirrored by the board (client/src/pages/JobTracker/trackerOptions.js).
const byNextInterview = (todayText = today()) => (a, b) => {
  const aNext = a.interviewOn && a.interviewOn >= todayText ? a.interviewOn : null;
  const bNext = b.interviewOn && b.interviewOn >= todayText ? b.interviewOn : null;
  if (aNext && bNext && aNext !== bNext) return aNext < bNext ? -1 : 1;
  if (aNext && !bNext) return -1;
  if (bNext && !aNext) return 1;
  return byLatestMove(a, b);
};

module.exports = { STATUSES, MAX_APPLICATIONS, LIMITS, PAY, validateApplication, checkFrom, byLatestMove, byNextInterview, today };
