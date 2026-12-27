const mongoose = require("mongoose");
const Course = require("../models/Course");
const { MAX_COURSES, validateCourse, newestCourseFirst } = require("../services/sections/courseRules");

function handleError(res, error) {
  if (error.name === "ValidationError") {
    return res.status(400).json({ success: false, message: error.message });
  }

  console.error("Course error:", error);

  return res.status(500).json({ success: false, message: "Unable to process course" });
}

async function findOwned(req, res) {
  if (!mongoose.isValidObjectId(req.params.courseId)) {
    res.status(400).json({ success: false, message: "Invalid course ID" });
    return null;
  }

  const course = await Course.findOne({ _id: req.params.courseId, userId: req.session.userId });

  if (!course) {
    res.status(404).json({ success: false, message: "Course not found" });
    return null;
  }

  return course;
}

// GET /api/courses
exports.getCourses = async (req, res) => {
  try {
    const courses = await Course.find({ userId: req.session.userId });
    return res.json({ success: true, max: MAX_COURSES, courses: courses.sort(newestCourseFirst) });
  } catch (error) {
    return handleError(res, error);
  }
};

// POST /api/courses
exports.createCourse = async (req, res) => {
  try {
    const userId = req.session.userId;

    if ((await Course.countDocuments({ userId })) >= MAX_COURSES) {
      return res.status(400).json({ success: false, message: `You can add up to ${MAX_COURSES} courses` });
    }

    const result = validateCourse(req.body || {});
    if (result.error) return res.status(400).json({ success: false, message: result.error });

    const course = await Course.create({ ...result.data, userId });
    return res.status(201).json({ success: true, course });
  } catch (error) {
    return handleError(res, error);
  }
};

// PATCH /api/courses/:courseId
exports.updateCourse = async (req, res) => {
  try {
    const course = await findOwned(req, res);
    if (!course) return;

    const result = validateCourse(req.body || {}, course);
    if (result.error) return res.status(400).json({ success: false, message: result.error });

    course.set(result.data);
    await course.save();
    return res.json({ success: true, course });
  } catch (error) {
    return handleError(res, error);
  }
};

// DELETE /api/courses/:courseId
exports.deleteCourse = async (req, res) => {
  try {
    const course = await findOwned(req, res);
    if (!course) return;

    await course.deleteOne();
    return res.json({ success: true, message: "Course deleted successfully" });
  } catch (error) {
    return handleError(res, error);
  }
};

