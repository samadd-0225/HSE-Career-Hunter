/**
 * Puts the autopilot plan into the database: the "From your CV" keyword set
 * and the sources that need no input. Safe to call often: it only inserts
 * what is missing and only rewrites the CV keyword set when the CV changed.
 * A source the user paused stays paused.
 */
import "server-only";
import type { Db } from "@/lib/db/query";
import { normaliseProfileRow, toCandidate, type Preferences, type Profile } from "@/lib/profile";
import { extractProfileFromCv } from "@/lib/cv/profile-extract";
import { mergeCvIntoProfile } from "@/lib/cv/apply";
import { displayNameFor, SOURCE_TYPE_FOR, type StoredSource } from "@/lib/sources/registry";
import { runSources, type RunSummary } from "@/lib/sources/ingest";
import { ADZUNA_COUNTRIES, adzunaConfigured } from "@/lib/sources/providers/adzuna";
import { joobleRegions } from "@/lib/sources/providers/jooble";
import { AUTO_KEYWORD_SET_NAME, autoSources, cvSearchKeywords } from "./plan";

export interface AutopilotResult {
  keywords: string[];
  keywordsChanged: boolean;
  sourcesAdded: string[];
  notes: string[];
}

// userId -> profile.updated_at already applied in this server process.
const applied = new Map<string, string>();

/** Kill switch: AUTOPILOT_DISABLED=true stops the app from adding keywords, sources and first searches. */
export const autopilotDisabled = () => process.env.AUTOPILOT_DISABLED === "true";

export async function ensureAutopilot(db: Db, userId: string, profile: Profile, prefs: Preferences): Promise<AutopilotResult> {
  const keywords = cvSearchKeywords(profile);
  if (autopilotDisabled()) return { keywords, keywordsChanged: false, sourcesAdded: [], notes: ["Automatic setup is switched off (AUTOPILOT_DISABLED)."] };
  const plan = autoSources(prefs.preferred_countries, { joobleRegions: joobleRegions(), adzunaConfigured: adzunaConfigured(), adzunaCountries: ADZUNA_COUNTRIES }, prefs.excluded_countries);
  const stamp = `${profile.updated_at ?? ""}|${prefs.preferred_countries.join(",")}|${prefs.excluded_countries.join(",")}`;
  if (applied.get(userId) === stamp) return { keywords, keywordsChanged: false, sourcesAdded: [], notes: plan.notes };

  let keywordsChanged = false;
  const { data: sets, error: kErr } = await db.from("search_queries").select("id, keywords").eq("user_id", userId).eq("name", AUTO_KEYWORD_SET_NAME);
  if (kErr) throw new Error(`Could not read your keywords: ${kErr.message}`);
  const current = sets?.[0] as { id: string; keywords: string[] } | undefined;
  if (!current) {
    const { error } = await db.from("search_queries").insert({ user_id: userId, name: AUTO_KEYWORD_SET_NAME, keywords, countries: [], excluded_keywords: ["intern", "internship"] });
    if (error) throw new Error(`Could not save your CV keywords: ${error.message}`);
    keywordsChanged = true;
  } else if (current.keywords.join("|") !== keywords.join("|")) {
    const { error } = await db.from("search_queries").update({ keywords }).eq("id", current.id).eq("user_id", userId);
    if (error) throw new Error(`Could not update your CV keywords: ${error.message}`);
    keywordsChanged = true;
  }

  const { data: existing, error: sErr } = await db.from("job_sources").select("provider_name, display_name").eq("user_id", userId);
  if (sErr) throw new Error(`Could not read your sources: ${sErr.message}`);
  const have = new Set((existing ?? []).map((s) => `${s.provider_name}|${s.display_name}`));
  const rows = plan.sources
    .map((config) => {
      const { provider, ...configuration } = config;
      return { user_id: userId, provider_name: provider, display_name: displayNameFor(config), source_type: SOURCE_TYPE_FOR[provider], configuration };
    })
    .filter((r) => !have.has(`${r.provider_name}|${r.display_name}`));
  if (rows.length) {
    const { error } = await db.from("job_sources").upsert(rows, { onConflict: "user_id,provider_name,display_name", ignoreDuplicates: true });
    if (error) throw new Error(`Could not add job sources: ${error.message}`);
  }
  applied.set(userId, stamp);
  return { keywords, keywordsChanged, sourcesAdded: rows.map((r) => r.display_name), notes: plan.notes };
}

