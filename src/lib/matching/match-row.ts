import type { MatchResult } from "./engine";

/** A match result as a job_matches row. */
export function matchRowFor(userId: string, jobId: string, m: MatchResult) {
  return {
    user_id: userId,
    job_id: jobId,
    score: m.score,
    classification: m.classification,
    eligibility_status: m.eligibility,
    matched_skills: m.matchedSkills,
    missing_skills: m.missingSkills,
    mandatory_requirements: m.mandatory,
    scoring_breakdown: m.breakdown,
    explanation: m.explanation,
    suggested_cv_type: m.suggestedCv,
    recommended_action: m.recommendedAction,
    scoring_version: m.scoringVersion,
  };
}
