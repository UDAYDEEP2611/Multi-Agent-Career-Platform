import { Link, useLocation } from "react-router-dom";

// Where you are in the dashboard, each step a link back:
// Dashboard / Experience / Acme Corp / Search Platform

const LABELS = {
  portfolios: "My Portfolios",
  resumes: "My Resumes",
  profile: "Profile",
  summary: "Summary",
  experience: "Experience",
  education: "Education",
  skills: "Skills",
  projects: "Projects",
  certifications: "Certifications",
  recommendations: "Recommendations",
  volunteering: "Volunteering",
  achievements: "Activity & Achievements",
  interests: "Interests",
  courses: "Courses",
  languages: "Languages",
  "test-scores": "Test Scores",
  applications: "Job Tracker",
  publications: "Publications",
  patents: "Patents",
  activity: "Activity Log",
  memory: "Udovra Memory",
  knowledge: "Knowledge Docs",
  mcp: "MCP Access",
  "change-password": "Reset Password",
  resume: "CV Maker",
  "resume-match": "JobPilot",
  "cover-letter": "Cover Letter",
  "career-prep": "Career Prep",
  logs: "Log Book",
  storage: "Storage & Saved Items",
  analytics: "Career Analytics",
  admin: "Admin Console"
};

// The admin console's own pages
const ADMIN_LABELS = {
  users: "Users",
  sessions: "Sessions",
  databases: "Databases",
  storage: "Storage",
  system: "System & Cache",
  mcp: "MCP Status",
  audit: "Audit Log"
};

// The Job Tracker's stage pages (/dashboard/applications/:stage)
const STAGE_LABELS = { saved: "Saved", applied: "Applied", interview: "Interview", offer: "Offer", rejected: "Rejected" };

const isId = (segment) => /^[a-f0-9]{24}$/i.test(segment) || /^[0-9a-f-]{36}$/i.test(segment);

// [{ label, to }] for a /dashboard path; names: detail pages' own names by path
function crumbsFor(pathname, names = {}, isAdmin = false) {
  const segments = pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  if (segments[0] !== "dashboard") return [];

  const crumbs = isAdmin ? [] : [{ label: "Dashboard", to: "/dashboard" }];
  let path = "/dashboard";
  const rest = segments.slice(1);

  rest.forEach((segment, index) => {
    path += `/${segment}`;
    const previous = rest[index - 1];
    // ".../:experienceId/projects/:projectId": "projects" there has no page of its own
    if (segment === "projects" && previous && isId(previous)) return;

    let label;
    if (isId(segment)) label = names[path] || "Details";
    else if (previous === "admin") label = ADMIN_LABELS[segment];
    else if (previous === "applications") label = STAGE_LABELS[segment];
    else label = LABELS[segment];
    if (!label) label = segment.replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

    crumbs.push({ label, to: path });
  });

  // An admin's console starts the trail
  if (isAdmin && rest[0] !== "admin") crumbs.unshift({ label: "Admin Console", to: "/dashboard/admin" });
  return crumbs;
}

export default function Breadcrumbs({ names, isAdmin }) {
  const { pathname } = useLocation();
  const crumbs = crumbsFor(pathname, names, isAdmin);
  // A home page (the dashboard, the admin console) has nowhere to go back to
  if (crumbs.length < 2) return null;

  return (
    <nav aria-label="Breadcrumb" className="uuv-breadcrumbs">
      <ol className="breadcrumb mb-0">
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <li key={crumb.to} className={`breadcrumb-item${last ? " active" : ""}`} aria-current={last ? "page" : undefined}>
              {last ? (
                <span title={crumb.label}>{crumb.label}</span>
              ) : (
                <Link to={crumb.to} title={crumb.label}>
                  {index === 0 && <i className={`bi ${isAdmin ? "bi-speedometer2" : "bi-house-door"} me-1`} aria-hidden="true" />}
                  {crumb.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
