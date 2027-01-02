/**
 * Deterministic, explainable job matching (no AI API needed).
 *
 * Weights (from the brief):
 *   Relevant experience 25 · Qualifications & certifications 20 ·
 *   Technical competencies 20 · Job responsibilities 15 ·
 *   Industry relevance 10 · Location & preferences 10  = 100
 *
 * A mandatory requirement that the profile clearly does not meet caps the
 * score at 69, so the job drops below the 70% "best matches" line. A
 * requirement the profile cannot confirm is flagged "needs verification"
 * and never assumed to be met.
 */
import {
  CERTIFICATIONS,
  COUNTRY_PRIORITY,
  DEFAULT_COUNTRY_POINTS,
  INDUSTRY_BUCKETS,
  SENIORITY_TERMS,
  SKILL_CONCEPTS,
  TITLE_FAMILIES,
  UNKNOWN_COUNTRY_POINTS,
} from "./taxonomy";
import { detectCertificationIds, detectConcepts, extractJobRequirements, type JobRequirements } from "./requirements";
import { hseRole } from "./role";
import { clamp, containsAny, normaliseText, uniq } from "./text";

export const SCORING_VERSION = "deterministic-v3";

/** An advert shorter than this gives only its title, so the match can't be checked. */
export const TITLE_ONLY_CHARS = 80;
/** The most a title-only advert can score: it stays visible, below every job that was really compared. */
export const TITLE_ONLY_MAX = 70;

export type Classification = "strong" | "good" | "possible" | "low";
export type Eligibility = "eligible" | "needs_verification" | "not_eligible";
export type RequirementStatus = "met" | "not_met" | "unverified";
export type CvType = "hse_engineer" | "environmental_sustainability" | "hse_compliance" | "international_hse";

export interface CandidateForMatching {
  skills: string[];
  experienceAreas: string[];
  summary?: string | null;
  experienceText?: string[];
  certifications: { name: string; status?: string | null }[];
  education: { degree?: string | null; field?: string | null; institution?: string | null }[];
  totalExperienceYears: number | null;
  country: string | null;
  nationality: string | null;
  sectors: string[];
  workAuthorisation: string[];
  preferredCountries: string[];
  excludedCountries: string[];
}

export interface JobForMatching {
  title: string;
  description: string;
  company?: string | null;
  country?: string | null;
  workArrangement?: string | null;
  visaSponsorship?: string | null;
}

export interface MandatoryCheck {
  kind: "degree" | "certification" | "experience" | "registration" | "nationality" | "work_authorisation";
  requirement: string;
  status: RequirementStatus;
  detail: string;
  evidence?: string | null;
}

export interface ScoreComponent {
  key: "experience" | "qualifications" | "technical" | "responsibilities" | "industry" | "location";
  label: string;
  points: number;
  max: number;
  reasons: string[];
}

export interface MatchResult {
  score: number;
  rawScore: number;
  classification: Classification;
  eligibility: Eligibility;
  matchedSkills: string[];
  missingSkills: string[];
  mandatory: MandatoryCheck[];
  breakdown: ScoreComponent[];
  explanation: string;
  suggestedCv: CvType;
  recommendedAction: string;
  requirements: JobRequirements;
  scoringVersion: string;
}

export const CV_TYPE_LABELS: Record<CvType | "other", string> = {
  hse_engineer: "HSE Engineer CV",
  environmental_sustainability: "Environmental / Sustainability CV",
  hse_compliance: "HSE Compliance CV",
  international_hse: "International HSE CV",
  other: "Other CV",
};

export function classify(score: number): Classification {
  if (score >= 85) return "strong";
  if (score >= 70) return "good";
  if (score >= 55) return "possible";
  return "low";
}

export const CLASSIFICATION_LABELS: Record<Classification, string> = {
  strong: "Strong match",
  good: "Good match",
  possible: "Possible match",
  low: "Low match",
};

const conceptLabel = (id: string) => SKILL_CONCEPTS.find((c) => c.id === id)?.label ?? id;
const certLabel = (id: string) => CERTIFICATIONS.find((c) => c.id === id)?.label ?? id;

