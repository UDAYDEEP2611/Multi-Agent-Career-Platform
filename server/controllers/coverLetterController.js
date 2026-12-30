const User = require("../models/User");
const { gatherResumeData } = require("../services/resume/resumeData");
const { writeCoverLetter, parseLetterRequest } = require("../services/resume/coverLetter");
const { ollamaStatus, createOllamaLlm } = require("../services/resume/ollama");
const { recordGenerated } = require("./documentController");

// One letter at a time per user: the local model handles one request at a time
const running = new Set();

// POST /api/cover-letter
// { jobDescription, company?, jobTitle?, hiringManager?, length: short|medium|long, useAi? }
// Writes a cover letter from the portfolio (entries with Show in resume on).
// The AI writes it when it's on; otherwise it's put together by rules.
// Replies { letter, job, match: { overall, used, gaps }, aiUsed, ai, notes,
// document }: the letter is kept as a temporary document (Save for future
// review keeps it)
exports.writeLetter = async (req, res) => {
  const userId = String(req.session.userId);
  const request = parseLetterRequest(req.body);
  if (request.error) return res.status(400).json({ success: false, message: request.error });
  if (running.has(userId)) {
    return res.status(409).json({ success: false, message: "A letter is already being written. Wait for it to finish." });
  }

  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });

  running.add(userId);
  try {
    const user = await User.findById(userId).select("username email").lean();
    const [source, ai] = await Promise.all([
      gatherResumeData(userId, user, { audience: "resume" }),
      request.useAi ? ollamaStatus() : Promise.resolve({ available: false, message: "Udovra's writing is off for this letter." })
    ]);
    const llm = ai.available ? createOllamaLlm() : null;
    const result = await writeCoverLetter({ source, request, llm, signal: controller.signal });
    const document = await recordGenerated(req, "cover-letter", result, {
      title: result.job?.jobTitle || request.jobTitle,
      company: result.job?.company || request.company,
      applicationId: req.body?.applicationId
    });
    return res.json({ success: true, ...result, ai, document });
  } catch (error) {
    if (controller.signal.aborted) return undefined;
    console.error("Cover letter error:", error);
    return res.status(500).json({ success: false, message: "Unable to write the cover letter" });
  } finally {
    running.delete(userId);
  }
};
