// Editing the designed resumes by hand: changing, adding and removing
// entries. Changes and new entries are saved once in the resume settings
// (rewrites), so every design shows them; removing an entry is for that one
// resume design only (its hiddenEntries). The portfolio and profile keep the
// original. The server's rules are in resumeSettingsRules.js.

// [field, label] for each kind of entry: the parts a resume shows
export const ENTRY_FIELDS = {
  experience: [["title", "Job title"], ["organization", "Company"], ["location", "Location"], ["dates", "Dates"], ["summary", "Intro line (shown for your latest job)"]],
  education: [["degree", "Degree"], ["fieldOfStudy", "Field of study"], ["institution", "School"], ["location", "Location"], ["dates", "Dates"], ["grade", "Grade"]],
  projects: [["title", "Project name"], ["role", "Your role"], ["source", "Type of project"], ["dates", "Dates"], ["description", "Description (the resume shows its first sentence)"]],
  volunteering: [["title", "Role"], ["subtitle", "Organization"], ["dates", "Dates"], ["description", "Description"]],
  achievements: [["title", "Achievement"], ["subtitle", "Given by"], ["dates", "Date"], ["description", "Description"]],
  certifications: [["title", "Certification"], ["subtitle", "Issued by"], ["dates", "Date"]],
  publications: [["title", "Title"], ["subtitle", "Published in"], ["dates", "Date"]],
  patents: [["title", "Title"], ["subtitle", "Patent office or number"], ["dates", "Date"]],
  interests: [["title", "Interest"]],
  courses: [["title", "Course"], ["subtitle", "Provider"], ["dates", "Completed"]],
  languages: [["title", "Language"], ["subtitle", "Proficiency"]],
  testScores: [["title", "Test"], ["subtitle", "Score"], ["dates", "Test date"]],
  skills: [["name", "Skill"], ["skillType", "Type"]]
};

// Fields picked from a list, with their choices
export const SELECT_FIELDS = {
  skillType: [["technical", "Technical skill"], ["soft", "Soft skill"]]
};

// The field a new entry can't go without: its title (a skill's name)
export const requiredField = (section) => ENTRY_FIELDS[section][0][0];

// Sections whose entries list bullets on the resume
export const BULLET_SECTIONS = ["experience"];

export const CONTACT_FIELDS = [
  ["name", "Name"], ["line", "Headline (under your name)"], ["email", "Email"], ["phone", "Phone"],
  ["location", "Location"], ["linkedin", "LinkedIn"], ["github", "GitHub"], ["portfolio", "Portfolio"]
];

// The portfolio list each section's entries come from
export const LIST_OF = {
  experience: "experiences", education: "educations", projects: "projects", volunteering: "volunteering",
  achievements: "achievements", certifications: "certifications", publications: "publications", patents: "patents", interests: "interests",
  courses: "courses", languages: "languages", testScores: "testScores", skills: "skills"
};

export const entryKey = (target) => `${target.section}:${target.id}`;

// Sections that take new entries on the resume page
export const ADDABLE = Object.keys(ENTRY_FIELDS);

