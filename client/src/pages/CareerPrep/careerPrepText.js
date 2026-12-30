// Small helpers shared by Interview Prep and the Skill Gap Plan

export const errorText = (error, fallback) => error?.response?.data?.message || fallback;

export const shortDate = (value) => (value ? new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");

// The tools, in the order of the main menu's Career Prep list (Navbar.jsx) and the page's tabs (CareerPrep.jsx)
export const CAREER_PREP_TABS = [
  { id: "interview", label: "Interview Prep", icon: "bi-chat-square-quote", about: "Questions for your skills and projects, with practice" },
  { id: "study", label: "Study Questions", icon: "bi-journal-bookmark", about: "About 35 sample questions with answers on a subject" },
  { id: "ask", label: "Ask a Professor", icon: "bi-mortarboard", about: "Questions answered thoroughly from the web" },
  { id: "skills", label: "Skill Gap Plan", icon: "bi-signpost-split", about: "A plan to learn the skills a job asks for" }
];