function candidateConceptIds(c: CandidateForMatching): Set<string> {
  const text = [...c.skills, ...c.experienceAreas, c.summary ?? "", ...(c.experienceText ?? [])].join("\n");
  const found = detectConcepts(text);
  return new Set([...found.technical, ...found.responsibility]);
}

function candidateCertIds(c: CandidateForMatching): Set<string> {
  const held = c.certifications.filter((x) => !x.status || !/progress|studying|pursuing|planned|expired/i.test(x.status));
  return new Set(detectCertificationIds(held.map((x) => x.name).join("\n")));
}

function holdsCert(held: Set<string>, reqId: string, orEquivalent: boolean): boolean {
  if (reqId.startsWith("any:")) {
    return reqId.slice(4).split("|").some((id) => holdsCert(held, id, true));
  }
  if (held.has(reqId)) return true;
  // Holding a higher certificate satisfies a lower one (e.g. NEBOSH Diploma covers IGC).
  const higher = CERTIFICATIONS.filter((c) => c.equivalents?.length && c.id === reqId).flatMap((c) => c.equivalents ?? []);
  if (higher.some((id) => held.has(id))) return true;
  if (orEquivalent) {
    const family = reqId.split("_")[0];
    return Array.from(held).some((h) => h.split("_")[0] === family);
  }
  return false;
}

const DEGREE_RANK = { diploma: 1, bachelor: 2, unspecified: 2, master: 3, doctorate: 4 } as const;

function candidateDegreeLevel(c: CandidateForMatching): number {
  let best = 0;
  for (const e of c.education) {
    const d = normaliseText(`${e.degree ?? ""} ${e.field ?? ""}`);
    if (/phd|doctor/.test(d)) best = Math.max(best, 4);
    else if (/master|msc|m\.sc|mba|\bms\b|\bme\b/.test(d)) best = Math.max(best, 3);
    else if (/bachelor|\bbs\b|bsc|b\.sc|\bbe\b|b\.e|btech|b\.tech|\bba\b|degree/.test(d)) best = Math.max(best, 2);
    else if (/diploma|dae/.test(d)) best = Math.max(best, 1);
  }
  return best;
}

function candidateDegreeText(c: CandidateForMatching): string {
  return normaliseText(c.education.map((e) => `${e.degree ?? ""} ${e.field ?? ""}`).join(" "));
}

function countryInList(country: string, list: string[]): number {
  const n = normaliseText(country);
  return list.findIndex((x) => normaliseText(x) === n);
}

const GCC = ["Saudi Arabia", "United Arab Emirates", "Qatar", "Oman", "Bahrain", "Kuwait"];

