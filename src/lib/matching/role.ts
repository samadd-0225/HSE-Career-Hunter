/**
 * Is this vacancy an HSE job? (Sam, 2027-01-02: nurse managers, civil and I&C
 * engineers, professors and medical physicists were listed as 84% matches.)
 *
 * The job TITLE decides. Almost every advert mentions "safety", "environment"
 * or "compliance" somewhere in its text or company blurb, so the text alone
 * never makes a job an HSE job; it only confirms titles that could go either way.
 */
import { containsAny, normaliseText } from "./text";

/** Unmistakable HSE words: these win over another discipline in the same title. */
const CORE = [
  "hse", "hsse", "hsses", "hseq", "hsec", "qhse", "qhsse", "sheq", "ehs", "ehsq", "ehss", "esh", "eohs", "ohs", "ohse", "osh", "oh&s", "whs", "whse", "wsh", "h&s", "hs&e", "she",
  "health and safety", "health & safety", "health, safety", "health safety", "occupational safety", "occupational health", "occupational hygiene", "occupational hygienist",
  "industrial hygiene", "industrial hygienist", "nebosh", "safety officer", "safety engineer", "safety manager", "safety advisor", "safety adviser", "safety supervisor",
  "safety inspector", "safety coordinator", "safety co-ordinator", "safety specialist",
];

/** HSE titles unless the title names another profession. */
const HSE = [
  "safety", "environmental", "environment", "ecologist", "ecology", "biodiversity", "sustainability", "esg", "e&s", "esia", "iso 14001", "iso 45001",
  "permit to work", "ptw", "hazop", "decarbonisation", "decarbonization",
];

/** Could be HSE or not (a bank's compliance officer, a financial auditor): the advert's text has to confirm it. */
const UNSURE = [
  "compliance", "auditor", "iso", "ims", "ems", "management system", "management systems", "climate", "carbon", "environmental services", "waste management",
  "loss prevention", "fire", "emergency response", "emergency preparedness", "permit coordinator", "permit officer", "safety systems",
];

/** What confirms an unsure title; two different ones are needed. */
const EVIDENCE: string[][] = [
  ["hse", "ehs", "hsse", "qhse", "hseq", "sheq", "whs", "ohs"],
  ["health and safety", "health & safety", "occupational health", "occupational safety", "safety officer", "safety engineer"],
  ["iso 14001", "iso14001", "environmental management", "environmental compliance", "environmental monitoring"],
  ["iso 45001", "iso45001", "ohsas 18001"],
  ["nebosh", "iosh", "osha"],
  ["toolbox talk", "toolbox talks", "permit to work", "incident investigation", "near miss", "risk assessments", "hazard identification"],
  ["greenhouse gas", "ghg", "carbon footprint", "sustainability reporting", "esia", "ifc performance standards"],
];

/** "Safety" or "environment" in another sense; taken out of the title before it is read. */
const OTHER_SENSE =
  /\b(?:radiation|patient|food|drug|medication|medicines?|clinical|pharmaco|functional|trust (?:and|&)|online|child|ai|cyber|data|product|public)[\s-]+safety\b|\bsafety[\s-]+(?:valves?|stock|instrumented|physicist|critical software|shoes?|footwear|glass)\b|\b(?:work|working|cloud|development|dev|test|it|fast[\s-]paced|control(?:led)?)[\s-]+environments?\b|\benvironments? (?:artist|designer|concept)\b|\benvironmental (?:controls?|test(?:ing)?) (?:systems?|chamber)\b/g;

/** Professions that are never an HSE job, whatever else the title says. */
const OTHER_PROFESSION =
  /\b(?:nurses?|nursing|physicians?|physicists?|doctor|dentist|surgeon|pharmac(?:ist|y|ovigilance)|paramedics?|physiotherapist|psychologist|radiographer|medical (?:officer|director|physic\w*)|care (?:manager|excellence)|professors?|lecturers?|faculty|teachers?|tutors?|dean|phd|post-?doc\w*|scholarships?|software|developers?|devops|programmer|accountants?|cashier|sales\w*|recruiter|talent acquisition|lawyer|attorney|paralegal|chef|cook|housekeep\w*|janitor|cleaners?)\b/;

/** Another engineering or management discipline; only a core HSE word outweighs it. */
const OTHER_DISCIPLINE =
  /\b(?:civil|mechanical|electrical|structural|instrument\w*|i&c|e&i|mep|hvac|piping|chemical|petroleum|process|production|maintenance|network|platform|systems?|software|facilit(?:y|ies)|design|planning|quantity|materials?|project|commissioning|telecom\w*|automation|controls?) (?:engineer\w*|manager|supervisor|technician|designer|surveyor|inspector|foreman|superintendent)\b|\bmanager[\s,-]+(?:civil|mechanical|electrical|facilities|finance|procurement)\b/;

export interface HseRole {
  isHse: boolean;
  reason: string;
}

export function hseRole(title: string, description: string | null | undefined): HseRole {
  const raw = normaliseText(title);
  const t = raw.replace(OTHER_SENSE, " ");
  if (OTHER_PROFESSION.test(t)) return { isHse: false, reason: "The job title is a different profession." };
  if (containsAny(t, CORE)) return { isHse: true, reason: "The job title is an HSE title." };
  if (OTHER_DISCIPLINE.test(t) && !/\benvironmental (?:engineer|officer|specialist|manager|advis[eo]r|consultant|scientist|coordinator)/.test(t)) {
    return { isHse: false, reason: "The job title is a different discipline." };
  }
  const unsure = containsAny(t, UNSURE);
  // "Environmental services" (often cleaning) and "safety systems" are unsure although they contain an HSE word.
  const clear = containsAny(t.replace(/\b(?:environmental services?|safety systems?)\b/g, " "), HSE);
  if (clear) return { isHse: true, reason: "The job title is an HSE or environmental title." };
  if (unsure) {
    const d = normaliseText(description ?? "");
    const found = EVIDENCE.filter((terms) => containsAny(d, terms)).length;
    return found >= 2 ? { isHse: true, reason: "The advert confirms this is HSE work." } : { isHse: false, reason: "The advert doesn't show that this is HSE work." };
  }
  return { isHse: false, reason: "The job title isn't an HSE or environmental title." };
}

/** Saved jobs shown in the lists: HSE jobs, plus any the owner pasted or scored by hand. */
export function belongsInLists(job: { title: string; description: string | null; source_kind: string }, manualScore: number | null | undefined): boolean {
  return job.source_kind === "manual_post" || (manualScore ?? null) !== null || hseRole(job.title, job.description).isHse;
}