/** One search over every enabled source with the enabled keyword sets. */
export async function runUserSearch(db: Db, userId: string, profile: Profile, prefs: Preferences, trigger: "manual" | "scheduled" = "manual"): Promise<RunSummary> {
  const [{ data: sources, error: sErr }, { data: sets, error: kErr }] = await Promise.all([
    db.from("job_sources").select("*").eq("user_id", userId).eq("enabled", true).order("created_at"),
    db.from("search_queries").select("keywords, countries, excluded_keywords").eq("user_id", userId).eq("enabled", true),
  ]);
  if (sErr || kErr) throw new Error((sErr ?? kErr)!.message);
  return runSources({
    db,
    userId,
    sources: (sources ?? []) as StoredSource[],
    keywordSets: sets ?? [],
    candidate: toCandidate(profile, prefs),
    minimumScore: prefs.minimum_match_score,
    trigger,
    maxJobAgeDays: prefs.max_job_age_days,
  });
}

export interface AutopilotState {
  profile: Profile;
  prefs: Preferences;
  result: AutopilotResult;
  /** True when no search has ever run, so the caller should start one now. */
  needsFirstSearch: boolean;
  /** What was filled into an empty profile from the default CV, if anything. */
  filledFromCv: string[];
}

/**
 * Everything the app does by itself for a user: fills an empty profile from
 * their default CV, keeps the CV keyword set and the automatic sources in
 * place, and says whether a first search is needed.
 */
export async function runAutopilot(db: Db, userId: string, defaultPrefs: Preferences): Promise<AutopilotState> {
  const load = async () => {
    const [{ data: row, error: pErr }, { data: prefRow, error: prefErr }] = await Promise.all([
      db.from("profiles").select("*").eq("id", userId).single(),
      db.from("user_preferences").select("*").eq("user_id", userId).maybeSingle(),
    ]);
    if (pErr || !row) throw new Error(`Could not load your profile: ${pErr?.message ?? "not found"}`);
    if (prefErr) throw new Error(`Could not load your settings: ${prefErr.message}`);
    return { profile: normaliseProfileRow(row), prefs: { ...defaultPrefs, ...(prefRow ?? {}) } as Preferences };
  };
  let { profile, prefs } = await load();

  // A CV uploaded before automatic filling existed: fill the still-empty profile from it once.
  let filledFromCv: string[] = [];
  if (!autopilotDisabled() && profile.experience.length === 0 && profile.skills.length === 0 && !profile.current_position) {
    const { data: doc } = await db
      .from("candidate_documents")
      .select("parsed_content, parse_status")
      .eq("user_id", userId)
      .eq("parse_status", "parsed")
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const text = (doc?.parsed_content as { text?: string } | null)?.text;
    if (text) {
      const { update, changed } = mergeCvIntoProfile(profile, extractProfileFromCv(text), "fill");
      if (changed.length) {
        const { error } = await db.from("profiles").update(update).eq("id", userId);
        if (error) throw new Error(`Could not fill your profile from your CV: ${error.message}`);
        filledFromCv = changed;
        ({ profile, prefs } = await load());
      }
    }
  }

  const result = await ensureAutopilot(db, userId, profile, prefs);
  const { count } = await db.from("monitoring_runs").select("id", { count: "exact", head: true }).eq("user_id", userId);
  return { profile, prefs, result, needsFirstSearch: !autopilotDisabled() && (count ?? 0) === 0, filledFromCv };
}

const searching = new Set<string>();

/** Starts a search unless one is already running for this user in this process. Errors are recorded by the run itself. */
export async function runSearchOnce(db: Db, userId: string, profile: Profile, prefs: Preferences): Promise<RunSummary | null> {
  if (searching.has(userId)) return null;
  searching.add(userId);
  try {
    return await runUserSearch(db, userId, profile, prefs, "manual");
  } finally {
    searching.delete(userId);
  }
}
