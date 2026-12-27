// Mirrors server/controllers/courseController.js and models/Course.js
export const COURSE_LIMITS = { name: 150, provider: 120, description: 500, skills: 15, skill: 40 };

export { MONTHS } from "../Projects/projectOptions";

// Places people often take courses, suggested as they type
export const PROVIDERS = [
  "Coursera", "edX", "Udemy", "LinkedIn Learning", "Pluralsight", "Udacity", "DataCamp",
  "Khan Academy", "freeCodeCamp", "Google", "Microsoft Learn", "AWS Skill Builder",
  "DeepLearning.AI", "fast.ai", "Codecademy", "MIT OpenCourseWare", "Stanford Online", "Harvard Online"
];

// "Mar 2024", "2024" or ""
export const completedText = (course) => {
  if (!course.completedYear) return "";
  const month = course.completedMonth ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][course.completedMonth - 1] : "";
  return [month, course.completedYear].filter(Boolean).join(" ");
};