// An id for an entry added on the resume page, like MongoDB's
export const newEntryId = () =>
  [...crypto.getRandomValues(new Uint8Array(12))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

// Empty fields for a new entry
export function blankValues(section) {
  const values = Object.fromEntries(ENTRY_FIELDS[section].map(([field]) => [field, SELECT_FIELDS[field]?.[0][0] || ""]));
  if (BULLET_SECTIONS.includes(section)) values.bullets = [""];
  return values;
}

const sameValue = (a, b) => (Array.isArray(a) ? JSON.stringify(a) === JSON.stringify(b) : (a || "") === (b || ""));

// The settings change that makes the resume show `values`. start: what the
// modal opened with; original: what the portfolio alone shows (both from
// editableValues). Only changed parts are saved, so later changes in the
// portfolio still come through.
// Returns { rewrite, hideFields, showFields } for PATCH /api/resume-settings
export function editChange(target, values, original, start = original) {
  if (target.section === "summary") {
    const text = values.summary.trim();
    return { rewrite: { summary: text && !sameValue(text, original.summary) ? text : null } };
  }

  if (target.section === "contact") {
    const contact = {};
    const hideFields = [];
    const showFields = [];
    let line;
    for (const [field] of CONTACT_FIELDS) {
      const value = values[field].trim();
      // Left as it was (it may be hidden by the location switch): no change
      if (sameValue(value, start[field])) continue;
      // The name can't be left off; the other details can
      const fieldKey = field === "line" ? "page:line" : `contact:${field}`;
      if (!value && field !== "name") hideFields.push(fieldKey);
      else if (field !== "name") showFields.push(fieldKey);
      const next = !value || sameValue(value, original[field]) ? null : value;
      if (field === "line") line = next;
      else contact[field] = next;
    }
    return { rewrite: { contact, ...(line !== undefined ? { line } : {}) }, hideFields, showFields };
  }

  // An entry added on the resume page is stored whole
  if (target.added) {
    const entry = { added: true };
    for (const [field] of ENTRY_FIELDS[target.section]) if (values[field].trim()) entry[field] = values[field].trim();
    if (values.bullets) entry.bullets = values.bullets.map((bullet) => bullet.trim()).filter(Boolean);
    return { rewrite: { entries: { [entryKey(target)]: entry } } };
  }

  const edit = {};
  for (const [field] of ENTRY_FIELDS[target.section]) {
    if (!sameValue(values[field].trim(), original[field])) edit[field] = values[field].trim();
  }
  if (values.bullets) {
    const bullets = values.bullets.map((bullet) => bullet.trim()).filter(Boolean);
    if (!sameValue(bullets, original.bullets)) edit.bullets = bullets;
  }
  return { rewrite: { entries: { [entryKey(target)]: Object.keys(edit).length ? edit : null } } };
}

// What the settings become with a change, on this page only (the live
// preview while typing; the server stores the real thing on Save)
export function withChange(settings, change) {
  const rewrites = { ...(settings.rewrites || {}) };
  const { rewrite = {} } = change;
  for (const key of ["summary", "line", "skillOrder"]) {
    if (rewrite[key] === null) delete rewrites[key];
    else if (rewrite[key]) rewrites[key] = rewrite[key];
  }
  if (rewrite.contact) {
    const contact = { ...(rewrites.contact || {}) };
    for (const [field, value] of Object.entries(rewrite.contact)) {
      if (value === null) delete contact[field];
      else contact[field] = value;
    }
    rewrites.contact = contact;
  }
  if (rewrite.entries) {
    const entries = { ...(rewrites.entries || {}) };
    for (const [key, edit] of Object.entries(rewrite.entries)) {
      if (edit === null) delete entries[key];
      else entries[key] = edit;
    }
    rewrites.entries = entries;
  }
  const hidden = new Set(settings.hiddenFields || []);
  (change.hideFields || []).forEach((key) => hidden.add(key));
  (change.showFields || []).forEach((key) => hidden.delete(key));
  return { ...settings, rewrites, hiddenFields: [...hidden] };
}

// Takes an entry off one resume design only; it can be brought back there
export const removeChange = (target, designId) => ({ designId, hideEntries: [entryKey(target)] });

// Deletes an entry written on the resume page from every resume
export const deleteChange = (target) => ({ rewrite: { entries: { [entryKey(target)]: null } } });

// Skills in the order they were dragged into (ids), or null for the usual order
export const skillOrderChange = (ids) => ({ rewrite: { skillOrder: ids } });

// Brings back entries removed from one resume design ("projects:<id>").
// Entries removed from every resume by an earlier version of this page
// (marked removed in rewrites) come back everywhere.
export function bringBackChanges(keys, settings, designId) {
  const everywhere = keys.filter((key) => settings.rewrites?.entries?.[key]?.removed);
  return [
    { designId, showEntries: keys },
    ...(everywhere.length ? [{ rewrite: { entries: Object.fromEntries(everywhere.map((key) => [key, null])) } }] : [])
  ];
}

// The change that puts back the portfolio's own text for one part
export function restoreChange(target) {
  if (target.section === "summary") return { rewrite: { summary: null } };
  if (target.section === "contact") {
    const fields = CONTACT_FIELDS.map(([field]) => field).filter((field) => field !== "line");
    return {
      rewrite: { line: null, contact: Object.fromEntries(fields.map((field) => [field, null])) },
      showFields: ["page:line", ...fields.filter((field) => field !== "name").map((field) => `contact:${field}`)]
    };
  }
  return { rewrite: { entries: { [entryKey(target)]: null } } };
}

// The settings without this part's edits: what the portfolio alone shows
export const withoutEdits = (settings, target) => withChange(settings, restoreChange(target));
