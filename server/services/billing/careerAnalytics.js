const { gapsFromCheck, planProgress } = require("../careerPrep/gapPlan");

// Career analytics (Pro): trends across the person's own records. The Job
// Tracker's applications, JobPilot's match reports, interview practice,
// built resumes and skill plans. Plain counting over what's there; nothing
// is predicted. Shared with the demo.

const STATUSES = ["saved", "applied", "interview", "offer", "rejected"];
const DAY = 24 * 60 * 60 * 1000;

const iso = (value) => (value ? new Date(value).toISOString() : null);
const round = (value, places = 0) => (Number.isFinite(value) ? Math.round(value * 10 ** places) / 10 ** places : null);
const average = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
const monthOf = (value) => new Date(value).toISOString().slice(0, 7);
const keyOf = (text) => String(text || "").toLowerCase().replace(/[^a-z0-9+#.]+/g, " ").trim();

// The last n months, oldest first: ["2026-08", ..., "2026-12"]
function lastMonths(now, count = 6) {
  const months = [];
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  for (let index = count - 1; index >= 0; index -= 1) {
    months.push(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - index, 1)).toISOString().slice(0, 7));
  }
  return months;
}

function applicationStats(applications, months) {
  const byStatus = Object.fromEntries(STATUSES.map((status) => [status, 0]));
  for (const item of applications) byStatus[item.status] = (byStatus[item.status] || 0) + 1;
  const sent = applications.filter((item) => item.status !== "saved").length;
  const heard = byStatus.interview + byStatus.offer;
  const perMonth = months.map((month) => ({
    month,
    added: applications.filter((item) => item.createdAt && monthOf(item.createdAt) === month).length,
    applied: applications.filter((item) => item.appliedOn && item.appliedOn.slice(0, 7) === month).length
  }));
  return {
    total: applications.length,
    byStatus,
    sent,
    interviewRate: sent ? round((heard / sent) * 100) : null,
    offerRate: sent ? round((byStatus.offer / sent) * 100) : null,
    perMonth
  };
}

function matchStats(reports) {
  const scored = reports.filter((item) => Number.isFinite(item.overall)).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const trend = scored.slice(-20).map((item) => ({
    at: iso(item.createdAt),
    overall: item.overall,
    ats: Number.isFinite(item.atsScore) ? item.atsScore : null,
    title: [item.jobTitle, item.company && `at ${item.company}`].filter(Boolean).join(" ") || "Untitled job"
  }));
  const half = Math.floor(scored.length / 2);
  const early = average(scored.slice(0, half).map((item) => item.overall));
  const late = average(scored.slice(half).map((item) => item.overall));
  return {
    count: scored.length,
    average: round(average(scored.map((item) => item.overall))),
    best: scored.length ? Math.max(...scored.map((item) => item.overall)) : null,
    atsAverage: round(average(scored.filter((item) => Number.isFinite(item.atsScore)).map((item) => item.atsScore))),
    change: scored.length >= 4 ? round(late - early) : null,
    trend
  };
}

function interviewStats(preps, now) {
  const attempts = [];
  for (const prep of preps) {
    for (const question of prep.questions || []) {
      for (const attempt of question.attempts || []) {
        if (Number.isFinite(attempt.score)) attempts.push({ score: attempt.score, at: attempt.at, kind: question.kind || "technical", topic: question.topic || "General", followUp: Boolean(question.followUpOf) });
      }
    }
  }
  attempts.sort((a, b) => new Date(a.at) - new Date(b.at));

  // Average score per week, for the last 8 weeks with practice
  const weeks = new Map();
  for (const attempt of attempts) {
    const start = new Date(attempt.at);
    start.setUTCHours(0, 0, 0, 0);
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    const key = start.toISOString().slice(0, 10);
    weeks.set(key, [...(weeks.get(key) || []), attempt.score]);
  }
  const trend = [...weeks.entries()].slice(-8).map(([week, scores]) => ({ week, average: round(average(scores), 1), count: scores.length }));

  const group = (key) => {
    const map = new Map();
    for (const attempt of attempts) map.set(attempt[key], [...(map.get(attempt[key]) || []), attempt.score]);
    return [...map.entries()].map(([name, scores]) => ({ name, average: round(average(scores), 1), count: scores.length }));
  };

  const recent = attempts.filter((attempt) => now - new Date(attempt.at) <= 14 * DAY);
  return {
    answered: attempts.length,
    average: round(average(attempts.map((attempt) => attempt.score)), 1),
    recentAverage: round(average(recent.map((attempt) => attempt.score)), 1),
    followUps: attempts.filter((attempt) => attempt.followUp).length,
    trend,
    byKind: group("kind").sort((a, b) => b.count - a.count),
    weakestTopics: group("topic").filter((item) => item.count >= 1).sort((a, b) => a.average - b.average || b.count - a.count).slice(0, 5)
  };
}