function buildMandatoryChecks(req: JobRequirements, c: CandidateForMatching, heldCerts: Set<string>, job: JobForMatching): MandatoryCheck[] {
  const checks: MandatoryCheck[] = [];

  // Degree
  if (req.degree && req.degree.strength === "required") {
    const needed = DEGREE_RANK[req.degree.level];
    const have = candidateDegreeLevel(c);
    const degreeText = candidateDegreeText(c);
    const fields = req.degree.fields;
    const label = `${req.degree.level === "unspecified" ? "Degree" : req.degree.level[0].toUpperCase() + req.degree.level.slice(1) + "'s degree"}${fields.length ? ` in ${fields.join(" / ")}` : ""}`;
    if (have === 0) {
      checks.push({ kind: "degree", requirement: label, status: "unverified", detail: "Your profile has no education entry yet, so this cannot be confirmed.", evidence: req.degree.evidence });
    } else if (have < needed) {
      checks.push({ kind: "degree", requirement: label, status: "not_met", detail: "The advert asks for a higher degree level than your profile shows.", evidence: req.degree.evidence });
    } else if (fields.length === 0 || fields.some((f) => degreeText.includes(f)) || (fields.includes("engineering") && degreeText.includes("engineering")) || fields.includes("science") && /engineering|science/.test(degreeText)) {
      checks.push({ kind: "degree", requirement: label, status: "met", detail: "Your degree meets the stated requirement.", evidence: req.degree.evidence });
    } else {
      checks.push({ kind: "degree", requirement: label, status: "unverified", detail: "Your degree is in a different field. Check whether related degrees are accepted.", evidence: req.degree.evidence });
    }
  }

  // Certifications (required only; preferred ones show up as missing skills)
  for (const cert of req.certifications.filter((x) => x.strength === "required")) {
    // Skip individual alternatives when an "any of" requirement covers them
    if (!cert.id.startsWith("any:") && req.certifications.some((x) => x.id.startsWith("any:") && x.id.includes(cert.id))) continue;
    const met = holdsCert(heldCerts, cert.id, cert.orEquivalent);
    checks.push({
      kind: "certification",
      requirement: cert.label + (cert.orEquivalent && !cert.id.startsWith("any:") ? " (or equivalent)" : ""),
      status: met ? "met" : "not_met",
      detail: met ? "Listed in your profile." : "Not in your verified certifications.",
      evidence: cert.evidence,
    });
  }

  // Experience
  if (req.minExperienceYears !== null) {
    const yrs = c.totalExperienceYears;
    checks.push({
      kind: "experience",
      requirement: `At least ${req.minExperienceYears} years' experience`,
      status: yrs === null ? "unverified" : yrs >= req.minExperienceYears ? "met" : "not_met",
      detail: yrs === null ? "Your profile doesn't state total years of experience yet. Add it once confirmed from your CV." : `Your profile states ${yrs} years.`,
      evidence: req.experienceEvidence,
    });
  }

  // Restrictions
  for (const r of req.restrictions) {
    if (r.kind === "nationality") {
      let status: RequirementStatus = "unverified";
      let detail = "Your nationality isn't recorded in your profile, so this can't be checked.";
      if (c.nationality) {
        const nat = c.nationality;
        const ok = r.targets.length > 0 && r.targets.some((t) => (t === "GCC" ? GCC.some((g) => countryInList(g, [nat]) >= 0) : countryInList(t, [nat]) >= 0));
        status = r.targets.length === 0 ? "unverified" : ok ? "met" : "not_met";
        detail = status === "met" ? "Your nationality matches." : status === "not_met" ? `Restricted to ${r.targets.join(", ")} nationals.` : "The advert says local nationals only. Check whether that includes you.";
      }
      checks.push({ kind: "nationality", requirement: r.description, status, detail, evidence: r.evidence });
    } else if (r.kind === "work_authorisation") {
      const authorised = r.targets.length > 0 && r.targets.some((t) => countryInList(t, c.workAuthorisation) >= 0 || (c.country && countryInList(t, [c.country]) >= 0));
      const noSponsorship = /no visa|not provide visa|without sponsorship|no sponsorship/.test(normaliseText(`${job.description} ${job.visaSponsorship ?? ""}`));
      checks.push({
        kind: "work_authorisation",
        requirement: r.description,
        status: authorised ? "met" : noSponsorship ? "not_met" : "unverified",
        detail: authorised ? "Your profile shows you can work there." : noSponsorship ? "The advert says no visa sponsorship, and your profile doesn't list work rights there." : "Your profile doesn't list work rights there. Check before applying.",
        evidence: r.evidence,
      });
    } else {
      checks.push({ kind: "registration", requirement: r.description, status: "unverified", detail: "Professional registrations aren't recorded in your profile yet.", evidence: r.evidence });
    }
  }
  return checks;
}

function titleRelevance(title: string, description: string): { points: number; reason: string } {
  const t = normaliseText(title);
  let best: (typeof TITLE_FAMILIES)[number] | null = null;
  for (const f of TITLE_FAMILIES) {
    if (containsAny(t, f.terms) && (!best || f.weight > best.weight)) best = f;
  }
  if (best) return { points: Math.round(12 * best.weight), reason: `Job title is in the ${best.label} family.` };
  const d = normaliseText(description);
  if (TITLE_FAMILIES.some((f) => containsAny(d, f.terms))) return { points: 5, reason: "Title isn't an HSE title, but the description involves HSE work." };
  return { points: 0, reason: "The job title and description aren't HSE or environmental roles." };
}

