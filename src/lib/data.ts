import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createUserDb } from "@/lib/db/server";
import { getSessionUser } from "@/lib/auth/server";
import { isBackendConfigured } from "@/lib/env";
import { isOwnerEmail } from "@/lib/owner";
import { isRecent } from "@/lib/freshness";
import { isAppliedStatus } from "@/lib/tracking/statuses";
import { hasExcludedTitle, inExcludedCountry, nationalityCountry, regionBlock } from "@/lib/jobs/availability";
import { belongsInLists } from "@/lib/matching/role";
import { focusRank } from "@/lib/jobs/focus";
import { applyRoute, companyEmails, type ApplyRoute } from "@/lib/jobs/apply";
import { normaliseProfileRow, type Preferences, type Profile } from "@/lib/profile";

/**
 * Verifies the session with Neon Auth and returns the user with a database
 * handle bound to them (Row Level Security applies), or redirects.
 */
export const requireUser = cache(async () => {
  // Always render per request: these pages depend on the signed-in user and runtime env.
  await connection();
  if (!isBackendConfigured()) redirect("/setup");
  const user = await getSessionUser();
  if (!user) redirect("/login");
  // Personal app: anyone other than the owner is turned away.
  if (!(await isOwnerEmail(user.email))) redirect("/login?error=private");
  const db = createUserDb(user.id);
  await ensureUserRows(db, user);
  return { db, user };
});

// Users whose profile and settings rows are known to exist (per server process).
const ensuredUsers = new Set<string>();

/**
 * Creates the profile and settings rows on a user's first visit. Every other
 * table refers to the profile, and the scheduler reads the settings row, so
 * this runs before any page or action uses the database. Supabase did this
 * with a trigger on its auth table; Neon Auth's table belongs to Neon, so the
 * app does it here instead.
 */
async function ensureUserRows(db: ReturnType<typeof createUserDb>, user: { id: string; email: string; name: string | null }) {
  if (ensuredUsers.has(user.id)) return;
  const { error: pErr } = await db
    .from("profiles")
    .upsert({ id: user.id, email: user.email, full_name: user.name }, { onConflict: "id", ignoreDuplicates: true });
  if (pErr) throw new Error(`Could not set up your profile: ${pErr.message}`);
  const { error: sErr } = await db.from("user_preferences").upsert({ user_id: user.id }, { onConflict: "user_id", ignoreDuplicates: true });
  if (sErr) throw new Error(`Could not set up your settings: ${sErr.message}`);
  ensuredUsers.add(user.id);
}

export const getProfile = cache(async (): Promise<Profile> => {
  const { db, user } = await requireUser();
  const { data, error } = await db.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (error) throw new Error(`Could not load your profile: ${error.message}`);
  if (!data) {
    // First visit after sign-up: create the profile row.
    // on conflict do nothing: two pages loading at once must not fail.
    const { error: insertError } = await db
      .from("profiles")
      .upsert({ id: user.id, email: user.email, full_name: user.name }, { onConflict: "id", ignoreDuplicates: true });
    if (insertError) throw new Error(`Could not create your profile: ${insertError.message}`);
    const { data: created, error: reloadError } = await db.from("profiles").select("*").eq("id", user.id).single();
    if (reloadError) throw new Error(`Could not load your profile: ${reloadError.message}`);
    return normaliseProfileRow(created);
  }
  return normaliseProfileRow(data);
});

export const DEFAULT_PREFERENCES: Preferences = {
  minimum_match_score: 70,
  show_below_minimum: false,
  preferred_countries: ["Saudi Arabia", "United Arab Emirates", "Qatar", "Oman", "Bahrain", "Kuwait", "Pakistan", "Indonesia", "Malaysia", "Singapore", "United Kingdom", "Australia", "New Zealand"],
  excluded_countries: [],
  monitoring_interval_minutes: 30,
  email_notifications: false,
  monitoring_enabled: true,
  gmail_connected: false,
  automation_mode: "draft_only",
  max_job_age_days: 15,
  hide_restricted_jobs: true,
  only_jobs_with_email: false,
  show_company_site_jobs: true,
  excluded_title_terms: [],
};

