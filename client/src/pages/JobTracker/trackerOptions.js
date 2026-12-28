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
