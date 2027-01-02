/**
 * Extracts requirements from a vacancy's text. Deterministic and explainable:
 * every extracted item keeps the sentence it came from.
 */
import { CERTIFICATIONS, COUNTRY_PRIORITY, SKILL_CONCEPTS, type ConceptCategory } from "./taxonomy";
import { containsAny, containsTerm, normaliseText, splitSentences, uniq } from "./text";

export type Strength = "required" | "preferred";

export interface CertRequirement {
  id: string;
  label: string;
  strength: Strength;
  orEquivalent: boolean;
  evidence: string;
}

export interface DegreeRequirement {
  level: "bachelor" | "master" | "doctorate" | "diploma" | "unspecified";
  fields: string[];
  strength: Strength;
  evidence: string;
}

export interface RestrictionRequirement {
  kind: "nationality" | "work_authorisation" | "registration";
  description: string;
  /** Countries/groups the requirement names, normalised (e.g. "Saudi Arabia", "GCC"). */
  targets: string[];
  evidence: string;
}

export interface JobRequirements {
  skillIds: string[];
  skillIdsByCategory: Record<ConceptCategory, string[]>;
  certifications: CertRequirement[];
  minExperienceYears: number | null;
  experienceEvidence: string | null;
  degree: DegreeRequirement | null;
  restrictions: RestrictionRequirement[];
}

const PREFERRED_WORDS = ["preferred", "preferable", "preferably", "advantage", "advantageous", "desirable", "plus", "nice to have", "added advantage", "bonus", "ideally"];

/** Requirements are treated as required unless the sentence marks them as preferred. */
function strengthOf(sentence: string): Strength {
  const s = normaliseText(sentence);
  if (containsAny(s, PREFERRED_WORDS)) return "preferred";
  return "required";
}

export function detectConcepts(text: string): Record<ConceptCategory, string[]> {
  const t = normaliseText(text);
  const out: Record<ConceptCategory, string[]> = { technical: [], responsibility: [] };
  for (const c of SKILL_CONCEPTS) {
    if (containsAny(t, c.terms)) out[c.category].push(c.id);
  }
  return out;
}

/** Returns certification ids mentioned in the text, most specific first. */
export function detectCertificationIds(text: string): string[] {
  const t = normaliseText(text);
  const found: string[] = [];
  for (const cert of CERTIFICATIONS) {
    if (containsAny(t, cert.terms)) found.push(cert.id);
  }
  // "NEBOSH Diploma" also matches the generic "nebosh" term of the IGC; drop the generic hit.
  if (found.includes("nebosh_diploma") && found.includes("nebosh_igc")) {
    const specificIgc = containsAny(t, ["nebosh igc", "nebosh international general certificate", "nebosh general certificate", "nebosh certificate", "nebosh ngc"]);
    if (!specificIgc) found.splice(found.indexOf("nebosh_igc"), 1);
  }
  if (found.includes("nebosh_env") && found.includes("nebosh_igc")) {
    const specificIgc = containsAny(t, ["nebosh igc", "nebosh international general certificate", "nebosh general certificate", "nebosh ngc"]);
    if (!specificIgc) found.splice(found.indexOf("nebosh_igc"), 1);
  }
  // A specific lead auditor certificate makes the generic one redundant.
  if (found.includes("lead_auditor") && found.some((f) => f.endsWith("_la"))) {
    found.splice(found.indexOf("lead_auditor"), 1);
  }
  return found;
}

function extractCertifications(sentences: string[]): CertRequirement[] {
  const byId = new Map<string, CertRequirement>();
  for (const sentence of sentences) {
    const ids = detectCertificationIds(sentence);
    if (ids.length === 0) continue;
    const s = normaliseText(sentence);
    const strength = strengthOf(sentence);
    const orEquivalent = /or equivalent|or similar|equivalent/.test(s);
    // "NEBOSH or IOSH" style alternatives: treat every listed cert as preferred-or-equivalent alternatives.
    const isAlternative = ids.length > 1 && /\bor\b|\//.test(s);
    for (const id of ids) {
      const cert = CERTIFICATIONS.find((c) => c.id === id)!;
      const existing = byId.get(id);
      const req: CertRequirement = {
        id,
        label: cert.label,
        strength: isAlternative ? "preferred" : strength,
        orEquivalent: orEquivalent || isAlternative,
        evidence: sentence.slice(0, 240),
      };
      if (!existing || (existing.strength === "preferred" && req.strength === "required")) byId.set(id, req);
    }
    if (isAlternative && strength === "required") {
      // Keep one synthetic "any of" requirement so the mandatory check still exists.
      byId.set(`any:${ids.join("|")}`, {
        id: `any:${ids.join("|")}`,
        label: ids.map((i) => CERTIFICATIONS.find((c) => c.id === i)!.label).join(" or "),
        strength: "required",
        orEquivalent: true,
        evidence: sentence.slice(0, 240),
      });
    }
  }
  return Array.from(byId.values());
}

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15 };

