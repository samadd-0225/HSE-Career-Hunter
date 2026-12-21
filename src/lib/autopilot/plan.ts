/**
 * Autopilot: turns the candidate profile (filled from the CV) into search
 * keywords and a set of job sources, so the app searches without the user
 * typing anything. Pure functions; the database side is in ./setup.ts.
 */
import type { Profile } from "../profile";
import type { SourceConfig } from "../sources/registry";
import { countryCodeFromName, countryNameFromCode } from "../sources/text";

export const AUTO_KEYWORD_SET_NAME = "From your CV";

/**
 * Company job lists that are checked automatically. Each account was seen
 * hosting HSE vacancies in the Gulf (evidence noted) and its public list was
 * read on 2026-12-18. Nothing here is guessed: an account that stops working
 * shows its error on the Sources page and can be paused there.
 */
export const CURATED_BOARDS: { config: SourceConfig; countries: string[]; evidence: string }[] = [
  {
    config: { provider: "workable", account: "jasarapmc", company: "Jasara PMC" },
    countries: ["Saudi Arabia"],
    evidence: "apply.workable.com/jasarapmc: HSE Officer, Senior HSE Engineer, Manager - Health, Safety & Environment (Saudi Arabia)",
  },
  {
    config: { provider: "workable", account: "enermech", company: "EnerMech" },
    countries: ["United Arab Emirates", "Saudi Arabia", "Qatar", "United Kingdom", "Australia"],
    evidence: "apply.workable.com/enermech: HSE Advisor - UAE",
  },
  {
    config: { provider: "workable", account: "eramtalent-1", company: "Eram Talent" },
    countries: ["Saudi Arabia", "United Arab Emirates", "Qatar"],
    evidence: "apply.workable.com/eramtalent-1: Health, Safety and Environment Specialist (Saudi Arabia), HSE Officer - MARAFIQ Approved",
  },
  {
    config: { provider: "workable", account: "tajhr", company: "Taj HR" },
    countries: ["Saudi Arabia", "United Arab Emirates"],
    evidence: "apply.workable.com/tajhr: HSE Analyst (Saudi Arabia)",
  },
  {
    config: { provider: "recruitee", company_slug: "hudsonmanpower", company: "Hudson Manpower" },
    countries: ["Saudi Arabia", "United Arab Emirates", "Qatar", "Oman", "Kuwait"],
    evidence: "hudsonmanpower.recruitee.com: Safety Engineer (Power OHTL projects, Saudi Arabia); new Gulf engineering jobs posted daily (read 2026-12-18)",
  },
];

/** Gulf countries that a UAE or Saudi Jooble key can search by place name. */
export const NEARBY_GULF = ["qa", "om", "kw", "bh"];

/**
 * Public job feeds checked automatically. RigJobsDirect (energy, oil and gas):
 * rigjobsdirect.com/rss.xml, a public RSS 2.0 feed of its newest 50 jobs, read 2026-12-21.
 */
export const CURATED_FEEDS: { config: SourceConfig; evidence: string }[] = [
  { config: { provider: "rss", url: "https://rigjobsdirect.com/rss.xml", label: "RigJobsDirect" }, evidence: "rss.xml: 50 items, e.g. \"HSE Supervisor at ACWA Power\"; the site lists NMDC Energy's HSE Officer (UAE)" },
];

const ROLE_WORD = /\b(?:engineer|officer|consultant|specialist|advis[eo]r|supervisor|coordinator|manager|inspector|lead|analyst|auditor|practitioner)\b/i;
const HSE_WORD = /\b(?:hse|ehs|she|hsse|qhse|hseq|safety|environment(?:al)?|health|e&s|esg|sustainability)\b/i;