export const getPreferences = cache(async (): Promise<Preferences> => {
  const { db, user } = await requireUser();
  const { data, error } = await db.from("user_preferences").select("*").eq("user_id", user.id).maybeSingle();
  if (error) throw new Error(`Could not load your settings: ${error.message}`);
  if (!data) {
    const { error: insertError } = await db.from("user_preferences").upsert({ user_id: user.id }, { onConflict: "user_id", ignoreDuplicates: true });
    if (insertError) throw new Error(`Could not create your settings: ${insertError.message}`);
    const { data: created, error: reloadError } = await db.from("user_preferences").select("*").eq("user_id", user.id).single();
    if (reloadError) throw new Error(`Could not load your settings: ${reloadError.message}`);
    return { ...DEFAULT_PREFERENCES, ...created };
  }
  return { ...DEFAULT_PREFERENCES, ...data };
});

export interface JobRow {
  id: string;
  sources?: { source_name: string; job_url: string | null; source_job_id?: string | null }[] | null;
  title: string;
  company: string | null;
  description: string | null;
  location: string | null;
  country: string | null;
  city: string | null;
  job_url: string | null;
  source_name: string;
  source_kind: string;
  posted_at: string | null;
  discovered_at: string;
  salary_text: string | null;
  salary_currency: string | null;
  accommodation: string | null;
  rotation: string | null;
  visa_sponsorship: string | null;
  work_arrangement: string | null;
  application_method: string | null;
  application_email: string | null;
  poster_name: string | null;
  poster_profile_url: string | null;
  employment_type: string | null;
  relocation: string | null;
  required_experience: string | null;
  deadline_at: string | null;
  status: string;
  is_demo: boolean;
  raw_data: Record<string, unknown> | null;
  employer_careers_url?: string | null;
}

export interface MatchRow {
  id: string;
  job_id: string;
  score: number;
  manual_score: number | null;
  classification: "strong" | "good" | "possible" | "low";
  eligibility_status: "eligible" | "needs_verification" | "not_eligible";
  matched_skills: string[];
  missing_skills: string[];
  mandatory_requirements: { kind: string; requirement: string; status: string; detail: string; evidence?: string | null }[];
  scoring_breakdown: { key: string; label: string; points: number; max: number; reasons: string[] }[];
  explanation: string | null;
  suggested_cv_type: string | null;
  recommended_action: string | null;
  scoring_version: string;
  feedback: string | null;
  reviewed: boolean;
  updated_at: string;
}

export type JobWithMatch = JobRow & {
  match: MatchRow | null;
  /** Email address to apply to (advert, saved contact, or the same company's other advert), when one is stated. */
  apply_email?: string | null;
  /** How to apply: email, the company's own site, a job board, or unknown. */
  apply_route?: ApplyRoute;
  /** Why the advert is not open to the owner (nationality/region), when it says so. */
  region_block?: string | null;
};

export function effectiveScore(m: MatchRow | null): number | null {
  if (!m) return null;
  return m.manual_score ?? m.score;
}

export interface ListJobsOptions {
  minScore?: number | null;
  limit?: number;
  sort?: "score" | "newest" | "focus";
  includeOld?: boolean;
  /** Show jobs the owner's filters would hide (Settings: nationality/region, email to apply). */
  showRestricted?: boolean;
  showNoEmail?: boolean;
  /** Include jobs you marked as applied (they normally move to the Applied list). */
  includeApplied?: boolean;
}

export interface JobListResult {
  jobs: JobWithMatch[];
  /** Jobs hidden by each owner filter (after the age and score filters). */
  hiddenRestricted: number;
  hiddenNoEmail: number;
  /** Jobs left out because you applied to them (they are in the Applied list). */
  hiddenApplied: number;
  nationality: string | null;
}

/**
 * Jobs with their match, best score first. The score filter runs on the
 * server and uses the effective score (your manual correction wins).
 */
