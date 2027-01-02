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

/** Countries kept from employers and agencies that hire worldwide. */
const FOCUS = ["Saudi Arabia", "Pakistan", "Australia", "United Arab Emirates", "Qatar", "Oman", "Bahrain", "Kuwait", "Indonesia", "Malaysia", "Singapore"];

/**
 * Employers' career sites and recruitment agencies checked automatically.
 * Each was read by the app's own code on 2026-12-28 or 2027-01-02 (evidence: what it listed).
 */
export const CURATED_SITES: { config: SourceConfig; countries: string[]; evidence: string }[] = [
  { config: { provider: "career_site", url: "https://careers.acwapower.com/", company: "ACWA Power" }, countries: ["Saudi Arabia", "United Arab Emirates", "Oman"], evidence: "HSE Officer, HSE Supervisor, HSSE Supervisor, HSE Lead" },
  { config: { provider: "career_site", url: "https://jobs.alfanar.com/", company: "alfanar" }, countries: ["Saudi Arabia", "United Arab Emirates"], evidence: "Sr. HSE Engineer (Riyadh)" },
  { config: { provider: "smartrecruiters", company_id: "AECOM2", company: "AECOM", countries: FOCUS }, countries: ["Saudi Arabia", "Australia", "United Arab Emirates", "Qatar"], evidence: "53 open jobs in Saudi Arabia, 401 in Australia; Health & Safety Manager (Riyadh)" },
  { config: { provider: "smartrecruiters", company_id: "EgisGroup", company: "Egis", countries: FOCUS }, countries: ["Saudi Arabia", "Australia", "United Arab Emirates", "Qatar"], evidence: "84 open jobs in Saudi Arabia, 49 in Australia; HSE Inspector, Environmental Specialist" },
  { config: { provider: "smartrecruiters", company_id: "Sodexo", company: "Sodexo", countries: ["Australia"] }, countries: ["Australia"], evidence: "153 open jobs in Australia; HSE Advisor FIFO (Brisbane), HSEQ Advisor (Sydney/Melbourne)" },
  { config: { provider: "smartrecruiters", company_id: "PactGroup", company: "Pact Group", countries: ["Australia"] }, countries: ["Australia"], evidence: "31 open jobs in Australia; HSE Advisor" },
  { config: { provider: "career_site", url: "https://careers.thiess.com/", company: "Thiess", countries: FOCUS }, countries: ["Australia"], evidence: "HSE Advisor (Iron Bridge WA), Health & Safety Training Officer (Moranbah QLD)" },
  { config: { provider: "career_site", url: "https://thrivecareers.fluor.com/", company: "Fluor", countries: FOCUS }, countries: ["Australia", "Saudi Arabia"], evidence: "864 open jobs, with Perth and Adelaide" },
  { config: { provider: "career_site", url: "https://www.nesfircroft.com/", company: "NES Fircroft", countries: FOCUS }, countries: ["Saudi Arabia", "United Arab Emirates", "Australia", "Qatar"], evidence: "Safety Trainer - SMP with Saudi Aramco (Dhahran), HSE Officer (Dubai)" },
  { config: { provider: "career_site", url: "https://www.airswift.com/", company: "Airswift", countries: FOCUS }, countries: ["Saudi Arabia", "United Arab Emirates", "Australia", "Qatar"], evidence: "1,542 open jobs; Lead Technical Health & Safety Engineer (Doha)" },
  { config: { provider: "career_site", url: "https://www.hseblog.com/jobs/", company: "HSE Blog", countries: FOCUS, excerpt: true }, countries: ["Saudi Arabia", "Australia", "United Arab Emirates", "Qatar"], evidence: "HSE-only job board: 31 jobs in Saudi Arabia, 28 in Australia, 34 in the UAE" },
  { config: { provider: "career_site", url: "https://careers.ke.com.pk/", company: "K-Electric" }, countries: ["Pakistan"], evidence: "Officer HSE (Karachi)" },
  { config: { provider: "career_site", url: "https://engrocorp.jobs.hr.cloud.sap/", company: "Engro" }, countries: ["Pakistan"], evidence: "General Manager HSE (Tharparkar)" },
  { config: { provider: "oracle_cx", host: "iahvgs.fa.ocs.oraclecloud.com", site: "CX_1", company: "Wafi Energy Pakistan" }, countries: ["Pakistan"], evidence: "careers site of Wafi Energy Pakistan (formerly Shell Pakistan)" },
  { config: { provider: "manatal", slug: "midas-safety", company: "Midas Safety" }, countries: ["Pakistan"], evidence: "HSE lead, Senior Officer HSE, Project Trainee - Health Safety and Environment" },
  { config: { provider: "manatal", slug: "hr-ways-3", company: "HR Ways" }, countries: ["Pakistan"], evidence: "Pakistani agency: HSE Engineer (Libya, from Pakistan)" },
  { config: { provider: "manatal", slug: "virtucruit", company: "Virtucruit" }, countries: ["Saudi Arabia"], evidence: "agency: Safety Officer, Health and Safety Officer, HSE Manager (Saudi Arabia)" },
  { config: { provider: "manatal", slug: "talent-at", company: "Talent at" }, countries: ["Saudi Arabia"], evidence: "agency: HSE Engineer - Construction (Saudi Arabia)" },
  // Indonesia, Malaysia and Singapore (read 2027-01-02; only agencies that posted jobs in the last 60 days).
  { config: { provider: "oracle_cx", host: "epuc.fa.ap1.oraclecloud.com", site: "CX_1", company: "PETRONAS" }, countries: ["Malaysia"], evidence: "careers.petronas.com runs on this Oracle site; not read from the build machine, so the first live run is its test" },
  { config: { provider: "career_site", url: "https://recruitment.tenaris.com/", company: "Tenaris", countries: FOCUS }, countries: ["Indonesia", "Saudi Arabia"], evidence: "HSE Manager (Cilegon, Indonesia)" },
  { config: { provider: "smartrecruiters", company_id: "SGS", company: "SGS", countries: FOCUS }, countries: ["Malaysia", "Singapore"], evidence: "HSE Executive / Senior HSE Executive (Malaysia), Assistant Engineer EHS (Singapore)" },
  { config: { provider: "manatal", slug: "mubadalaenergy", company: "Mubadala Energy", countries: FOCUS }, countries: ["Indonesia"], evidence: "employer: Engineer HSSE Drilling, Engineer Environmental & ESG (Jakarta)" },
  { config: { provider: "manatal", slug: "opacbarata", company: "OPAC Barata", countries: FOCUS }, countries: ["Indonesia"], evidence: "employer: Safety Officer (Balikpapan)" },
  { config: { provider: "manatal", slug: "pt-apex-nusantara-indo", company: "PT Apex Nusantara Indo", countries: FOCUS }, countries: ["Indonesia"], evidence: "agency: HSE Officer, Safety Officer" },
  { config: { provider: "manatal", slug: "port-of-tanjung-pelepas-sdn-bhd", company: "Port of Tanjung Pelepas", countries: FOCUS }, countries: ["Malaysia"], evidence: "employer: Executive, Safety Specialist HSE" },
  { config: { provider: "manatal", slug: "hirehub-management-sdn-bhd", company: "HireHub Management", countries: FOCUS }, countries: ["Malaysia"], evidence: "agency: Assistant EHS Manager (Senai), EHS Engineer, EHS Coordinator" },
  { config: { provider: "manatal", slug: "elsa-talent-solutions-sdn-bhd", company: "Elsa Talent Solutions", countries: FOCUS }, countries: ["Malaysia"], evidence: "agency: HSE Specialist (Kuala Lumpur), Site Safety Supervisor" },
  { config: { provider: "manatal", slug: "uprighttalent", company: "Upright Talent", countries: FOCUS }, countries: ["Malaysia"], evidence: "agency: Safety Officer" },
  { config: { provider: "manatal", slug: "mindegroup", company: "Minde Group", countries: FOCUS }, countries: ["Malaysia"], evidence: "agency: SHE Executive (Pasir Gudang)" },
  { config: { provider: "workable", account: "royal-ocean-marine", company: "Royal Ocean Marine" }, countries: ["Singapore", "Malaysia"], evidence: "agency for shipyards and offshore: HSE Superintendent, HSE Coordinator (Singapore)" },
  { config: { provider: "workable", account: "fuku", company: "Fuku" }, countries: ["Malaysia", "Singapore", "Indonesia"], evidence: "agency: HSE jobs in Malaysia, Singapore and Saudi Arabia" },
  { config: { provider: "manatal", slug: "cadmusresources", company: "Cadmus Resources", countries: FOCUS }, countries: ["Singapore"], evidence: "agency: Safety Officer, Safety Lead" },
  { config: { provider: "manatal", slug: "swanglobal", company: "Swan Global", countries: FOCUS }, countries: ["Qatar"], evidence: "agency: 23 safety jobs, e.g. Safety Officer, Safety Specialist (Qatar)" },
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
  // Asked for by the owner (2027-01-02), in every target country.
  const assistant = "Assistant HSE Manager";
  const hse = own.length === 0 || /\b(?:hse|ehs|hsse|qhse|safety)\b/.test(text);
  if (hse) related.push("HSE Engineer", "HSE Officer", "EHS Engineer", "EHS Officer", "Safety Engineer", "Safety Officer", "HSE Specialist", "HSE Coordinator", "HSE Advisor");
  if (/environment|biodiversity|e&s|ifc|ecolog|waste/.test(text)) related.push("Environmental Engineer", "Environmental Officer", "Environmental Specialist", "E&S Specialist");
  if (/esg|sustainab/.test(text)) related.push("Sustainability Officer");
  if (years >= 6) related.push("HSE Manager", "EHS Manager");

  const out = [...own];
  for (const r of related) push(out, r);
  out.splice(Math.min(out.length, own.length + 2), 0, assistant);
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
export function autoSources(preferredCountries: string[], avail: SourceAvailability, excludedCountries: string[] = []): SourcePlan {
  const excluded = new Set(excludedCountries.map((c) => c.toLowerCase()));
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
    // Adzuna has no Gulf or Pakistan coverage; use the two best-ranked preferred countries it
    // covers (never one the owner excluded). They share one daily limit.
    const codes = preferredCountries.filter((c) => !excluded.has(c.toLowerCase())).map((c) => countryCodeFromName(c)?.toLowerCase()).filter((c): c is string => !!c && c in avail.adzunaCountries).slice(0, 2);
    for (const code of codes) sources.push({ provider: "adzuna", country: code });
  }

  for (const b of CURATED_BOARDS) if (b.countries.some((c) => wants(c))) sources.push(b.config);
  for (const s of CURATED_SITES) if (s.countries.some((c) => wants(c))) sources.push(s.config);
  // Workable's public job board, searched once per target country.
  for (const c of preferredCountries) {
    const code = countryCodeFromName(c);
    if (code && !excluded.has(c.toLowerCase())) sources.push({ provider: "workable_search", country: code });
  }
  // LinkedIn jobs arrive through the user's own LinkedIn job-alert emails (read-only Gmail
  // permission). Until that permission is given, this source is skipped with a clear note.
  sources.push({ provider: "linkedin_alerts" });
  // Every other site's job-alert emails (Indeed, Jooble, Bayt, career sites, ...), through the same permission.
  sources.push({ provider: "board_alerts" });
  for (const f of CURATED_FEEDS) sources.push(f.config);
  return { sources, notes };
}
