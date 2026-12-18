import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createUserDb } from "@/lib/db/server";
import { getSessionUser } from "@/lib/auth/server";
import { isBackendConfigured } from "@/lib/env";
import { isOwnerEmail } from "@/lib/owner";
import { isRecent } from "@/lib/freshness";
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
  preferred_countries: ["Saudi Arabia", "United Arab Emirates", "Qatar", "Oman", "Bahrain", "Kuwait", "Pakistan", "United Kingdom", "Australia", "New Zealand"],
  excluded_countries: [],
  monitoring_interval_minutes: 30,
  email_notifications: false,
  monitoring_enabled: true,
  gmail_connected: false,
  automation_mode: "draft_only",
  max_job_age_days: 15,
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

export type JobWithMatch = JobRow & { match: MatchRow | null };

export function effectiveScore(m: MatchRow | null): number | null {
  if (!m) return null;
  return m.manual_score ?? m.score;
}

/**
 * Jobs with their match, best score first. The score filter runs on the
 * server and uses the effective score (your manual correction wins).
 */
export async function listJobs(opts: { minScore?: number | null; limit?: number; sort?: "score" | "newest"; includeOld?: boolean } = {}): Promise<JobWithMatch[]> {
  const { db } = await requireUser();
  const maxAge = opts.includeOld ? null : (await getPreferences()).max_job_age_days;
  const { data, error } = await db
    .from("jobs")
    .select("*, job_matches(*)")
    .eq("is_demo", false)
    .order("discovered_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(`Could not load jobs: ${error.message}`);
  let rows: JobWithMatch[] = (data ?? []).map((row) => {
    const { job_matches, ...job } = row as JobRow & { job_matches: MatchRow[] | MatchRow | null };
    const match = Array.isArray(job_matches) ? (job_matches[0] ?? null) : job_matches;
    return { ...(job as JobRow), match };
  });
  if (maxAge !== null) {
    const now = Date.now();
    rows = rows.filter((r) => isRecent(r, maxAge, now));
  }
  if (opts.minScore !== undefined && opts.minScore !== null) {
    const min = opts.minScore;
    rows = rows.filter((r) => (effectiveScore(r.match) ?? -1) >= min);
  }
  if ((opts.sort ?? "score") === "score") {
    rows.sort((a, b) => (effectiveScore(b.match) ?? -1) - (effectiveScore(a.match) ?? -1) || b.discovered_at.localeCompare(a.discovered_at));
  }
  return rows.slice(0, opts.limit ?? 200);
}
