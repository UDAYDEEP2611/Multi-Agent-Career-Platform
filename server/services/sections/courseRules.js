const validUrl = require("../../utils/validUrl");

// The rules for courses, shared by the server (controllers/courseController.js)
// and the demo, which keeps courses in the browser (client/src/demo/demoSections.js).

const MAX_COURSES = 50;
const MAX_SKILLS = 15;

const editableFields = ["name", "provider", "completedMonth", "completedYear", "certificateUrl", "skills", "description"];

const text = (value) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : value);
const emptyToNull = (value) => (value === "" || value === undefined ? null : value);

// Merges the request onto the existing course (PATCH) and validates the
// result. Returns { data } or { error }.
function validateCourse(body, existing = null) {
  for (const key of Object.keys(body)) {
    if (!editableFields.includes(key)) {
      return { error: `Unsupported field: ${key}` };
    }
  }

  const pick = (key, fallback) =>
    body[key] === undefined ? existing?.[key] ?? fallback : body[key];

  const name = text(pick("name", ""));
  const provider = text(pick("provider", ""));
  const certificateUrl = text(pick("certificateUrl", ""));
  const rawDescription = pick("description", "");
  const description = typeof rawDescription === "string" ? rawDescription.trim() : rawDescription;
  const completedMonth = emptyToNull(pick("completedMonth", null));
  const completedYear = emptyToNull(pick("completedYear", null));
  const rawSkills = pick("skills", []);

  if (typeof name !== "string" || !name || name.length > 150) {
    return { error: "Course name must be 1–150 characters" };
  }
  if (typeof provider !== "string" || provider.length > 120) {
    return { error: "Provider must be at most 120 characters" };
  }
  if (completedMonth !== null && !(Number.isInteger(Number(completedMonth)) && Number(completedMonth) >= 1 && Number(completedMonth) <= 12)) {
    return { error: "Completion month must be 1–12" };
  }
  if (completedYear !== null && !(Number.isInteger(Number(completedYear)) && Number(completedYear) >= 1900 && Number(completedYear) <= 2100)) {
    return { error: "Completion year must be between 1900 and 2100" };
  }
  if (completedMonth !== null && completedYear === null) {
    return { error: "Add the year the course was completed" };
  }
  if (typeof certificateUrl !== "string" || certificateUrl.length > 2048 || (certificateUrl && !validUrl(certificateUrl))) {
    return { error: "Certificate link must start with http:// or https://" };
  }
  if (!Array.isArray(rawSkills) || rawSkills.some((skill) => typeof skill !== "string")) {
    return { error: "Skills must be a list of names" };
  }
  // One of each, as first written ("Python", not a later "python")
  const skills = [];
  for (const skill of rawSkills.map(text).filter(Boolean)) {
    if (!skills.some((kept) => kept.toLowerCase() === skill.toLowerCase())) skills.push(skill);
  }
  if (skills.length > MAX_SKILLS || skills.some((skill) => skill.length > 40)) {
    return { error: `Add up to ${MAX_SKILLS} skills, each at most 40 characters` };
  }
  if (typeof description !== "string" || description.length > 500) {
    return { error: "Description must be at most 500 characters" };
  }

  return {
    data: {
      name,
      provider,
      completedMonth: completedMonth === null ? null : Number(completedMonth),
      completedYear: completedYear === null ? null : Number(completedYear),
      certificateUrl,
      skills,
      description
    }
  };
}

// Newest first; courses without a date after dated ones
const completedValue = (course) => (course.completedYear || 0) * 12 + (course.completedMonth || 0);
const newestCourseFirst = (a, b) => completedValue(b) - completedValue(a) || new Date(b.createdAt) - new Date(a.createdAt);

module.exports = { MAX_COURSES, validateCourse, newestCourseFirst };