function seniorityAdjustment(title: string, c: CandidateForMatching): { delta: number; reason: string | null } {
  const t = normaliseText(title);
  if (containsAny(t, SENIORITY_TERMS.tooSenior) && !/assistant manager|assistant/.test(t)) {
    if (c.totalExperienceYears === null || c.totalExperienceYears < 8) {
      return { delta: -4, reason: "This looks like a senior or management role, which may need more experience than your profile confirms." };
    }
  }
  if (containsAny(t, SENIORITY_TERMS.tooJunior)) return { delta: -3, reason: "This is a trainee or internship-level role." };
  return { delta: 0, reason: null };
}

export function suggestCv(req: JobRequirements, job: JobForMatching, country: string | null): CvType {
  const t = normaliseText(job.title);
  const ids = new Set(req.skillIds);
  const envScore = ["env_monitoring", "biodiversity", "iso14001", "esg", "ifc"].filter((i) => ids.has(i)).length + (/environment|sustainab|esg|ecolog|climate|carbon/.test(t) ? 3 : 0);
  const complianceScore = ["regulatory", "audits", "iso45001", "ims", "sepa_nepra", "iso9001"].filter((i) => ids.has(i)).length + (/compliance|auditor|ims|iso/.test(t) ? 3 : 0);
  if (envScore >= 3 && envScore > complianceScore) return "environmental_sustainability";
  if (complianceScore >= 3 && complianceScore >= envScore) return "hse_compliance";
  if (country && normaliseText(country) !== "pakistan") return "international_hse";
  return "hse_engineer";
}

