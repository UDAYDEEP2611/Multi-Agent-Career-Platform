import { PLATFORM } from "../../branding";

// What each Pro feature gives, for the upgrade prompt and the locked cards.
// Keys are the plan entitlements (server/services/billing/planCatalog.json),
// plus "storage" and "udovra" for the plan's limits.
export const PRO_FEATURES = {
  removeWatermark: {
    icon: "bi-stars",
    // The wording the product spec asks for, word for word
    title: "Unlock watermark-free exports",
    body: `Create clean, professional documents without ${PLATFORM} branding.`
  },
  premiumTemplates: {
    icon: "bi-palette2",
    title: "Unlock premium designs",
    body: "Use every resume and portfolio design, including the premium collection, and export them.",
    points: ["10 premium resume designs", "15 premium portfolio designs", "Clean exports with no watermark"]
  },
  advancedCustomization: {
    icon: "bi-sliders",
    title: "Make designs your own",
    body: "Choose your own colours, typography, section order and layout for resumes and portfolios.",
    points: ["Accent colours and fonts", "Column layout and section order", "Your own saved portfolio designs"]
  },
  resumeVersions: {
    icon: "bi-clock-history",
    title: "Keep every version",
    body: "See every saved version of a resume or letter for each job, compare them line by line and restore any one.",
    points: ["Versions grouped by job", "Line-by-line comparison", "Restore and rename versions"]
  },
  advancedMatch: {
    icon: "bi-bullseye",
    title: "See the full job evaluation",
    body: "Get the evidence behind every requirement, job-specific rewrites of your bullets and every recommendation.",
    points: ["Evidence for each requirement", "Bullet rewrites for this job", "All recommendations, in priority order"]
  },
  adaptiveInterview: {
    icon: "bi-mic",
    title: "Practise like the real interview",
    body: "Get a detailed breakdown of each answer and a follow-up question on what it left out.",
    points: ["Scores for coverage, specifics, structure and length", "Adaptive follow-up questions", "Progress over time in Career Analytics"]
  },
  careerAnalytics: {
    icon: "bi-graph-up-arrow",
    title: "See how your search is going",
    body: "Track applications, match scores and interview practice over time, with skills to work on next.",
    points: ["Application funnel and response rate", "Match and interview trends", "Skill recommendations from your job checks"]
  },
  storage: {
    icon: "bi-hdd-stack",
    title: "Get more room",
    body: "Pro gives you 15 MB of saved storage instead of 8 MB, and keeps unsaved results for 72 hours instead of 24.",
    points: ["15 MB of saved storage", "Unsaved results kept for 72 hours", "Everything else in Pro"]
  },
  udovra: {
    icon: "bi-lightning-charge",
    title: "More from Udovra each day",
    body: "Pro raises your daily Udovra allowance from 40 to 150 requests.",
    points: ["150 Udovra requests a day", "Everything else in Pro"]
  }
};

export const featureCopy = (feature) => PRO_FEATURES[feature] || PRO_FEATURES.removeWatermark;
