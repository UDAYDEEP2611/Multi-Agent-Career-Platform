// The rules for test scores (GRE, IELTS, a final exam), shared by the server
// (controllers/testScoreController.js) and the demo, which keeps them in the
// browser (client/src/demo/demoSections.js).

const MAX_TEST_SCORES = 30;
const ASSOCIATION_KINDS = ["education", "experience"];
const LIMITS = { title: 255, score: 20, description: 2000 };

const editableFields = ["title", "score", "associatedKind", "associatedId", "testMonth", "testYear", "description"];

const text = (value) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : value);
const emptyToNull = (value) => (value === "" || value === undefined ? null : value);
const isId = (value) => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);

// Merges the request onto the existing score (PATCH) and validates the
// result. Returns { data } or { error }. Whether the degree or job it's
// associated with exists is checked by the caller.
function validateTestScore(body, existing = null) {
  for (const key of Object.keys(body)) {
    if (!editableFields.includes(key)) {
      return { error: `Unsupported field: ${key}` };
    }
  }

  const pick = (key, fallback) =>
    body[key] === undefined ? existing?.[key] ?? fallback : body[key];

  const title = text(pick("title", ""));
  const score = text(pick("score", ""));
  const rawDescription = pick("description", "");
  const description = typeof rawDescription === "string" ? rawDescription.trim() : rawDescription;
  const testMonth = emptyToNull(pick("testMonth", null));
  const testYear = emptyToNull(pick("testYear", null));
  const associatedKind = emptyToNull(pick("associatedKind", null));
  const associatedId = emptyToNull(pick("associatedId", null));

  if (typeof title !== "string" || !title || title.length > LIMITS.title) {
    return { error: `Title must be 1–${LIMITS.title} characters` };
  }
  if (typeof score !== "string" || !score || score.length > LIMITS.score) {
    return { error: `Score must be 1–${LIMITS.score} characters` };
  }
  if (testMonth !== null && !(Number.isInteger(Number(testMonth)) && Number(testMonth) >= 1 && Number(testMonth) <= 12)) {
    return { error: "Test month must be 1–12" };
  }
  if (testYear !== null && !(Number.isInteger(Number(testYear)) && Number(testYear) >= 1900 && Number(testYear) <= 2100)) {
    return { error: "Test year must be between 1900 and 2100" };
  }
  if (testMonth !== null && testYear === null) {
    return { error: "Add the year of the test" };
  }
  if ((associatedKind === null) !== (associatedId === null)) {
    return { error: "Choose a degree or job to associate it with, or none" };
  }
  if (associatedKind !== null && (!ASSOCIATION_KINDS.includes(associatedKind) || !isId(associatedId))) {
    return { error: "Associate it with one of your degrees or jobs" };
  }
  if (typeof description !== "string" || description.length > LIMITS.description) {
    return { error: `Description must be at most ${LIMITS.description.toLocaleString("en-US")} characters` };
  }

  return {
    data: {
      title,
      score,
      associatedKind,
      associatedId,
      testMonth: testMonth === null ? null : Number(testMonth),
      testYear: testYear === null ? null : Number(testYear),
      description
    }
  };
}

// Newest first; undated ones after dated ones
const dateValue = (item) => (item.testYear || 0) * 12 + (item.testMonth || 0);
const newestTestFirst = (a, b) => dateValue(b) - dateValue(a) || new Date(b.createdAt) - new Date(a.createdAt);

// "Stanford University" / "Engineer at Acme": what a score is associated with
const associationLabel = (kind, entry) => {
  if (!entry) return "";
  if (kind === "education") return [entry.degree, entry.institution].filter(Boolean).join(", ") || entry.institution || "";
  return [entry.jobTitle || entry.title, entry.organization].filter(Boolean).join(" at ");
};

module.exports = { MAX_TEST_SCORES, ASSOCIATION_KINDS, LIMITS, validateTestScore, newestTestFirst, associationLabel };
