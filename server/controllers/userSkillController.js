const mongoose = require("mongoose");
const UserSkill = require("../models/UserSkill");
const SkillAssociation = require("../models/SkillAssociation");
const UserSkillQuota = require("../models/UserSkillQuota");
const SkillCatalog = require("../models/SkillCatalog");
const { findSimilar } = require("../utils/skillSimilarity");
const { checkSkillWithAi } = require("../services/skillCheckAi");
const { SKILL_TYPES, normalizeSkillName } = require("../models/UserSkill");
const { SKILL_LIMITS } = require("../models/UserSkillQuota");

// Star rules: important skills are rated 4/5 or more, and the very
// important ones (the first 15 important, in the user's order) 5/5
const MIN_IMPORTANT_RATING = 4;
const VERY_IMPORTANT_RATING = 5;

const { maxSkills: MAX_SKILLS, maxImportant: MAX_IMPORTANT, veryImportant: VERY_IMPORTANT } = SKILL_LIMITS;

const editableFields = [
  "name",
  "rating",
  "lastUsedYear",
  "skillType",
  "isImportant",
  "onResume"
];

// Merges the request onto the existing skill (for PATCH) and validates
// the result. Returns { data } or { error }.
function validateSkill(body, existing = null) {
  for (const key of Object.keys(body)) {
    if (!editableFields.includes(key)) {
      return { error: `Unsupported field: ${key}` };
    }
  }

  const pick = (key, fallback) =>
    body[key] === undefined ? existing?.[key] ?? fallback : body[key];

  const name = pick("name", undefined);
  const isImportant = pick("isImportant", false);
  // With no rating given: 3/5, or the lowest an important skill can have
  const rating = pick("rating", isImportant === true ? MIN_IMPORTANT_RATING : 3);
  const lastUsedYear = pick("lastUsedYear", null);
  const skillType = pick("skillType", "technical");
  const onResume = pick("onResume", false);

  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 100
  ) {
    return { error: "Skill name must be 1–100 characters" };
  }

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { error: "Rating must be a whole number from 1 to 5" };
  }

  const currentYear = new Date().getFullYear();

  if (
    lastUsedYear !== null &&
    (!Number.isInteger(lastUsedYear) ||
      lastUsedYear < 1950 ||
      lastUsedYear > currentYear)
  ) {
    return { error: `Last-used year must be between 1950 and ${currentYear}` };
  }

  if (!SKILL_TYPES.includes(skillType)) {
    return { error: "Skill type must be technical or soft" };
  }

  if (typeof isImportant !== "boolean") {
    return { error: "isImportant must be true or false" };
  }

  if (typeof onResume !== "boolean") {
    return { error: "onResume must be true or false" };
  }

  // Important skills are the strong ones: rated 4/5 or higher
  if (isImportant && rating < MIN_IMPORTANT_RATING) {
    return { error: `Important skills must be rated ${MIN_IMPORTANT_RATING}/5 or higher` };
  }

  const cleanedName = name.trim().replace(/\s+/g, " ");

  return {
    data: {
      name: cleanedName,
      normalizedName: normalizeSkillName(cleanedName),
      rating,
      lastUsedYear,
      skillType,
      isImportant,
      onResume,
      // Chosen for the resumes: no longer left off them either
      ...(onResume ? { showInResume: true } : {})
    }
  };
}

function handleError(res, error) {
  if (error.code === 11000) {
    return res.status(409).json({
      success: false,
      message: "This skill already exists"
    });
  }

  if (error.name === "ValidationError") {
    return res.status(400).json({
      success: false,
      message: error.message
    });
  }

  console.error("User skill error:", error);

  return res.status(500).json({
    success: false,
    message: "Unable to process skill"
  });
}

const limitMessages = {
  maxSkills: `You can add up to ${MAX_SKILLS} skills`,
  maxImportant: `You can mark up to ${MAX_IMPORTANT} skills as important`
};

