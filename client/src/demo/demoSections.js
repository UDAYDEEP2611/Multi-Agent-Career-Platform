import { MAX_COURSES, newestCourseFirst, validateCourse } from "../../../server/services/sections/courseRules";
import { MAX_LANGUAGES, PROFICIENCIES, byProficiency, normalizeLanguageName, validateLanguage } from "../../../server/services/sections/languageRules";
import { MAX_TEST_SCORES, newestTestFirst, validateTestScore } from "../../../server/services/sections/testScoreRules";
import { MAX_APPLICATIONS, STATUSES, byNextInterview, checkFrom, validateApplication } from "../../../server/services/sections/jobApplicationRules";
import { newId } from "./demoStore";

// The Job Tracker's checks, with the demo's own Log Book for Resume Check scores
function validateCard(body, existing, store) {
  const { matchLogId, ...rest } = body;
  const result = validateApplication(rest, existing);
  if (result.error) return result;
  if (matchLogId === undefined) return result;
  if (matchLogId === null || matchLogId === "") return { data: { ...result.data, check: null } };
  const log = (store.jobLogs || []).find((entry) => entry.id === matchLogId);
  if (!log) return { error: "That Resume Check isn't in your Log Book any more (unsaved entries are kept 24 hours on Free and 72 on Pro)" };
  return { data: { ...result.data, check: checkFrom(log) } };
}

// The server's /api/courses, /api/languages and /api/test-scores
// (controllers/courseController.js, languageController.js, testScoreController.js), by the same rules (server/services/sections/), on the
// demo data in this browser.

const ok = (body, status = 200) => ({ status, body: { success: true, ...body } });
const fail = (status, message) => ({ status, body: { success: false, message } });

const SECTIONS = {
  courses: { one: "course", label: "Course", max: MAX_COURSES, validate: validateCourse, order: newestCourseFirst, extra: () => ({}) },
  languages: {
    one: "language",
    label: "Language",
    max: MAX_LANGUAGES,
    validate: validateLanguage,
    order: byProficiency,
    extra: () => ({ proficiencies: PROFICIENCIES }),
    // The same language twice, in any case, is refused
    duplicate: (list, data, except) => list.some((item) => item._id !== except && normalizeLanguageName(item.name) === normalizeLanguageName(data.name)),
    duplicateMessage: "You already added this language"
  },
  testScores: {
    one: "testScore",
    label: "Test score",
    plural: "test scores",
    max: MAX_TEST_SCORES,
    validate: validateTestScore,
    order: newestTestFirst,
    extra: () => ({}),
    // A degree or job of this account's own
    check: (store, data) => {
      if (!data.associatedKind) return null;
      const list = data.associatedKind === "education" ? store["/api/educations"]?.educations : store["/api/experiences"]?.experiences;
      return (list || []).some((entry) => entry._id === data.associatedId) ? null : "Associate it with one of your degrees or jobs";
    }
  }
};

SECTIONS.applications = {
  one: "application",
  label: "Application",
  plural: "applications",
  max: MAX_APPLICATIONS,
  validate: validateCard,
  order: (a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || byNextInterview()(a, b),
  extra: () => ({ statuses: STATUSES }),
  fresh: { check: null }
};

// URL segments that aren't the data's own name
const SECTION_OF_PATH = { "test-scores": "testScores" };


// Sample accounts were recorded before these sections existed: they start empty
export function listOf(store, section) {
  store[`/api/${section}`] ||= { success: true, max: SECTIONS[section].max, [section]: [] };
  return store[`/api/${section}`][section];
}

// The reply, or null if the path isn't one of these sections
export function sectionReply(store, method, path, body) {
  const [, , segment, id, more] = path.split("/");
  const section = SECTION_OF_PATH[segment] || segment;
  const spec = SECTIONS[section];
  if (!spec || more) return null;
  const list = listOf(store, section);

  if (method === "get" && !id) {
    list.sort(spec.order);
    return ok({ max: spec.max, ...spec.extra(), [section]: list });
  }

  if (method === "post" && !id) {
    if (list.length >= spec.max) return fail(400, `You can add up to ${spec.max} ${spec.plural || section}`);
    const result = spec.validate(body || {}, null, store);
    if (result.error) return fail(400, result.error);
    const problem = spec.check?.(store, result.data);
    if (problem) return fail(400, problem);
    if (spec.duplicate?.(list, result.data)) return fail(409, spec.duplicateMessage);
    const now = new Date().toISOString();
    const item = { _id: newId(), ...(spec.fresh || {}), ...result.data, showInPortfolio: true, showInResume: true, createdAt: now, updatedAt: now };
    list.push(item);
    list.sort(spec.order);
    return ok({ [spec.one]: item }, 201);
  }

  if (!/^[a-f0-9]{24}$/i.test(id || "")) return fail(400, `Invalid ${spec.one} ID`);
  const item = list.find((entry) => entry._id === id);
  if (!item) return fail(404, `${spec.label} not found`);

  if (method === "patch") {
    const result = spec.validate(body || {}, item, store);
    if (result.error) return fail(400, result.error);
    const problem = spec.check?.(store, result.data);
    if (problem) return fail(400, problem);
    if (spec.duplicate?.(list, result.data, item._id)) return fail(409, spec.duplicateMessage);
    Object.assign(item, result.data, { updatedAt: new Date().toISOString() });
    list.sort(spec.order);
    return ok({ [spec.one]: item });
  }

  if (method === "delete") {
    list.splice(list.indexOf(item), 1);
    return ok({ message: `${spec.label} deleted successfully` });
  }

  return null;
}
