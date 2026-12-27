// Mirrors server/models/Language.js (strongest first), with how each reads
export const PROFICIENCIES = [
  { value: "Native", hint: "Your first language, or as good as one", level: 5 },
  { value: "Fluent", hint: "Speak, read and write it with ease", level: 4 },
  { value: "Professional", hint: "Comfortable using it at work", level: 3 },
  { value: "Intermediate", hint: "Everyday conversations", level: 2 },
  { value: "Basic", hint: "Simple phrases and reading", level: 1 }
];

export const LANGUAGE_LIMITS = { name: 60, note: 120 };

export const levelOf = (proficiency) => PROFICIENCIES.find((item) => item.value === proficiency)?.level || 0;

// Suggested as people type
export const COMMON_LANGUAGES = [
  "English", "Spanish", "Mandarin Chinese", "Hindi", "Arabic", "French", "Bengali", "Portuguese", "Russian", "Urdu",
  "Indonesian", "German", "Japanese", "Telugu", "Marathi", "Tamil", "Turkish", "Korean", "Vietnamese", "Italian",
  "Gujarati", "Kannada", "Malayalam", "Punjabi", "Persian", "Polish", "Dutch", "Thai", "Swahili", "Greek", "Hebrew", "Swedish"
];