const limitReached = (res, limit) =>
  res.status(409).json({
    success: false,
    message: limitMessages[limit]
  });

// Which list a skill shows in on the Skills page
const groupOf = (skill) =>
  skill.isImportant ? "important" : skill.skillType;

const GROUP_FILTERS = {
  important: { isImportant: true },
  technical: { isImportant: false, skillType: "technical" },
  soft: { isImportant: false, skillType: "soft" }
};

const GROUP_RANK = { important: 0, technical: 1, soft: 2 };

// Group, then the user's order, then highest rating, then most recently used
const compareSkills = (a, b) =>
  GROUP_RANK[groupOf(a)] - GROUP_RANK[groupOf(b)] ||
  (a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity) ||
  b.rating - a.rating ||
  (b.lastUsedYear ?? 0) - (a.lastUsedYear ?? 0) ||
  a.normalizedName.localeCompare(b.normalizedName);

// The very important skills: the first 15 important ones in the user's order
async function veryImportantIds(userId) {
  const important = await UserSkill.find({ userId, isImportant: true }).lean();
  return important.sort(compareSkills).slice(0, VERY_IMPORTANT).map((skill) => String(skill._id));
}

// Raises any skill rated below its tier: important ones to 4/5, very
// important ones to 5/5. Runs after every change that can move a skill into
// a tier (marking it important, reordering, deleting one above it), and
// when the skills load, which also brings older skills up to these rules.
async function applyStarRules(userId) {
  await UserSkill.updateMany(
    { userId, isImportant: true, rating: { $lt: MIN_IMPORTANT_RATING } },
    { $set: { rating: MIN_IMPORTANT_RATING } }
  );
  await UserSkill.updateMany(
    { userId, _id: { $in: await veryImportantIds(userId) }, rating: { $lt: VERY_IMPORTANT_RATING } },
    { $set: { rating: VERY_IMPORTANT_RATING } }
  );
}

// Every skill, in Skills page order, with the counts and limits
async function skillList(userId) {
  const skills = (await UserSkill.find({ userId })).sort(compareSkills);
  return {
    total: skills.length,
    importantCount: skills.filter((skill) => skill.isImportant).length,
    limits: {
      maxSkills: MAX_SKILLS,
      maxImportant: MAX_IMPORTANT,
      veryImportant: VERY_IMPORTANT
    },
    skills
  };
}

// GET /api/skills
exports.getSkills = async (req, res) => {
  try {
    await applyStarRules(req.session.userId);

    return res.json({ success: true, ...(await skillList(req.session.userId)) });
  } catch (error) {
    return handleError(res, error);
  }
};