function resumeStats(documents, months) {
  const resumes = documents.filter((item) => item.kind === "resume");
  const saved = resumes.filter((item) => !item.expiresAt);
  const groups = new Map();
  for (const item of saved) if (item.groupKey) groups.set(item.groupKey, (groups.get(item.groupKey) || 0) + 1);
  return {
    built: resumes.length,
    saved: saved.length,
    letters: documents.filter((item) => item.kind === "cover-letter").length,
    jobsWithVersions: [...groups.values()].filter((count) => count > 1).length,
    perMonth: months.map((month) => ({ month, saved: saved.filter((item) => monthOf(item.savedAt || item.createdAt) === month).length }))
  };
}

// The skills the person's match reports keep finding missing, most often
// first, and whether a skill plan already covers each
function skillStats(reports, plans) {
  const counts = new Map();
  for (const report of reports) {
    for (const gap of gapsFromCheck(report.result, report.confirmations)) {
      const key = keyOf(gap.name);
      if (!key) continue;
      const row = counts.get(key) || { skill: gap.name, count: 0, required: 0 };
      row.count += 1;
      if (gap.importance === "required") row.required += 1;
      counts.set(key, row);
    }
  }
  const planned = new Set(plans.flatMap((plan) => (plan.skills || []).map((skill) => keyOf(skill.name))));
  return {
    recommendations: [...counts.values()]
      .sort((a, b) => b.count - a.count || b.required - a.required)
      .slice(0, 8)
      .map((row) => ({ ...row, inPlan: planned.has(keyOf(row.skill)) })),
    plans: plans.slice(0, 6).map((plan) => ({ id: String(plan._id || plan.id), title: plan.title, percent: planProgress(plan.skills || []).percent }))
  };
}

// Short, factual observations from the numbers above
function insightsFrom({ applications, match, interview, resumes, skills }) {
  const notes = [];
  if (applications.sent >= 3 && applications.interviewRate !== null) {
    notes.push(applications.interviewRate >= 20
      ? { tone: "good", text: `${applications.interviewRate}% of the jobs you applied to led to an interview or offer.` }
      : { tone: "tip", text: `${applications.interviewRate}% of your applications have led to interviews so far. Tailoring the resume to each job (CV Maker with the job description) usually helps.` });
  }
  if (match.change !== null) {
    notes.push(match.change > 0
      ? { tone: "good", text: `Your match scores are up ${match.change} points between your earlier and later checks.` }
      : { tone: "tip", text: `Your recent match scores are ${Math.abs(match.change)} points lower than earlier ones. The roles may be a stretch, or the resume may need tailoring.` });
  }
  if (match.atsAverage !== null && match.atsAverage < 70) {
    notes.push({ tone: "tip", text: `Your resumes average ${match.atsAverage} on the ATS check. Fix the failed checks in JobPilot's ATS tab first.` });
  }
  const weak = interview.weakestTopics[0];
  if (weak && weak.average !== null && weak.average < 3.5) {
    notes.push({ tone: "tip", text: `${weak.name} is your lowest-scoring interview topic (${weak.average} of 5). Practise it next.` });
  }
  if (interview.recentAverage !== null && interview.average !== null && interview.recentAverage > interview.average) {
    notes.push({ tone: "good", text: `Your answers in the last two weeks average ${interview.recentAverage} of 5, above your overall ${interview.average}.` });
  }
  const unplanned = skills.recommendations.find((row) => !row.inPlan && row.count >= 2);
  if (unplanned) {
    notes.push({ tone: "tip", text: `${unplanned.skill} was missing in ${unplanned.count} of your job checks. A skill plan can cover it.` });
  }
  if (resumes.built && !resumes.saved) {
    notes.push({ tone: "tip", text: "None of your built resumes are saved. Save the ones you send, so you can find and compare them later." });
  }
  return notes.slice(0, 6);
}

// -> { generatedAt, applications, match, interview, resumes, skills, insights }
function buildAnalytics({ applications = [], reports = [], preps = [], documents = [], plans = [], now = new Date() }) {
  const months = lastMonths(now);
  const result = {
    generatedAt: iso(now),
    applications: applicationStats(applications, months),
    match: matchStats(reports),
    interview: interviewStats(preps, now),
    resumes: resumeStats(documents, months),
    skills: skillStats(reports, plans)
  };
  return { ...result, insights: insightsFrom(result) };
}

module.exports = { buildAnalytics, lastMonths };