export async function listJobsDetailed(opts: ListJobsOptions = {}): Promise<JobListResult> {
  const { db } = await requireUser();
  const prefs = await getPreferences();
  const maxAge = opts.includeOld ? null : prefs.max_job_age_days;
  const [{ data, error }, { data: contacts, error: cErr }, profile, { data: apps, error: aErr }] = await Promise.all([
    db.from("jobs").select("*, job_matches(*)").eq("is_demo", false).order("discovered_at", { ascending: false }).limit(1000),
    db.from("recruiter_contacts").select("job_id, email").limit(5000),
    getProfile(),
    db.from("applications").select("job_id, status").limit(5000),
  ]);
  if (error) throw new Error(`Could not load jobs: ${error.message}`);
  if (aErr) throw new Error(`Could not load applications: ${aErr.message}`);
  const appliedJobs = new Set(((apps ?? []) as { job_id: string; status: string }[]).filter((a) => isAppliedStatus(a.status)).map((a) => a.job_id));
  if (cErr) throw new Error(`Could not load recruiter contacts: ${cErr.message}`);
  const emailsByJob = new Map<string, string[]>();
  for (const c of (contacts ?? []) as { job_id: string | null; email: string | null }[]) {
    if (c.job_id && c.email) emailsByJob.set(c.job_id, [...(emailsByJob.get(c.job_id) ?? []), c.email]);
  }
  const who = { nationality: profile.nationality ?? null, country: profile.country ?? null };
  const byCompany = companyEmails((data ?? []) as JobRow[]);
  let rows: JobWithMatch[] = (data ?? []).map((row) => {
    const { job_matches, ...job } = row as JobRow & { job_matches: MatchRow[] | MatchRow | null };
    const match = Array.isArray(job_matches) ? (job_matches[0] ?? null) : job_matches;
    const j = job as JobRow;
    const route = applyRoute(j, emailsByJob.get(j.id), byCompany);
    return { ...j, match, apply_route: route, apply_email: route.kind === "email" ? route.email : null, region_block: regionBlock(j, who) };
  });
  // Other professions saved by earlier versions are left out.
  rows = rows.filter((r) => belongsInLists(r, r.match?.manual_score));
  // Jobs you applied to move to the Applied list (whatever their age).
  let hiddenApplied = 0;
  if (!opts.includeApplied) {
    const before = rows.length;
    rows = rows.filter((r) => !appliedJobs.has(r.id));
    hiddenApplied = before - rows.length;
  }
  if (maxAge !== null) {
    const now = Date.now();
    rows = rows.filter((r) => isRecent(r, maxAge, now));
  }
  if (opts.minScore !== undefined && opts.minScore !== null) {
    const min = opts.minScore;
    rows = rows.filter((r) => (effectiveScore(r.match) ?? -1) >= min);
  }
  // Titles and countries the owner never wants (Settings).
  rows = rows.filter((r) => !hasExcludedTitle(r.title, prefs.excluded_title_terms ?? []) && !inExcludedCountry(r, prefs.excluded_countries ?? []));
  let hiddenRestricted = 0;
  let hiddenNoEmail = 0;
  if (prefs.hide_restricted_jobs && !opts.showRestricted) {
    const before = rows.length;
    rows = rows.filter((r) => !r.region_block);
    hiddenRestricted = before - rows.length;
  }
  if (prefs.only_jobs_with_email && !opts.showNoEmail) {
    const before = rows.length;
    const companySite = prefs.show_company_site_jobs ?? true;
    rows = rows.filter((r) => !!r.apply_email || (companySite && r.apply_route?.kind === "company_site"));
    hiddenNoEmail = before - rows.length;
  }
  if ((opts.sort ?? "score") === "score") {
    rows.sort((a, b) => (effectiveScore(b.match) ?? -1) - (effectiveScore(a.match) ?? -1) || b.discovered_at.localeCompare(a.discovered_at));
  }
  // Focus countries first (Settings: the top of "Target countries"), best score first inside each group.
  if (opts.sort === "focus") {
    const rank = (r: JobWithMatch) => focusRank(r.country, prefs.preferred_countries);
    rows.sort((a, b) => rank(a) - rank(b) || (effectiveScore(b.match) ?? -1) - (effectiveScore(a.match) ?? -1) || b.discovered_at.localeCompare(a.discovered_at));
  }
  return { jobs: rows.slice(0, opts.limit ?? 200), hiddenRestricted, hiddenNoEmail, hiddenApplied, nationality: nationalityCountry(who.nationality) ?? nationalityCountry(who.country) };
}

export async function listJobs(opts: ListJobsOptions = {}): Promise<JobWithMatch[]> {
  return (await listJobsDetailed(opts)).jobs;
}
