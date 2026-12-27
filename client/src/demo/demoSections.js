import { MAX_COURSES, newestCourseFirst, validateCourse } from "../../../server/services/sections/courseRules";
import { MAX_LANGUAGES, PROFICIENCIES, byProficiency, normalizeLanguageName, validateLanguage } from "../../../server/services/sections/languageRules";
import { newId } from "./demoStore";

// The server's /api/courses and /api/languages (controllers/courseController.js,
// languageController.js), by the same rules (server/services/sections/), on the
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
  }
};

// Sample accounts were recorded before these sections existed: they start empty
export function listOf(store, section) {
  store[`/api/${section}`] ||= { success: true, max: SECTIONS[section].max, [section]: [] };
  return store[`/api/${section}`][section];
}

// The reply, or null if the path isn't one of these sections
export function sectionReply(store, method, path, body) {
  const [, , section, id, more] = path.split("/");
  const spec = SECTIONS[section];
  if (!spec || more) return null;
  const list = listOf(store, section);

  if (method === "get" && !id) {
    list.sort(spec.order);
    return ok({ max: spec.max, ...spec.extra(), [section]: list });
  }

  if (method === "post" && !id) {
    if (list.length >= spec.max) return fail(400, `You can add up to ${spec.max} ${section}`);
    const result = spec.validate(body || {});
    if (result.error) return fail(400, result.error);
    if (spec.duplicate?.(list, result.data)) return fail(409, spec.duplicateMessage);
    const now = new Date().toISOString();
    const item = { _id: newId(), ...result.data, showInPortfolio: true, showInResume: true, createdAt: now, updatedAt: now };
    list.push(item);
    list.sort(spec.order);
    return ok({ [spec.one]: item }, 201);
  }

  if (!/^[a-f0-9]{24}$/i.test(id || "")) return fail(400, `Invalid ${spec.one} ID`);
  const item = list.find((entry) => entry._id === id);
  if (!item) return fail(404, `${spec.label} not found`);

  if (method === "patch") {
    const result = spec.validate(body || {}, item);
    if (result.error) return fail(400, result.error);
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