// POST /api/skills
// Reserves a quota slot first, then creates; the slot is given back if
// the create fails (e.g. duplicate name).
exports.createSkill = async (req, res) => {
  try {
    const userId = req.session.userId;
    const result = validateSkill(req.body || {});

    if (result.error) {
      return res.status(400).json({
        success: false,
        message: result.error
      });
    }

    const slots = { total: 1, important: result.data.isImportant ? 1 : 0 };
    const limit = await UserSkillQuota.reserve(userId, slots);

    if (limit) return limitReached(res, limit);

    let skill;

    try {
      skill = await UserSkill.create({
        ...result.data,
        sortOrder: result.data.isImportant ? Date.now() : null,
        userId
      });
    } catch (error) {
      await UserSkillQuota.release(userId, slots);
      throw error;
    }

    // One of the first 15 important skills is rated 5/5
    if (skill.isImportant) await applyStarRules(userId);
    const list = await skillList(userId);

    return res.status(201).json({
      success: true,
      skill: list.skills.find((item) => item._id.equals(skill._id)) || skill,
      ...list
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// PATCH /api/skills/:skillId
// Promoting to important reserves a slot; demoting releases one. The update
// only applies if isImportant hasn't changed since it was read, so two
// simultaneous promotions of the same skill can't count it twice.
exports.updateSkill = async (req, res) => {
  try {
    const userId = req.session.userId;
    const { skillId } = req.params;

    if (!mongoose.isValidObjectId(skillId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid skill ID"
      });
    }

    const skill = await UserSkill.findOne({ _id: skillId, userId });

    if (!skill) {
      return res.status(404).json({
        success: false,
        message: "Skill not found"
      });
    }

    const result = validateSkill(req.body || {}, skill);

    if (result.error) {
      return res.status(400).json({
        success: false,
        message: result.error
      });
    }

    // A very important skill stays 5/5 while it's in the top 15
    if (
      result.data.isImportant &&
      result.data.rating < VERY_IMPORTANT_RATING &&
      skill.isImportant &&
      (await veryImportantIds(userId)).includes(String(skill._id))
    ) {
      return res.status(400).json({
        success: false,
        message: `Very important skills are rated ${VERY_IMPORTANT_RATING}/5. Move it below the top ${VERY_IMPORTANT} on the Important list to rate it lower.`
      });
    }

    const promoted = result.data.isImportant && !skill.isImportant;
    const demoted = !result.data.isImportant && skill.isImportant;
    const movedGroup = groupOf(result.data) !== groupOf(skill);

    if (promoted) {
      const limit = await UserSkillQuota.reserve(userId, { important: 1 });
      if (limit) return limitReached(res, limit);
    }

    let updated;

    try {
      updated = await UserSkill.findOneAndUpdate(
        { _id: skillId, userId, isImportant: skill.isImportant },
        {
          $set: {
            ...result.data,
            // A skill moving to another list loses its old position:
            // last in Important, unplaced in Technical/Soft
            ...(movedGroup && { sortOrder: promoted ? Date.now() : null })
          }
        },
        { new: true, runValidators: true }
      );
    } catch (error) {
      if (promoted) await UserSkillQuota.release(userId, { important: 1 });
      throw error;
    }

    if (!updated) {
      if (promoted) await UserSkillQuota.release(userId, { important: 1 });

      return res.status(409).json({
        success: false,
        message: "This skill was changed or deleted elsewhere. Reload and try again."
      });
    }

    if (demoted) await UserSkillQuota.release(userId, { important: 1 });

    if (promoted || demoted) await applyStarRules(userId);
    const list = await skillList(userId);

    return res.json({
      success: true,
      skill: list.skills.find((item) => item._id.equals(updated._id)) || updated,
      ...list
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// PUT /api/skills/order  { group, skillIds: [...] }
// group: important | technical | soft. skillIds must be exactly the
// user's skills in that group, in the new order.
exports.reorderSkills = async (req, res) => {
  try {
    const userId = req.session.userId;
    const { group, skillIds } = req.body || {};

    if (
      !Object.hasOwn(GROUP_FILTERS, group) ||
      !Array.isArray(skillIds) ||
      skillIds.length > MAX_SKILLS ||
      !skillIds.every((id) => mongoose.isValidObjectId(id)) ||
      new Set(skillIds.map(String)).size !== skillIds.length
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid skill order"
      });
    }

    const filter = { userId, ...GROUP_FILTERS[group] };
    const current = await UserSkill.find(filter, { _id: 1 }).lean();
    const currentIds = new Set(current.map((skill) => String(skill._id)));

    if (
      currentIds.size !== skillIds.length ||
      !skillIds.every((id) => currentIds.has(String(id)))
    ) {
      return res.status(409).json({
        success: false,
        message: "Your skills changed. Reload and try again."
      });
    }

    await UserSkill.bulkWrite(
      skillIds.map((id, index) => ({
        updateOne: {
          filter: { _id: id, ...filter },
          update: { $set: { sortOrder: index } }
        }
      }))
    );

    // A skill moved into the top 15 is rated 5/5
    if (group === "important") await applyStarRules(userId);

    return res.json({
      success: true,
      message: "Order saved",
      ...(await skillList(userId))
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// POST /api/skills/check  { name }
// Before adding a new skill: is it already on the Skills page, does it look
// like one that is (typo, "ReactJS" vs "React"), and is it spelled right?
// Uses Claude when ANTHROPIC_API_KEY is set, plus rule-based matching
// against the user's skills and the skill catalog either way.
exports.checkSkill = async (req, res) => {
  try {
    const userId = req.session.userId;
    const rawName = req.body?.name;

    if (typeof rawName !== "string" || !rawName.trim() || rawName.trim().length > 100) {
      return res.status(400).json({
        success: false,
        message: "Skill name must be 1–100 characters"
      });
    }

    const name = rawName.trim().replace(/\s+/g, " ");
    const normalized = normalizeSkillName(name);

    const skills = await UserSkill.find({ userId }).lean();
    const existing = skills.find((skill) => skill.normalizedName === normalized) || null;

    if (existing) {
      return res.json({
        success: true,
        checkedBy: "rules",
        existing,
        similar: [],
        suggestion: null,
        skillType: existing.skillType
      });
    }

    const catalog = await SkillCatalog.find({}, { name: 1, skillType: 1 }).lean();
    const catalogMatch =
      catalog.find((item) => normalizeSkillName(item.name) === normalized) ||
      findSimilar(name, catalog, 1)[0] ||
      null;

    const ai = await checkSkillWithAi(name, skills.map((skill) => skill.name));

    // Look-alikes already on the Skills page
    const similar = findSimilar(name, skills);
    for (const sameName of ai?.sameAs || []) {
      const skill = skills.find((item) => item.name === sameName);
      if (skill && !similar.includes(skill)) similar.push(skill);
    }

    // A better spelling, if any (also fixes capitalization: "javascript")
    const corrected = ai?.correctedName || catalogMatch?.name || null;
    const suggestion = corrected && corrected !== name ? corrected : null;

    return res.json({
      success: true,
      checkedBy: ai ? "ai" : "rules",
      existing: null,
      similar,
      suggestion,
      skillType: catalogMatch?.skillType || ai?.skillType || "technical"
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// PATCH /api/skills/resume  { ids, onResume }
// Chooses a group of skills for the resumes, or takes them off, at once
exports.setOnResume = async (req, res) => {
  try {
    const userId = req.session.userId;
    const { ids, onResume } = req.body || {};

    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > MAX_SKILLS ||
      !ids.every((id) => mongoose.isValidObjectId(id)) ||
      typeof onResume !== "boolean"
    ) {
      return res.status(400).json({
        success: false,
        message: "Send the skill ids and onResume (true or false)"
      });
    }

    const result = await UserSkill.updateMany(
      { userId, _id: { $in: ids } },
      { $set: { onResume, ...(onResume ? { showInResume: true } : {}) } }
    );

    return res.json({
      success: true,
      updated: result.matchedCount
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// DELETE /api/skills/:skillId
// Removes the skill, its links and its quota slots
exports.deleteSkill = async (req, res) => {
  try {
    const userId = req.session.userId;
    const { skillId } = req.params;

    if (!mongoose.isValidObjectId(skillId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid skill ID"
      });
    }

    // Only one of several simultaneous deletes gets the document back
    const skill = await UserSkill.findOneAndDelete({ _id: skillId, userId });

    if (!skill) {
      return res.status(404).json({
        success: false,
        message: "Skill not found"
      });
    }

    await UserSkillQuota.release(userId, {
      total: 1,
      important: skill.isImportant ? 1 : 0
    });

    await SkillAssociation.deleteMany({ userId, skillId: skill._id });

    // The next important skill may move up into the top 15
    if (skill.isImportant) await applyStarRules(userId);

    return res.json({
      success: true,
      message: "Skill deleted successfully"
    });
  } catch (error) {
    return handleError(res, error);
  }
};
