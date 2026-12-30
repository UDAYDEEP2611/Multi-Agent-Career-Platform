// Every page a person can open from the menus, in one place. The sidebar,
// the main menu's Career Tools list and the footer all read these lists,
// so a new page added here shows up everywhere at once.
import { CAREER_PREP_TABS } from "../CareerPrep/careerPrepText";

// internal: opens from the sidebar only; the footer never names it
// icon: a Bootstrap icon class, or feature: a FeatureIcon name (FeatureIcons.jsx)

export const DASHBOARD_ITEM = { path: "/dashboard", icon: "bi-grid", label: "Dashboard" };

export const PORTFOLIOS_ITEM = { path: "/dashboard/portfolios", icon: "bi-easel", label: "My Portfolios" };
export const RESUMES_ITEM = { path: "/dashboard/resumes", icon: "bi-file-earmark-richtext", label: "My Resumes" };

// The main portfolio sections
export const SECTION_ITEMS = [
  { path: "/dashboard/profile", icon: "bi-person", label: "Profile" },
  { path: "/dashboard/summary", icon: "bi-card-text", label: "Summary" },
  { path: "/dashboard/experience", icon: "bi-briefcase", label: "Experience" },
  { path: "/dashboard/education", icon: "bi-mortarboard", label: "Education" },
  { path: "/dashboard/skills", icon: "bi-lightning", label: "Skills" },
  { path: "/dashboard/certifications", icon: "bi-patch-check", label: "Certifications" },
  { path: "/dashboard/projects", icon: "bi-folder", label: "Projects" }
];

// Optional sections, grouped under "More sections"
export const MORE_SECTION_ITEMS = [
  { path: "/dashboard/recommendations", icon: "bi-chat-quote", label: "Recommendations" },
  { path: "/dashboard/achievements", icon: "bi-trophy", label: "Activity & Achievements" },
  { path: "/dashboard/volunteering", icon: "bi-people", label: "Volunteering" },
  { path: "/dashboard/courses", icon: "bi-journal-bookmark", label: "Courses" },
  { path: "/dashboard/languages", icon: "bi-translate", label: "Languages" },
  { path: "/dashboard/test-scores", icon: "bi-clipboard-data", label: "Test Scores" },
  { path: "/dashboard/interests", icon: "bi-heart", label: "Interests" },
  { path: "/dashboard/publications", icon: "bi-journal-text", label: "Publications" },
  { path: "/dashboard/patents", icon: "bi-lightbulb", label: "Patents" }
];

// The main menu's Career Tools; exact: only that address counts as "here"
export const CAREER_TOOL_ITEMS = [
  { path: "/dashboard/resume", feature: "cv-maker", label: "CV Maker", about: "Build a resume for a job from your profile", exact: true },
  { path: "/dashboard/cover-letter", feature: "cover-letter", label: "Cover Letter", about: "Write a letter for a job from your experience" },
  { path: "/dashboard/resume-match", feature: "jobpilot", label: "JobPilot", about: "Check your resume against a job" },
  { path: "/dashboard/applications", icon: "bi-kanban", label: "Job Tracker", about: "Every application, from saved to offer" }
];

export const LOG_BOOK_ITEM = { path: "/dashboard/resume-match/logs", icon: "bi-journal-text", label: "JobPilot Log Book" };

export const careerPrepPath = (tabId) => (tabId === "interview" ? "/dashboard/career-prep" : `/dashboard/career-prep?tab=${tabId}`);

export const CAREER_PREP_ITEMS = CAREER_PREP_TABS.map((tab) => ({
  path: careerPrepPath(tab.id),
  icon: tab.icon,
  label: tab.label,
  about: tab.about
}));

// What Udovra keeps and uses, and which apps can reach it; locked pages ask
// for the password and PIN again
export const UDOVRA_ITEMS = [
  { path: "/dashboard/memory", icon: "bi-memory", label: "Udovra Memory", locked: true },
  { path: "/dashboard/knowledge", icon: "bi-journal-richtext", label: "Knowledge Docs", locked: true },
  { path: "/dashboard/mcp", icon: "bi-plug", label: "MCP Access", locked: true, internal: true }
];

export const ACTIVITY_ITEM = { path: "/dashboard/activity", icon: "bi-shield-lock", label: "Activity Log", locked: true };

// The plan: storage and saved items for everyone, analytics on Pro (pro: shows the Pro mark)
export const STORAGE_ITEM = { path: "/dashboard/storage", icon: "bi-hdd-stack", label: "Storage & Saved Items" };
export const ANALYTICS_ITEM = { path: "/dashboard/analytics", icon: "bi-graph-up-arrow", label: "Career Analytics", pro: true };
export const PLAN_ITEMS = [STORAGE_ITEM, ANALYTICS_ITEM, { path: "/pricing", icon: "bi-gem", label: "Plans & Pricing" }];
export const CHANGE_PASSWORD_ITEM = { path: "/dashboard/change-password", icon: "bi-key", label: "Change Password" };

export const ADMIN_ITEMS = [
  { path: "/dashboard/admin", icon: "bi-speedometer2", label: "Overview", end: true },
  { path: "/dashboard/admin/users", icon: "bi-people", label: "Users" },
  { path: "/dashboard/admin/sessions", icon: "bi-broadcast", label: "Sessions" },
  { path: "/dashboard/admin/databases", icon: "bi-database", label: "Databases" },
  { path: "/dashboard/admin/storage", icon: "bi-pie-chart", label: "Storage" },
  { path: "/dashboard/admin/system", icon: "bi-cpu", label: "System & Cache", internal: true },
  { path: "/dashboard/admin/mcp", icon: "bi-hdd-network", label: "MCP Status", internal: true },
  { path: "/dashboard/admin/audit", icon: "bi-journal-check", label: "Audit Log", internal: true }
];

// The public pages
export const COMPANY_ITEMS = [
  { path: "/about", icon: "bi-info-circle", label: "About" },
  { path: "/services", icon: "bi-grid-1x2", label: "Services" },
  { path: "/pricing", icon: "bi-gem", label: "Pricing" },
  { path: "/contact", icon: "bi-headset", label: "Contact Us" }
];
