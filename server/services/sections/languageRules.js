// The rules for languages, shared by the server (models/Language.js,
// controllers/languageController.js) and the demo (client/src/demo/demoSections.js).

// Strongest first
const PROFICIENCIES = ["Native", "Fluent", "Professional", "Intermediate", "Basic"];

const normalizeLanguageName = (name) => name.trim().replace(/\s+/g, " ").toLowerCase();

const MAX_LANGUAGES = 20;

const editableFields = ["name", "proficiency", "note"];

// Merges the request onto the existing language (PATCH) and validates the
// result. Returns { data } or { error }.
function validateLanguage(body, existing = null) {
  for (const key of Object.keys(body)) {
    if (!editableFields.includes(key)) {
      return { error: `Unsupported field: ${key}` };
    }
  }

  const pick = (key, fallback) =>
    body[key] === undefined ? existing?.[key] ?? fallback : body[key];

  const name = pick("name", "");
  const proficiency = pick("proficiency", "Professional");
  const note = pick("note", "");

  if (typeof name !== "string" || !name.trim() || name.trim().length > 60) {
    return { error: "Language must be 1–60 characters" };
  }
  if (!PROFICIENCIES.includes(proficiency)) {
    return { error: `Proficiency is one of ${PROFICIENCIES.join(", ")}` };
  }
  if (typeof note !== "string" || note.trim().length > 120) {
    return { error: "Note must be at most 120 characters" };
  }

  return { data: { name: name.trim().replace(/\s+/g, " "), proficiency, note: note.trim() } };
}

// Strongest first (Native, Fluent, ...), then in the order added
const byProficiency = (a, b) =>
  PROFICIENCIES.indexOf(a.proficiency) - PROFICIENCIES.indexOf(b.proficiency) || new Date(a.createdAt) - new Date(b.createdAt);

module.exports = { PROFICIENCIES, MAX_LANGUAGES, normalizeLanguageName, validateLanguage, byProficiency };
