// How an activity log entry is worded: the section, the action and the
// item's name, from the request and the reply. No database here, so the
// demo words its entries the same way (client/src/demo/demoActivity.js).

const SECTION_NAMES = {
  profile: "Profile",
  summary: "Summary",
  experiences: "Experience",
  educations: "Education",
  projects: "Projects",
  skills: "Skills",
  "skill-associations": "Skill links",
  certifications: "Certifications",
  recommendations: "Recommendations",
  volunteering: "Volunteering",
  achievements: "Achievements",
  interests: "Interests",
  courses: "Courses",
  languages: "Languages",
  "test-scores": "Test Scores",
  applications: "Job Tracker",
  "career-prep": "Career Prep",
  interview: "Interview sets",
  answer: "Practice",
  plans: "Skill plans",
  study: "Study sets",
  ask: "Ask a Professor",
  steps: "Steps",
  publications: "Publications",
  patents: "Patents",
  tasks: "Tasks",
  media: "Media",
  contributors: "Contributors",
  links: "Links",
  records: "Records",
  files: "Files",
  courses: "Coursework",
  certificationsHonors: "Certifications & Honors"
};

const titleCase = (segment) =>
  SECTION_NAMES[segment] ||
  segment.replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

const isId = (segment) => /^[a-f0-9]{24}$/i.test(segment);

// "/api/experiences/<id>/projects/<id>/tasks" -> "Experience › Projects › Tasks"
// IDs and action words ("upload", "order", and "links" after "media", as in
// adding a media link) aren't part of the section name.
function sectionFromPath(path) {
  const segments = path.replace(/^\/api\//, "").split("/").filter(Boolean);

  return segments
    .filter((segment, index) =>
      !isId(segment) &&
      // A skill plan's step ("s1-2")
      !/^s\d+-\d+$/.test(segment) &&
      !["upload", "order", "download"].includes(segment) &&
      !(segment === "links" && segments[index - 1] === "media")
    )
    .map(titleCase)
    .join(" › ");
}

function actionFor(method, path) {
  if (/\/order$/.test(path)) return "reordered";
  // Attaching a file: an upload, not a new item
  if (/\/upload$/.test(path) || (method === "POST" && /\/(file|resume-file)$/.test(path))) return "uploaded";
  if (method === "POST") return "created";
  if (method === "DELETE") return "deleted";
  return "updated";
}

// A readable name for the saved item, taken from the response body
function labelFrom(body) {
  if (!body || typeof body !== "object") return "";

  for (const value of Object.values(body)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      // A job application: "ML Engineer at Acme"
      if (typeof value.company === "string" && typeof value.role === "string" && value.company.trim()) {
        return `${value.role.trim()} at ${value.company.trim()}`.slice(0, 200);
      }
      const name =
        value.title || value.name || value.jobTitle || value.role ||
        value.institution || value.description ||
        [value.firstName, value.lastName].filter(Boolean).join(" ");

      if (typeof name === "string" && name.trim()) return name.trim().slice(0, 200);
    }
  }

  return "";
}

module.exports = { sectionFromPath, actionFor, labelFrom };