export function scoreJob(job: JobForMatching, c: CandidateForMatching): MatchResult {
  const req = extractJobRequirements(job.title, job.description);
  const candConcepts = candidateConceptIds(c);
  const heldCerts = candidateCertIds(c);
  const fullText = normaliseText(`${job.title}\n${job.company ?? ""}\n${job.description}`);
  const breakdown: ScoreComponent[] = [];

  // 1. Relevant experience (25)
  {
    const reasons: string[] = [];
    const tr = titleRelevance(job.title, job.description);
    reasons.push(tr.reason);
    let yearsPts: number;
    if (req.minExperienceYears === null) {
      yearsPts = c.totalExperienceYears === null ? 9 : 11;
      reasons.push("The advert doesn't state a minimum experience.");
    } else if (c.totalExperienceYears === null) {
      yearsPts = 6;
      reasons.push(`Asks for ${req.minExperienceYears}+ years. Your profile doesn't state your total years yet, so partial credit only.`);
    } else if (c.totalExperienceYears >= req.minExperienceYears) {
      yearsPts = 13;
      reasons.push(`Asks for ${req.minExperienceYears}+ years and your profile states ${c.totalExperienceYears}.`);
    } else {
      yearsPts = Math.round((13 * c.totalExperienceYears) / req.minExperienceYears);
      reasons.push(`Asks for ${req.minExperienceYears}+ years and your profile states ${c.totalExperienceYears}.`);
    }
    const sen = seniorityAdjustment(job.title, c);
    if (sen.reason) reasons.push(sen.reason);
    breakdown.push({ key: "experience", label: "Relevant experience", max: 25, points: clamp(tr.points + yearsPts + sen.delta, 0, 25), reasons });
  }

  const mandatory = buildMandatoryChecks(req, c, heldCerts, job);

  // 2. Qualifications & certifications (20)
  {
    const reasons: string[] = [];
    const degreeCheck = mandatory.find((m) => m.kind === "degree");
    let degreePts = 8;
    if (degreeCheck) {
      degreePts = degreeCheck.status === "met" ? 8 : degreeCheck.status === "unverified" ? 5 : 0;
      reasons.push(`Degree: ${degreeCheck.detail}`);
    } else if (req.degree) {
      reasons.push("A degree is mentioned as preferred.");
      degreePts = candidateDegreeLevel(c) > 0 ? 8 : 5;
    } else {
      reasons.push("No specific degree requirement found.");
    }
    let certPts: number;
    const requiredCerts = req.certifications.filter((x) => x.strength === "required" && !req.certifications.some((y) => y.id.startsWith("any:") && y.id !== x.id && y.id.includes(x.id)));
    const preferredCerts = req.certifications.filter((x) => x.strength === "preferred");
    if (requiredCerts.length > 0) {
      const met = requiredCerts.filter((x) => holdsCert(heldCerts, x.id, x.orEquivalent)).length;
      certPts = Math.round((12 * met) / requiredCerts.length);
      reasons.push(`Required certifications held: ${met} of ${requiredCerts.length}.`);
    } else if (preferredCerts.length > 0) {
      const met = preferredCerts.filter((x) => holdsCert(heldCerts, x.id, x.orEquivalent)).length;
      certPts = 8 + Math.round((4 * met) / preferredCerts.length);
      reasons.push(`Preferred certifications held: ${met} of ${preferredCerts.length}.`);
    } else {
      const hasHse = Array.from(heldCerts).some((id) => /nebosh|iosh|osha/.test(id));
      certPts = hasHse ? 11 : 7;
      reasons.push(hasHse ? "No certification is specified; your NEBOSH/IOSH-type certificate still counts in your favour." : "No certification is specified.");
    }
    breakdown.push({ key: "qualifications", label: "Qualifications & certifications", max: 20, points: clamp(degreePts + certPts, 0, 20), reasons });
  }

  // 3. Technical competencies (20) and 4. Responsibilities (15)
  const overlap = (ids: string[], max: number, neutral: number, cap: number, label: string, key: ScoreComponent["key"]) => {
    if (ids.length === 0) {
      breakdown.push({ key, label, max, points: neutral, reasons: ["The advert doesn't list specific items here; neutral score."] });
      return;
    }
    const matched = ids.filter((i) => candConcepts.has(i));
    const denom = Math.min(ids.length, cap);
    const points = clamp(Math.round((max * Math.min(matched.length, denom)) / denom), 0, max);
    breakdown.push({
      key,
      label,
      max,
      points,
      reasons: [`${matched.length} of ${ids.length} items found in your profile${matched.length ? `: ${matched.map(conceptLabel).join(", ")}` : ""}.`],
    });
  };
  overlap(req.skillIdsByCategory.technical, 20, 12, 6, "Technical competencies", "technical");
  overlap(req.skillIdsByCategory.responsibility, 15, 9, 5, "Job responsibilities", "responsibilities");

  // 5. Industry relevance (10)
  {
    const buckets = INDUSTRY_BUCKETS.filter((b) => containsAny(fullText, b.terms));
    const sectorText = normaliseText(c.sectors.join(" "));
    const sectorHit = buckets.find((b) => b.terms.some((term) => sectorText.includes(term.split(" ")[0])));
    let points: number;
    let reason: string;
    if (sectorHit) {
      points = 10;
      reason = `Industry (${sectorHit.label}) matches your sector experience.`;
    } else if (buckets.length) {
      const top = buckets.reduce((a, b) => (b.points > a.points ? b : a));
      points = Math.min(top.points, 8);
      reason = `Industry: ${top.label}.`;
    } else {
      points = 4;
      reason = "The industry isn't clear from the advert.";
    }
    breakdown.push({ key: "industry", label: "Industry relevance", max: 10, points, reasons: [reason] });
  }

  // 6. Location & preferences (10)
  {
    const country = job.country ?? null;
    let points: number;
    let reason: string;
    if (country && countryInList(country, c.excludedCountries) >= 0) {
      points = 0;
      reason = `${country} is in your excluded countries.`;
    } else if (country) {
      const idx = countryInList(country, c.preferredCountries);
      if (idx >= 0) {
        points = idx < 3 ? 10 : idx < 7 ? 9 : 8;
        reason = `${country} is priority #${idx + 1} in your target countries.`;
      } else {
        points = COUNTRY_PRIORITY.find((p) => p.country === country)?.points ?? DEFAULT_COUNTRY_POINTS;
        points = Math.min(points, 7);
        reason = `${country} isn't in your priority list, but it isn't excluded.`;
      }
    } else {
      points = UNKNOWN_COUNTRY_POINTS;
      reason = "Location not stated.";
    }
    if (job.workArrangement === "remote") {
      points = Math.max(points, 8);
      reason += " Remote role.";
    }
    breakdown.push({ key: "location", label: "Location & preferences", max: 10, points, reasons: [reason] });
  }

  // Gate: a job whose title isn't an HSE title is capped low. Words like "safety" or "compliance"
  // in the advert don't count: nearly every advert has them, and the neutral points above for
  // unstated items would then lift unrelated jobs to 80%+.
  const isHseRole = hseRole(job.title, job.description).isHse;
  const summed = clamp(Math.round(breakdown.reduce((s, b) => s + b.points, 0)), 0, 100);
  const rawScore = isHseRole ? summed : Math.min(summed, 40);
  const anyNotMet = mandatory.some((m) => m.status === "not_met");
  const anyUnverified = mandatory.some((m) => m.status === "unverified");
  const titleOnly = job.description.trim().length < TITLE_ONLY_CHARS;
  const score = Math.min(rawScore, anyNotMet ? 69 : titleOnly ? TITLE_ONLY_MAX : 100);
  const eligibility: Eligibility = anyNotMet ? "not_eligible" : anyUnverified ? "needs_verification" : "eligible";
  const classification = classify(score);

  const allJobSkillIds = req.skillIds;
  const matchedSkills = uniq([
    ...allJobSkillIds.filter((i) => candConcepts.has(i)).map(conceptLabel),
    ...req.certifications.filter((x) => !x.id.startsWith("any:") && holdsCert(heldCerts, x.id, x.orEquivalent)).map((x) => x.label),
  ]);
  const missingSkills = uniq([
    ...allJobSkillIds.filter((i) => !candConcepts.has(i)).map(conceptLabel),
    ...req.certifications.filter((x) => !x.id.startsWith("any:") && !holdsCert(heldCerts, x.id, x.orEquivalent)).map((x) => `${certLabel(x.id)}${x.strength === "preferred" ? " (preferred)" : ""}`),
  ]);

  const suggestedCv = suggestCv(req, job, job.country ?? null);
  const recommendedAction =
    titleOnly && !anyNotMet && score >= 55
      ? "Only the job title is known. Open the job and read the requirements before you apply."
      : anyNotMet
      ? "A mandatory requirement isn't met. Only apply if the advert allows exceptions."
      : classification === "strong"
        ? "Prepare an application now."
        : classification === "good"
          ? anyUnverified
            ? "Confirm the flagged requirements, then prepare an application."
            : "Review the gaps and prepare an application."
          : classification === "possible"
            ? "Below your 70% threshold. Review the gaps before spending time on it."
            : "Low match. Skip unless you have a specific reason to apply.";

  const top = [...breakdown].sort((a, b) => b.points / b.max - a.points / a.max);
  const explanation = [
    `Scored ${score}/100 (${CLASSIFICATION_LABELS[classification]}).`,
    !isHseRole ? "Capped at 40 because the advert isn't an HSE, environmental or sustainability role." : null,
    anyNotMet ? `Raw score ${rawScore} was capped at 69 because a mandatory requirement isn't met.` : null,
    titleOnly && rawScore > score ? `The source gives only the job title, so the score is held at ${TITLE_ONLY_MAX} until the full advert is known.` : null,
    `Strongest areas: ${top.slice(0, 2).map((b) => `${b.label} ${b.points}/${b.max}`).join(", ")}.`,
    `Weakest areas: ${top.slice(-2).map((b) => `${b.label} ${b.points}/${b.max}`).join(", ")}.`,
    anyUnverified ? "Some requirements can't be confirmed from your profile and are flagged for you to check." : null,
  ]
    .filter(Boolean)
    .join(" ");

  return {
    score,
    rawScore,
    classification,
    eligibility,
    matchedSkills,
    missingSkills,
    mandatory,
    breakdown,
    explanation,
    suggestedCv,
    recommendedAction,
    requirements: req,
    scoringVersion: SCORING_VERSION,
  };
}