function extractExperience(sentences: string[]): { years: number | null; evidence: string | null } {
  let best: { years: number; evidence: string } | null = null;
  const re = /(?:minimum|min\.?|at least|over)?\s*(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen)\s*(?:\+|plus)?\s*(?:(?:-|to)\s*(\d{1,2}))?\s*\+?\s*(?:years?|yrs?)\b/i;
  for (const sentence of sentences) {
    const s = normaliseText(sentence);
    if (!/experience|exp\b|experienced/.test(s)) continue;
    const m = s.match(re);
    if (!m) continue;
    const raw = m[1];
    const years = /^\d+$/.test(raw) ? parseInt(raw, 10) : NUMBER_WORDS[raw];
    if (!years || years > 40) continue;
    if (!best || years > best.years) best = { years, evidence: sentence.slice(0, 240) };
  }
  return best ? { years: best.years, evidence: best.evidence } : { years: null, evidence: null };
}

const DEGREE_FIELDS = [
  "engineering", "environmental science", "environmental engineering", "occupational health", "occupational safety",
  "safety engineering", "civil engineering", "mechanical engineering", "electrical engineering", "chemical engineering",
  "industrial engineering", "biomedical engineering", "science", "chemistry", "biology", "geology", "sustainability",
  "environmental management", "health and safety", "fire safety", "public health",
];

