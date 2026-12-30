// What a JobPilot comparison shows on each plan. The full result is always
// stored, so upgrading shows the detail of reports made before.
//
// Free (standard): the match score and its category scores, the
// classification, eligibility, what's missing, the ATS check and keyword coverage, and
// the top recommendations.
// Pro (advanced): plus the evidence-based evaluation of every requirement,
// the detailed findings, the profile check, how the score was worked out, the
// job-specific bullet rewrites and every recommendation.

const FREE_RECOMMENDATIONS = 3;

function limitedMatch(match) {
  if (!match || typeof match !== "object") return match;
  const categories = Object.fromEntries(Object.entries(match.categories || {}).map(([key, category]) => [
    key,
    { key: category.key ?? key, label: category.label, weight: category.weight, score: category.score, locked: true }
  ]));
  return {
    ...match,
    categories,
    // Questions about inferred skills stay: answering them is how the score is made fair
    findings: { confirmable: match.findings?.confirmable || [], parsingIssues: match.findings?.parsingIssues || [] }
  };
}

// The result as a Free plan sees it; Pro gets it unchanged
function resultForPlan(result, advanced) {
  if (advanced || !result || typeof result !== "object") return result;
  const recommendations = Array.isArray(result.recommendations) ? result.recommendations : [];
  return {
    ...result,
    match: limitedMatch(result.match),
    rewrites: { suggestions: [], before: null, after: null },
    recommendations: recommendations.slice(0, FREE_RECOMMENDATIONS),
    limited: {
      evidence: true,
      rewrites: Array.isArray(result.rewrites?.suggestions) ? result.rewrites.suggestions.length : 0,
      recommendations: Math.max(0, recommendations.length - FREE_RECOMMENDATIONS)
    }
  };
}

module.exports = { resultForPlan, FREE_RECOMMENDATIONS };
