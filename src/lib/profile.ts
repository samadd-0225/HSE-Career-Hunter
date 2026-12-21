/**
 * Candidate profile types, the starter profile from the brief, and the
 * conversion used by the matching engine.
 *
 * The starter profile only contains what the brief states. Dates, phone
 * numbers, years of experience and nationality are deliberately left empty:
 * the candidate fills them in and verifies them.
 */
import type { CandidateForMatching } from "./matching/engine";

export interface EducationEntry {
  degree: string;
  field?: string | null;
  institution?: string | null;
  year?: string | null;
}
export interface CertificationEntry {
  name: string;
  status: "obtained" | "in_progress" | "expired";
  year?: string | null;
}
export interface ExperienceEntry {
  title: string;
  organisation?: string | null;
  start?: string | null;
  end?: string | null;
  summary?: string | null;
}

export interface Profile {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  country: string | null;
  city: string | null;
  nationality: string | null;
  headline: string | null;
  current_position: string | null;
  organisation: string | null;
  professional_summary: string | null;
  portfolio_url: string | null;
  linkedin_url: string | null;
  total_experience_years: number | null;
  sectors: string[];
  experience_areas: string[];
  education: EducationEntry[];
  certifications: CertificationEntry[];
  skills: string[];
  experience: ExperienceEntry[];
  work_authorisation: string[];
  profile_verified: boolean;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Preferences {
  minimum_match_score: number;
  show_below_minimum: boolean;
  preferred_countries: string[];
  excluded_countries: string[];
  monitoring_interval_minutes: number;
  email_notifications: boolean;
  monitoring_enabled: boolean;
  gmail_connected: boolean;
  automation_mode: string;
  /** Jobs posted longer ago than this are not fetched or shown (default 15). */
  max_job_age_days: number;
  hide_restricted_jobs: boolean;
  only_jobs_with_email: boolean;
  show_company_site_jobs: boolean;
  excluded_title_terms: string[];
}

export const DEFAULT_PORTFOLIO_URL = "https://abdul-samad-ehs-portfolio.vercel.app/";

/** Fields given in the brief. Nothing here is invented. */
export const STARTER_PROFILE = {
  full_name: "Abdul Samad",
  country: "Pakistan",
  headline: "EHS Engineer | HSE, Environmental Compliance & Sustainability",
  current_position: "EHS Engineer / HSE Consultant",
  organisation: "HESS Sustainability Consultancy",
  portfolio_url: DEFAULT_PORTFOLIO_URL,
  sectors: ["Wind energy", "Renewable energy"],
  experience_areas: [
    "HSE inspections and audits",
    "Permit-to-work systems",
    "Working at height",
    "Hot work",
    "Electrical safety",
    "Confined space safety",
    "Toolbox talks",
    "Risk assessments",
    "Environmental monitoring",
    "Biodiversity monitoring",
    "Incident reporting and investigation",
    "Root cause analysis and CAPA",
    "Regulatory compliance",
    "SEPA and NEPRA reporting",
    "IFC environmental and social documentation",
    "Renewable energy projects",
  ],
  education: [
    { degree: "BS Biomedical Engineering", field: "Biomedical Engineering", institution: "Sir Syed University of Engineering and Technology", year: null },
  ] satisfies EducationEntry[],
  certifications: [{ name: "NEBOSH International General Certificate (IGC)", status: "obtained", year: null }] satisfies CertificationEntry[],
  skills: [] as string[],
  experience: [
    { title: "EHS Engineer / HSE Consultant", organisation: "HESS Sustainability Consultancy", start: null, end: null, summary: "Wind energy and renewable energy projects." },
  ] satisfies ExperienceEntry[],
};

export function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

export function normaliseProfileRow(row: Record<string, unknown>): Profile {
  const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    ...(row as unknown as Profile),
    total_experience_years: row.total_experience_years === null || row.total_experience_years === undefined ? null : Number(row.total_experience_years),
    sectors: asStringArray(row.sectors),
    experience_areas: asStringArray(row.experience_areas),
    skills: asStringArray(row.skills),
    work_authorisation: asStringArray(row.work_authorisation),
    education: arr<EducationEntry>(row.education),
    certifications: arr<CertificationEntry>(row.certifications),
    experience: arr<ExperienceEntry>(row.experience),
  };
}

export function toCandidate(profile: Profile, prefs: Pick<Preferences, "preferred_countries" | "excluded_countries">): CandidateForMatching {
  return {
    skills: profile.skills,
    experienceAreas: profile.experience_areas,
    summary: profile.professional_summary,
    experienceText: profile.experience.map((e) => `${e.title} ${e.summary ?? ""}`),
    certifications: profile.certifications.map((c) => ({ name: c.name, status: c.status })),
    education: profile.education.map((e) => ({ degree: e.degree, field: e.field ?? null, institution: e.institution ?? null })),
    totalExperienceYears: profile.total_experience_years,
    country: profile.country,
    nationality: profile.nationality,
    sectors: profile.sectors,
    workAuthorisation: profile.work_authorisation,
    preferredCountries: prefs.preferred_countries,
    excludedCountries: prefs.excluded_countries,
  };
}

export function profileCompleteness(p: Profile): { percent: number; missing: string[] } {
  const checks: [boolean, string][] = [
    [!!p.full_name, "Full name"],
    [!!p.email, "Email"],
    [!!p.phone, "Phone"],
    [!!p.country, "Country"],
    [!!p.city, "City"],
    [!!p.professional_summary, "Professional summary"],
    [p.total_experience_years !== null, "Total years of experience"],
    [p.experience.length > 0 && p.experience.every((e) => !!e.start), "Experience dates"],
    [p.education.length > 0, "Education"],
    [p.certifications.length > 0, "Certifications"],
    [p.experience_areas.length + p.skills.length >= 5, "Skills / experience areas"],
    [!!p.nationality, "Nationality (for nationality-restricted roles)"],
    [p.profile_verified, "Profile verified by you"],
  ];
  const done = checks.filter(([ok]) => ok).length;
  return { percent: Math.round((100 * done) / checks.length), missing: checks.filter(([ok]) => !ok).map(([, l]) => l) };
}