function extractDegree(sentences: string[]): DegreeRequirement | null {
  for (const sentence of sentences) {
    const s = normaliseText(sentence);
    let level: DegreeRequirement["level"] | null = null;
    if (/\b(phd|doctorate)\b/.test(s)) level = "doctorate";
    else if (/\b(master'?s?|msc|m\.sc|m\.s\.|mba|postgraduate)\b/.test(s) && !/bachelor|b\.?sc|\bbe\b|b\.e\b|b\.tech/.test(s)) level = "master";
    else if (/\b(bachelor'?s?|b\.?sc|bsc|b\.e\b|\bbe\b|b\.tech|btech|b\.s\b|bs\b|undergraduate|graduate degree|university degree|engineering degree|degree in|degree)\b/.test(s)) level = "bachelor";
    else if (/\bdiploma in\b|\bdae\b/.test(s) && !/nebosh/.test(s)) level = "diploma";
    if (!level) continue;
    if (/nebosh diploma|nebosh idip/.test(s) && level === "diploma") continue;
    const fields = uniq(DEGREE_FIELDS.filter((f) => containsTerm(s, f)));
    return { level, fields, strength: strengthOf(sentence), evidence: sentence.slice(0, 240) };
  }
  return null;
}

const NATIONALITY_GROUPS: { target: string; terms: string[] }[] = [
  { target: "Saudi Arabia", terms: ["saudi national", "saudi nationals", "ksa national", "ksa nationals", "saudis only", "saudi only", "saudization", "saudisation", "saudi citizens"] },
  { target: "United Arab Emirates", terms: ["uae national", "uae nationals", "emirati", "emiratis", "emiratisation", "emiratization"] },
  { target: "Qatar", terms: ["qatari national", "qatari nationals", "qatarization", "qatarisation"] },
  { target: "Oman", terms: ["omani national", "omani nationals", "omanisation", "omanization"] },
  { target: "Kuwait", terms: ["kuwaiti national", "kuwaiti nationals", "kuwaitisation", "kuwaitization"] },
  { target: "Bahrain", terms: ["bahraini national", "bahraini nationals", "bahrainisation"] },
  { target: "GCC", terms: ["gcc national", "gcc nationals"] },
  { target: "Pakistan", terms: ["pakistani national", "pakistani nationals"] },
  { target: "India", terms: ["indian national", "indian nationals"] },
  { target: "Australia", terms: ["australian citizen", "australian citizens", "australian citizenship"] },
  { target: "Singapore", terms: ["singaporean only", "singaporeans only", "singapore citizen", "singapore citizens", "singapore citizenship", "only singaporean", "only singaporeans", "singaporean or pr", "singaporeans and prs", "singaporean and pr"] },
  { target: "Malaysia", terms: ["malaysian only", "malaysians only", "only malaysian", "only malaysians", "malaysian citizen", "malaysian citizens", "malaysian citizenship", "malaysian national", "malaysian nationals", "malaysian nationality"] },
  { target: "Indonesia", terms: ["indonesian only", "indonesians only", "only indonesian", "only indonesians", "indonesian citizen", "indonesian citizens", "indonesian citizenship", "indonesian national", "indonesian nationals", "indonesian nationality", "warga negara indonesia", "wni"] },
  { target: "United Kingdom", terms: ["british citizen", "british citizens", "uk citizen", "uk national"] },
];

function extractRestrictions(sentences: string[]): RestrictionRequirement[] {
  const out: RestrictionRequirement[] = [];
  const seen = new Set<string>();
  const push = (r: RestrictionRequirement) => {
    const key = `${r.kind}:${r.targets.join(",")}:${r.description}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(r);
    }
  };
  for (const sentence of sentences) {
    const s = normaliseText(sentence);
    const evidence = sentence.slice(0, 240);

    for (const g of NATIONALITY_GROUPS) {
      // "Malaysian citizens preferred" doesn't close the job to others.
      if (/\bprefer/.test(s) && ["Singapore", "Malaysia", "Indonesia"].includes(g.target)) continue;
      if (containsAny(s, g.terms)) {
        push({ kind: "nationality", description: `Open to ${g.target === "GCC" ? "GCC" : g.target} nationals only`, targets: [g.target], evidence });
      }
    }
    if (/\b(nationals|citizens) only\b|only (for )?(locals|nationals)|local candidates only|locals only/.test(s) && !out.some((r) => r.kind === "nationality" && r.evidence === evidence)) {
      push({ kind: "nationality", description: "Restricted to local nationals", targets: [], evidence });
    }

    const rtw = s.match(/right to work in (?:the )?([a-z ]+?)(?:[.,;]|$| without| and)/);
    if (rtw) {
      const target = matchCountry(rtw[1]) ?? rtw[1].trim();
      push({ kind: "work_authorisation", description: `Must have the right to work in ${target}`, targets: [target], evidence });
    }
    if (/transferable (iqama|visa)|iqama transferable|valid (?:uae |saudi |qatar |oman )?(?:work )?visa|visit visa holders|currently (?:based|residing|living) in|must be (?:based|residing|located|available) in|in[- ]country candidates|locally available|immediate joiners? (?:from|in) /.test(s)) {
      const target = detectCountries(s)[0];
      push({
        kind: "work_authorisation",
        description: target ? `Must already be in, or able to work in, ${target}` : "Must already hold a local visa or residency",
        targets: target ? [target] : [],
        evidence,
      });
    }
    if (/\bchartered\b|registered (?:with|member)|registration with|saudi council of engineers|\bsce\b|pec regist|pakistan engineering council|cmiosh/.test(s)) {
      push({ kind: "registration", description: "Professional registration or chartered status required", targets: [], evidence });
    }
  }
  return out;
}

export function matchCountry(fragment: string): string | null {
  const t = normaliseText(fragment);
  for (const c of COUNTRY_PRIORITY) {
    if (containsAny(t, c.aliases)) return c.country;
  }
  return null;
}

/** Countries mentioned in the text (by name or city), in order of appearance. */
export function detectCountries(text: string): string[] {
  const t = normaliseText(text);
  const hits: { country: string; index: number }[] = [];
  for (const c of COUNTRY_PRIORITY) {
    for (const term of [...c.aliases, ...c.cities]) {
      const re = new RegExp(`(?<![a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`, "i");
      const m = re.exec(t);
      if (m) hits.push({ country: c.country, index: m.index });
    }
  }
  hits.sort((a, b) => a.index - b.index);
  return uniq(hits.map((h) => h.country));
}

export function detectCity(text: string): { city: string; country: string } | null {
  const t = normaliseText(text);
  let best: { city: string; country: string; index: number } | null = null;
  for (const c of COUNTRY_PRIORITY) {
    for (const city of c.cities) {
      const re = new RegExp(`(?<![a-z0-9])${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`, "i");
      const m = re.exec(t);
      if (m && (!best || m.index < best.index)) best = { city, country: c.country, index: m.index };
    }
  }
  if (!best) return null;
  const pretty = best.city.replace(/\b\w/g, (ch) => ch.toUpperCase());
  return { city: pretty, country: best.country };
}

export function extractJobRequirements(title: string, description: string): JobRequirements {
  const full = `${title}\n${description}`;
  const sentences = splitSentences(description);
  const concepts = detectConcepts(full);
  const exp = extractExperience(sentences);
  return {
    skillIds: [...concepts.technical, ...concepts.responsibility],
    skillIdsByCategory: concepts,
    certifications: extractCertifications(sentences),
    minExperienceYears: exp.years,
    experienceEvidence: exp.evidence,
    degree: extractDegree(sentences),
    restrictions: extractRestrictions([title, ...sentences]),
  };
}
