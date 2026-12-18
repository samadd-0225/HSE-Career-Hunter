import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { normaliseProfileRow, type Preferences, type Profile } from "@/lib/profile";

/** Verifies the session with Supabase Auth and returns the user, or redirects. */
export const requireUser = cache(async () => {
  // Always render per request: these pages depend on the signed-in user and runtime env.
  await connection();
  if (!isSupabaseConfigured()) redirect("/setup");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) redirect("/login");
  return { supabase, user: data.user };
});

export const getProfile = cache(async (): Promise<Profile> => {
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (error) throw new Error(`Could not load your profile: ${error.message}`);
  if (!data) {
    // The auth trigger normally creates this row; recover if it is missing.
    const { data: created, error: insertError } = await supabase
      .from("profiles")
      .insert({ id: user.id, email: user.email })
      .select("*")
      .single();
    if (insertError) throw new Error(`Could not create your profile: ${insertError.message}`);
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
};

export const getPreferences = cache(async (): Promise<Preferences> => {
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase.from("user_preferences").select("*").eq("user_id", user.id).maybeSingle();
  if (error) throw new Error(`Could not load your settings: ${error.message}`);
  if (!data) {
    const { data: created, error: insertError } = await supabase.from("user_preferences").insert({ user_id: user.id }).select("*").single();
    if (insertError) throw new Error(`Could not create your settings: ${insertError.message}`);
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
export async function listJobs(opts: { minScore?: number | null; limit?: number; sort?: "score" | "newest" } = {}): Promise<JobWithMatch[]> {
  const { supabase } = await requireUser();
  const { data, error } = await supabase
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
  if (opts.minScore !== undefined && opts.minScore !== null) {
    const min = opts.minScore;
    rows = rows.filter((r) => (effectiveScore(r.match) ?? -1) >= min);
  }
  if ((opts.sort ?? "score") === "score") {
    rows.sort((a, b) => (effectiveScore(b.match) ?? -1) - (effectiveScore(a.match) ?? -1) || b.discovered_at.localeCompare(a.discovered_at));
  }
  return rows.slice(0, opts.limit ?? 200);
}
