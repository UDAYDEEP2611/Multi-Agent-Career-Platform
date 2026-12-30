// What UltraUnityVerse offers. Shared by the Services page and the footer,
// so both always list the same things.
// The two groups the footer lists the services in
export const SERVICE_GROUPS = [
  { id: "build", label: "Build & Apply" },
  { id: "prepare", label: "Prepare & Support" }
];

export const SERVICES = [
  {
    id: "portfolio",
    group: "build",
    icon: "bi-person-badge",
    title: "Portfolio Builder",
    short: "One place for your whole career story.",
    description:
      "Record your profile, summary, experience, education, projects, skills and certifications once, with the tasks, media and files that back them up. Everything else on the platform is built from this record.",
    features: [
      "Experience and education with their own projects, tasks and attachments",
      "Achievements, volunteering, publications, patents and interests",
      "Recommendations from people you've worked with",
      "Separate switches for the portfolio and for resumes"
    ],
    stat: ["13", "portfolio sections"],
    example: "I did my MS in CS at UNT, 2021 to 2023",
    to: "/dashboard"
  },
  {
    id: "designs",
    group: "build",
    icon: "bi-palette",
    title: "Portfolio & Resume Designs",
    short: "Look the part, in light or dark.",
    description:
      "Show your portfolio in 45 designs across six styles, and your resumes in 28 one- and two-column layouts. Change colours and fonts, or describe a new design in chat and get your own version.",
    features: [
      "45 portfolio designs: Minimal, Creative, Classic, Playful, Developer and Professional",
      "28 resume designs with colour and section choices",
      "Custom designs made from a sentence in chat",
      "Every design in light and dark mode, and print-ready as a PDF"
    ],
    stat: ["73", "designs"],
    example: "Make a dark green Slate called Forest and hide projects",
    to: "/dashboard/portfolios"
  },
  {
    id: "cv-maker",
    group: "build",
    icon: "bi-file-earmark-person",
    title: "CV Maker",
    short: "A resume tailored to the job, in seconds.",
    description:
      "Turn your portfolio into a clean, ATS-friendly resume and tailor it to a job description. Udovra picks and rewrites your most relevant work, and any line that adds a number or name your portfolio doesn't have is rejected.",
    features: [
      "Tailored to a pasted job description",
      "Udovra's rewrites checked against your own portfolio",
      "Revise it in plain words: \"shorter summary, more on Python\"",
      "Save as PDF, copy the text or download a .txt"
    ],
    stat: ["0", "made-up facts"],
    example: "Tailor my resume to this Data Engineer job",
    to: "/dashboard/resume"
  },
  {
    id: "jobpilot",
    group: "build",
    icon: "bi-bullseye",
    title: "JobPilot Resume Match",
    short: "See how well you fit a job, and why.",
    description:
      "Upload a resume and paste a job description. JobPilot scores the match requirement by requirement, quotes the evidence behind each score, and tells apart skills you only list from skills you've used in real work.",
    features: [
      "Required and preferred qualifications scored separately",
      "Evidence quoted from your resume for each requirement",
      "Bullet rewrites with the scores before and after",
      "Quick questions for experience the resume doesn't show"
    ],
    stat: ["24–72h", "unsaved results"],
    example: "Kubernetes: related (Docker), not a match. Here's why.",
    to: "/dashboard/resume-match"
  },
  {
    id: "ats",
    group: "build",
    icon: "bi-shield-check",
    title: "ATS Resume Check",
    short: "Make sure applicant systems can read you.",
    description:
      "Check your resume's structure, keywords and bullet quality, and see the lines worth rewriting. This check is kept apart from your fit score, so one never hides the other.",
    features: [
      "Keyword coverage against the job",
      "Formatting and section checks",
      "Weak bullets flagged with the reason",
      "A separate result from your fit score"
    ],
    stat: ["2", "separate scores"],
    example: "Weak bullet: no result shown. Say what changed.",
    to: "/dashboard/resume-match"
  },
  {
    id: "cover-letter",
    group: "build",
    icon: "bi-envelope-paper",
    title: "Cover Letter Writer",
    short: "A letter for each job, from your real work.",
    description:
      "Paste a job description or its link and get a cover letter built on the experience and projects that match it. It never claims a skill you don't have, and you can edit every line before you send it.",
    features: [
      "Short, medium or long letters",
      "Built on your matching experience, with where each was done",
      "Shows the required skills your portfolio doesn't cover",
      "Edit on the page, copy the text or save a PDF"
    ],
    stat: ["3", "letter lengths"],
    example: "Write a short letter for this Data Engineer role",
    to: "/dashboard/cover-letter"
  },
  {
    id: "job-tracker",
    group: "build",
    icon: "bi-kanban",
    title: "Job Tracker",
    short: "Every application, from saved to offer.",
    description:
      "Keep each job you apply to on a board by stage, with its description, pay and interview dates. Paste a posting's link to fill in the details, and see upcoming interviews first.",
    features: [
      "A board by stage, from saved to offer",
      "Job details filled in from a posting's link",
      "Upcoming interviews sorted by date",
      "A cover letter for any job in one click"
    ],
    stat: ["1", "board for every application"],
    example: "Interview with Acme on Friday at 10am",
    to: "/dashboard/applications"
  },
  {
    id: "interview-prep",
    group: "prepare",
    icon: "bi-chat-square-quote",
    title: "Interview Prep",
    short: "Questions people really ask, and practice.",
    description:
      "Name the skills you'll be asked about, or ask your own questions. It searches Stack Overflow, Wikipedia and more for the questions developers ask most, with their best answers, adds questions about your own projects, and scores your practice answers.",
    features: [
      "Real, most-voted questions with their top answers",
      "Questions about your own projects and jobs",
      "Your own questions answered, with sources",
      "Type an answer and get a score and tips"
    ],
    stat: ["6", "sources searched"],
    example: "Kafka, Kubernetes. How do I explain the CAP theorem?",
    to: "/dashboard/career-prep"
  },
  {
    id: "study-questions",
    group: "prepare",
    icon: "bi-journal-bookmark",
    title: "Study Questions",
    short: "About 35 questions with answers to study.",
    description:
      "Pick a subject and level and get about 35 sample interview questions with answers: the basics, how it works, advanced scenarios, and the most-voted questions developers really ask, with their top answers. Then practice answering each one.",
    features: [
      "Basics, intermediate and advanced questions",
      "Model answers written as a professor would explain them",
      "Real questions with their top-voted answers",
      "Practice and get a score on each one"
    ],
    stat: ["35", "questions per subject"],
    example: "Kafka, every level",
    to: "/dashboard/career-prep?tab=study"
  },
  {
    id: "ask-a-professor",
    group: "prepare",
    icon: "bi-mortarboard",
    title: "Ask a Professor",
    short: "Thorough answers researched on the web.",
    description:
      "Ask anything you're studying. It searches Wikipedia, Stack Overflow's top answers, dev.to, Microsoft Learn and more, then a professor of the subject explains it: the direct answer, how it works, an example, the common mistakes and why it matters, with numbered links to the sources.",
    features: [
      "Researched on the web before it answers",
      "Explained step by step, with an example",
      "Every fact linked to its source",
      "Suggested next questions to keep learning"
    ],
    stat: ["5", "parts to every answer"],
    example: "How does Kafka keep messages in order?",
    to: "/dashboard/career-prep?tab=ask"
  },
  {
    id: "skill-gap-plan",
    group: "prepare",
    icon: "bi-signpost-split",
    title: "Skill Gap Plan",
    short: "A plan for the skills a job wants.",
    description:
      "Take the skills a Resume Check finds missing, or a job description, and get a week-by-week plan: free courses, a project that proves each skill, the certifications worth taking, and your progress as you tick off each step.",
    features: [
      "Gaps from a Resume Check, a job, or skills you type",
      "Free courses and official tutorials for each skill",
      "A project idea built on your own work",
      "Progress tracked step by step"
    ],
    stat: ["4", "steps per skill"],
    example: "Kubernetes: learn, build, certify, show it",
    to: "/dashboard/career-prep?tab=skills"
  },
  {
    id: "assistant",
    group: "prepare",
    icon: "bi-chat-dots",
    title: "Udovra Assistant",
    short: "Update and question your portfolio in chat.",
    description:
      "Tell it what to add or change in plain words, ask it to restyle your portfolio, or ask questions about your own career. It shows where each answer came from, and every change can be undone.",
    features: [
      "Asks for missing details and waits for your confirmation",
      "Answers with the entries it used as sources",
      "Asks which one when a request could mean several entries",
      "One-click undo for each message's changes"
    ],
    stat: ["1", "click to undo"],
    example: "Which projects used Python?",
    to: "/dashboard"
  },
  {
    id: "security",
    group: "prepare",
    icon: "bi-lock",
    title: "Account & Privacy",
    short: "Your data stays yours.",
    description:
      "Each account has its own database. See where you're signed in and what changed, sign out other sessions, and keep your most private pages behind your password and a 4-digit PIN.",
    features: [
      "A separate database for every account",
      "Private pages locked with your password and a PIN",
      "Active sessions you can sign out remotely",
      "Storage usage at a glance"
    ],
    stat: ["1", "database per account"],
    example: "Signed out of 2 other sessions",
    to: "/dashboard/activity"
  }
];