/** "EHS Engineer (Freelance)" -> "EHS Engineer"; drops "Senior", "Site" and the like for wider searches. */
function cleanTitle(t: string): string {
  return t
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(?:senior|sr\.?|junior|jr\.?|site|assistant|trainee|graduate|lead)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Search titles from the profile: the CV's own HSE titles first, then the
 * usual names of the same job at a similar level. No seniority is added
 * that the CV doesn't support (managers only with 6+ years).
 */
export function cvSearchKeywords(profile: Pick<Profile, "current_position" | "headline" | "experience" | "skills" | "experience_areas" | "total_experience_years">): string[] {
  const own: string[] = [];
  const push = (list: string[], v: string | null | undefined) => {
    const c = v ? cleanTitle(v) : "";
    if (c && c.length <= 60 && HSE_WORD.test(c) && ROLE_WORD.test(c) && !list.some((x) => x.toLowerCase() === c.toLowerCase())) list.push(c);
  };
  push(own, profile.current_position);
  for (const part of (profile.headline ?? "").split(/[|,/•]/)) push(own, part);
  for (const e of profile.experience) push(own, e.title);

  const text = [...profile.skills, ...profile.experience_areas, ...own].join(" ").toLowerCase();
  const years = profile.total_experience_years ?? 0;
  const related: string[] = [];
  const hse = own.length === 0 || /\b(?:hse|ehs|hsse|qhse|safety)\b/.test(text);
  if (hse) related.push("HSE Engineer", "HSE Officer", "EHS Engineer", "EHS Officer", "Safety Engineer", "Safety Officer", "HSE Specialist", "HSE Coordinator", "HSE Advisor");
  if (/environment|biodiversity|e&s|ifc|ecolog|waste/.test(text)) related.push("Environmental Engineer", "Environmental Officer", "Environmental Specialist", "E&S Specialist");
  if (/esg|sustainab/.test(text)) related.push("Sustainability Officer");
  if (years >= 6) related.push("HSE Manager", "EHS Manager");

  const out = [...own];
  for (const r of related) push(out, r);
  return out.slice(0, 16);
}

export interface SourceAvailability {
  joobleRegions: string[];
  adzunaConfigured: boolean;
  adzunaCountries: Record<string, string>;
}

export interface SourcePlan {
  sources: SourceConfig[];
  /** Things the app could do with one more key, in plain words. */
  notes: string[];
}

/** Sources that need nothing from the user, for the countries they want. */
export function autoSources(preferredCountries: string[], avail: SourceAvailability): SourcePlan {
  const wanted = new Set(preferredCountries.map((c) => c.toLowerCase()));
  const wants = (country: string | null) => !!country && (wanted.size === 0 || wanted.has(country.toLowerCase()));
  const sources: SourceConfig[] = [];
  const notes: string[] = [];

  const usableJooble = avail.joobleRegions.filter((r) => wants(countryNameFromCode(r)));
  for (const region of usableJooble) sources.push({ provider: "jooble", region });
  // Gulf countries with no Jooble key of their own are searched through a Gulf key the
  // owner has (the UAE site, then the Saudi one), which also lists jobs in nearby countries.
  const gulfKey = ["ae", "sa"].find((r) => avail.joobleRegions.includes(r));
  if (gulfKey) {
    for (const code of NEARBY_GULF) {
      const country = countryNameFromCode(code);
      if (country && wanted.has(country.toLowerCase()) && !avail.joobleRegions.includes(code)) sources.push({ provider: "jooble", region: gulfKey, location: country });
    }
  }
  if (usableJooble.length === 0) {
    const missing = preferredCountries.filter((c) => ["Saudi Arabia", "United Arab Emirates", "Qatar", "Pakistan"].includes(c)).map((c) => countryCodeFromName(c)).filter(Boolean);
    if (missing.length) notes.push(`Jooble keys only search their own country. Keys from ${missing.map((m) => `${m}.jooble.org`).join(", ")} would add Jooble searches for those countries.`);
  }

  if (avail.adzunaConfigured) {
    // Adzuna has no Gulf or Pakistan coverage; use the best-ranked preferred country it covers.
    const code = preferredCountries.map((c) => countryCodeFromName(c)?.toLowerCase()).find((c) => !!c && c in avail.adzunaCountries);
    if (code) sources.push({ provider: "adzuna", country: code });
  }

  for (const b of CURATED_BOARDS) if (b.countries.some((c) => wants(c))) sources.push(b.config);
  // LinkedIn jobs arrive through the user's own LinkedIn job-alert emails (read-only Gmail
  // permission). Until that permission is given, this source is skipped with a clear note.
  sources.push({ provider: "linkedin_alerts" });
  // Indeed, GulfTalent, Bayt, NaukriGulf, Rozee.pk and RigJobsDirect alert emails, through the same permission.
  sources.push({ provider: "board_alerts" });
  for (const f of CURATED_FEEDS) sources.push(f.config);
  return { sources, notes };
}
