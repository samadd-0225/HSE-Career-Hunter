/**
 * Runs enabled sources, normalises and de-duplicates their jobs, scores new
 * ones with the matching engine and saves everything to the database, with a
 * monitoring_runs record. Each source runs inside its own try/catch, so one
 * failing source never stops the others.
 */
import "server-only";
import type { Db } from "@/lib/db/query";
import { canonicaliseUrl } from "@/lib/jobs/fingerprint";
import { scoreJob, TITLE_ONLY_CHARS, type MatchResult } from "@/lib/matching/engine";
import type { CandidateForMatching } from "@/lib/matching/engine";
import { quotaBucket, scheduledAllowance, sourceShare } from "./pacing";
import { ADZUNA_DAILY_LIMIT } from "./providers/adzuna";
import { JOOBLE_DAILY_LIMIT } from "./providers/jooble";
import { DuplicateIndex, jobFingerprint, type ExistingJobKey, type ProvenanceEntry } from "./dedupe";
import { parseStoredConfig, providerFor, type SourceConfig, type StoredSource } from "./registry";
import { countryNameFromCode } from "./text";
import { DEFAULT_MAX_JOB_AGE_DAYS, isFreshPosting } from "@/lib/freshness";
import { notify, sameCountry, type NewNotification } from "@/lib/notifications/notify";
import { discoverContacts } from "@/lib/recruiters/discover";
import { ProviderError, type NormalisedJob, type SearchOptions, type SearchQuery } from "./types";
import type { GmailAlertReader, ProviderContext } from "./common";
import { getAccessToken, getConnection, getMessageBodies, hasReadScope, listMessageIds } from "@/lib/gmail/client";

export interface KeywordSet {
  keywords: string[];
  countries: string[];
  excluded_keywords: string[];
}

export interface SourceRunResult {
  source_id: string;
  name: string;
  status: "ok" | "failed" | "skipped";
  found: number;
  new_jobs: number;
  duplicates: number;
  requests: number;
  error: string | null;
  notes: string[];
}

export interface RunSummary {
  runId: string | null;
  status: "succeeded" | "partial" | "failed" | "skipped";
  found: number;
  newJobs: number;
  duplicates: number;
  newAboveMinimum: number;
  sources: SourceRunResult[];
  message: string;
}

/** Most keyword searches per API source in one run; rotation spreads the keyword list across runs. */
export const API_QUERIES_PER_RUN = Number(process.env.SOURCE_API_QUERIES_PER_RUN ?? 4);

export const DAILY_LIMITS: Record<string, number> = { jooble: JOOBLE_DAILY_LIMIT, adzuna: ADZUNA_DAILY_LIMIT };

/**
 * Daily request accounting. With a signed-in client the database takes the
 * user from the session; the scheduled collector (service role) passes it.
 */
export function quotaContext(db: Db, userId?: string): ProviderContext {
  let reader: Promise<GmailAlertReader> | null = null;
  return {
    gmailAlerts: userId ? () => (reader ??= gmailAlertReader(db, userId)) : undefined,
    reserve: async (bucket) => {
      const limit = DAILY_LIMITS[bucket.split(":")[0]] ?? 100;
      const { data, error } = await db.rpc("reserve_provider_request", { p_bucket: bucket, p_limit: limit });
      if (error) throw new ProviderError("http", `Could not record API usage: ${error.message}`);
      return data === true;
    },
  };
}

/** Gmail read access for job-alert emails; a clear "skipped" reason when it isn't granted. */
async function gmailAlertReader(db: Db, userId: string): Promise<GmailAlertReader> {
  const conn = await getConnection(db, userId);
  if (!conn) throw new ProviderError("not_configured", "Connect Gmail (Gmail page) and press \"Allow job-alert emails\".");
  if (!hasReadScope(conn.scope)) throw new ProviderError("not_configured", "Gmail is connected for drafts only. On the Gmail page, press \"Allow job-alert emails\".");
  if (conn.last_error) throw new ProviderError("auth", conn.last_error);
  let token: string;
  try {
    token = await getAccessToken(db, conn);
  } catch (e) {
    throw new ProviderError("auth", e instanceof Error ? e.message : "Gmail access failed. Connect Gmail again.");
  }
  return {
    list: (q, max) => listMessageIds(token, q, max),
    get: (id) => getMessageBodies(token, id),
  };
}

function optionsFor(config: SourceConfig): SearchOptions {
  if (config.provider === "jooble") return { maxPages: 1, resultsPerPage: 20 };
  if (config.provider === "adzuna") return { maxPages: 1, resultsPerPage: 50 }; // Newest first, so one page is enough.
  return { maxPages: 1, resultsPerPage: 100 };
}

/** Turns the keyword library into queries for one source; `start` is the title it continues from. */
export function queriesFor(config: SourceConfig, sets: KeywordSet[], start: number, perRun = API_QUERIES_PER_RUN): { queries: SearchQuery[]; skipped: number } {
  const sourceCountry =
    config.provider === "jooble" ? countryNameFromCode(config.region) : config.provider === "adzuna" ? countryNameFromCode(config.country) ?? config.country : null;
  const relevant = sets.filter((s) => !sourceCountry || s.countries.length === 0 || s.countries.some((c) => c.toLowerCase() === sourceCountry.toLowerCase()));
  const all: SearchQuery[] = [];
  const seen = new Set<string>();
  for (const s of relevant) {
    for (const k of s.keywords) {
      const keyword = k.trim();
      if (!keyword || seen.has(keyword.toLowerCase())) continue;
      seen.add(keyword.toLowerCase());
      all.push({ keyword, excluded: s.excluded_keywords, country: sourceCountry });
    }
  }
  if (config.provider !== "jooble" && config.provider !== "adzuna") return { queries: all, skipped: 0 };
  if (all.length <= perRun) return { queries: all, skipped: 0 };
  const picked = Array.from({ length: perRun }, (_, i) => all[(start + i) % all.length]);
  return { queries: picked, skipped: all.length - picked.length };
}

function jobRow(userId: string, sourceId: string, job: NormalisedJob, hash: string | null, canonical: string | null, match: MatchResult, now: string) {
  const req = match.requirements;
  return {
    user_id: userId,
    source_id: sourceId,
    source_name: job.sourceName,
    source_kind: job.sourceKind,
    source_job_id: job.sourceJobId,
    title: job.title.slice(0, 300),
    company: job.company,
    description: job.description,
    location: job.location,
    country: job.country,
    city: job.city,
    job_url: job.jobUrl,
    canonical_url: canonical,
    posted_at: job.postedAt,
    source_updated_at: job.sourceUpdatedAt,
    deadline_at: job.deadlineAt,
    employment_type: job.employmentType,
    salary_min: job.salaryMin,
    salary_max: job.salaryMax,
    salary_currency: job.salaryCurrency,
    salary_text: job.salaryText,
    work_arrangement: job.workArrangement,
    nationality_restrictions: req.restrictions.filter((r) => r.kind === "nationality").map((r) => r.description).join("; ") || null,
    required_experience_years: req.minExperienceYears,
    required_education: req.degree?.evidence ?? null,
    required_certifications: req.certifications.filter((c) => !c.id.startsWith("any:")).map((c) => c.label),
    required_skills: match.matchedSkills.concat(match.missingSkills).slice(0, 40),
    raw_data: job.raw,
    content_hash: hash,
    sources: [{ source_name: job.sourceName, source_job_id: job.sourceJobId, job_url: job.jobUrl, source_id: sourceId, first_seen_at: now }] satisfies ProvenanceEntry[],
  };
}

export function matchRowFor(userId: string, jobId: string, m: MatchResult) {
  return {
    user_id: userId,
    job_id: jobId,
    score: m.score,
    classification: m.classification,
    eligibility_status: m.eligibility,
    matched_skills: m.matchedSkills,
    missing_skills: m.missingSkills,
    mandatory_requirements: m.mandatory,
    scoring_breakdown: m.breakdown,
    explanation: m.explanation,
    suggested_cv_type: m.suggestedCv,
    recommended_action: m.recommendedAction,
    scoring_version: m.scoringVersion,
  };
}

async function loadIndex(db: Db, userId: string): Promise<DuplicateIndex> {
  const { data, error } = await db
    .from("jobs")
    .select("id, source_name, source_job_id, canonical_url, company, title, location, content_hash, sources")
    .eq("user_id", userId)
    .order("discovered_at", { ascending: false })
    .limit(10000);
  if (error) throw new Error(`Could not load saved jobs: ${error.message}`);
  return new DuplicateIndex((data ?? []) as ExistingJobKey[]);
}

/** Saved jobs that have only a title so far; their text is filled in when a source gives it. */
async function loadTitleOnly(db: Db, userId: string): Promise<Set<string>> {
  const { data, error } = await db.from("jobs").select("id").eq("user_id", userId).eq("description", "").limit(5000);
  if (error) throw new Error(`Could not load saved jobs: ${error.message}`);
  return new Set(((data ?? []) as { id: string }[]).map((r) => r.id));
}

/** Gives a title-only job its full advert and dates, and scores it again. */
async function fillIn(db: Db, userId: string, existing: ExistingJobKey, job: NormalisedJob, candidate: CandidateForMatching) {
  const match = scoreJob({ title: existing.title, description: job.description, company: job.company, country: job.country, workArrangement: job.workArrangement }, candidate);
  const { error } = await db
    .from("jobs")
    .update({ description: job.description, ...(job.postedAt ? { posted_at: job.postedAt } : {}), ...(job.deadlineAt ? { deadline_at: job.deadlineAt } : {}), required_experience_years: match.requirements.minExperienceYears })
    .eq("id", existing.id)
    .eq("user_id", userId);
  if (error) throw new Error(`Could not update "${existing.title}": ${error.message}`);
  const { error: mErr } = await db.from("job_matches").update(matchRowFor(userId, existing.id, match)).eq("job_id", existing.id).eq("user_id", userId);
  if (mErr) throw new Error(`Could not update the match of "${existing.title}": ${mErr.message}`);
}

/** Records that an existing job was seen again, keeping every source it came from. */
async function touchDuplicate(db: Db, userId: string, existing: ExistingJobKey, job: NormalisedJob, sourceId: string, now: string) {
  const sources = existing.sources ?? [];
  const known = sources.some((p) => p.source_name === job.sourceName && (p.source_job_id ?? null) === (job.sourceJobId ?? null)) ||
    (existing.source_name === job.sourceName && existing.source_job_id === job.sourceJobId);
  const next = known ? sources : [...sources, { source_name: job.sourceName, source_job_id: job.sourceJobId, job_url: job.jobUrl, source_id: sourceId, first_seen_at: now }].slice(-20);
  existing.sources = next;
  const { error } = await db.from("jobs").update({ last_seen_at: now, sources: next }).eq("id", existing.id).eq("user_id", userId);
  if (error) throw new Error(`Could not update a duplicate job: ${error.message}`);
}

/** The message an earlier version saved as an error when a daily limit was reached. */
const QUOTA_ERROR = /is used up/;

/** A run starts no new source after this long (the server allows 300 seconds). */
export const RUN_TIME_MS = 220_000;

const checkedAt = (s: StoredSource) => (s.last_checked_at ? new Date(s.last_checked_at).getTime() : 0);

export interface RunOptions {
  db: Db;
  userId: string;
  sources: StoredSource[];
  keywordSets: KeywordSet[];
  candidate: CandidateForMatching;
  minimumScore: number;
  trigger: "manual" | "scheduled";
  /** Scheduled runs: the planned slot, used as the idempotency key. */
  scheduledFor?: string;
  /** Monitoring interval, used to spread API quotas over the day (scheduled runs). */
  intervalMinutes?: number;
  /** Vacancies posted longer ago than this are not saved (default 15). */
  maxJobAgeDays?: number;
}

export async function runSources(opts: RunOptions): Promise<RunSummary> {
  const { db, userId } = opts;

  // Overlap protection: don't start while another run from the last 10 minutes is still going.
  const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  // Runs stuck in "running" for over 30 minutes (e.g. a timed-out function) are closed as failed.
  await db
    .from("monitoring_runs")
    .update({ status: "failed", completed_at: new Date().toISOString(), errors: [{ source: "run", error: "Run did not finish (timed out or interrupted)." }] })
    .eq("user_id", userId)
    .eq("status", "running")
    .lt("started_at", new Date(Date.now() - 30 * 60 * 1000).toISOString());
  const { data: running } = await db.from("monitoring_runs").select("id").eq("user_id", userId).eq("status", "running").gte("started_at", tenMinAgo).limit(1);
  if (running?.length) return { runId: null, status: "skipped", found: 0, newJobs: 0, duplicates: 0, newAboveMinimum: 0, sources: [], message: "Another search is still running. Try again in a minute." };

  // Longest-waiting sources first, so a run that stops early never skips the same ones twice.
  const fetchable = opts.sources
    .filter((s) => s.enabled && s.provider_name !== "linkedin_post" && s.provider_name !== "saved_search")
    .sort((a, b) => checkedAt(a) - checkedAt(b));
  if (fetchable.length === 0) return { runId: null, status: "skipped", found: 0, newJobs: 0, duplicates: 0, newAboveMinimum: 0, sources: [], message: "No sources yet: upload your CV and the app adds them by itself." };

  const { data: run, error: runErr } = await db
    .from("monitoring_runs")
    .insert({
      user_id: userId,
      trigger: opts.trigger,
      status: "running",
      scheduled_for: opts.scheduledFor ?? null,
      idempotency_key: opts.scheduledFor ? `scheduled:${opts.scheduledFor}` : null,
    })
    .select("id")
    .single();
  if (runErr?.code === "23505") return { runId: null, status: "skipped", found: 0, newJobs: 0, duplicates: 0, newAboveMinimum: 0, sources: [], message: "This scheduled slot has already run." };
  if (runErr) throw new Error(`Could not start the run: ${runErr.message}`);

  const quota = quotaContext(db, userId);
  const used = new Map<string, number>();
  const { data: usage } = await db.from("provider_usage").select("bucket, requests").eq("user_id", userId).eq("usage_date", new Date().toISOString().slice(0, 10));
  for (const u of (usage ?? []) as { bucket: string; requests: number }[]) used.set(u.bucket, u.requests);
  const ctx: ProviderContext = {
    ...quota,
    reserve: async (bucket) => {
      const ok = await quota.reserve(bucket);
      if (ok) used.set(bucket, (used.get(bucket) ?? 0) + 1);
      return ok;
    },
  };
  // Sources still to come in this run, per API key.
  const waiting = new Map<string, number>();
  for (const s of fetchable) {
    const c = parseStoredConfig(s);
    const b = c.ok ? quotaBucket(c.config) : null;
    if (b) waiting.set(b, (waiting.get(b) ?? 0) + 1);
  }
  const index = await loadIndex(db, userId);
  const titleOnly = await loadTitleOnly(db, userId);
  const stopAt = Date.now() + RUN_TIME_MS;
  const results: SourceRunResult[] = [];
  const goodMatches: { jobId: string; title: string; company: string | null; location: string | null; country: string | null; score: number }[] = [];

  for (const source of fetchable) {
    const result: SourceRunResult = { source_id: source.id, name: source.display_name, status: "ok", found: 0, new_jobs: 0, duplicates: 0, requests: 0, error: null, notes: [] };
    const now = new Date().toISOString();
    if (Date.now() > stopAt) {
      result.status = "skipped";
      result.notes.push("Left for the next run, to keep this one short.");
      results.push(result);
      continue;
    }
    try {
      const parsed = parseStoredConfig(source);
      if (!parsed.ok) throw new ProviderError("invalid_config", parsed.error);
      const lastResult = (source.last_result ?? null) as { state?: Record<string, unknown>; next_title?: number } | null;
      const provider = providerFor(parsed.config, { ...ctx, sourceState: lastResult?.state ?? null });
      if (!provider) continue;
      if (!provider.isConfigured()) {
        result.status = "skipped";
        result.error = parsed.config.provider === "jooble" || parsed.config.provider === "adzuna" ? "API key not set in the environment." : "Configuration incomplete.";
        results.push(result);
        continue;
      }
      let perRun = API_QUERIES_PER_RUN;
      const bucket = quotaBucket(parsed.config);
      if (bucket) {
        const limit = DAILY_LIMITS[parsed.config.provider];
        const allowance = opts.trigger === "scheduled" ? scheduledAllowance(limit, used.get(bucket) ?? 0, opts.intervalMinutes ?? 30) : Math.max(0, limit - (used.get(bucket) ?? 0));
        perRun = sourceShare(allowance, waiting.get(bucket) ?? 1, API_QUERIES_PER_RUN);
        waiting.set(bucket, (waiting.get(bucket) ?? 1) - 1);
        if (perRun === 0) {
          // Not checked this time, so it goes first in the next run.
          result.status = "skipped";
          result.notes.push("Waits for a later run: its daily searches are spread over the day.");
          if (source.last_error && QUOTA_ERROR.test(source.last_error)) await db.from("job_sources").update({ last_error: null }).eq("id", source.id).eq("user_id", userId);
          results.push(result);
          continue;
        }
      }
      const startTitle = lastResult?.next_title ?? 0;
      const { queries, skipped } = queriesFor(parsed.config, opts.keywordSets, startTitle, perRun);
      if (queries.length === 0 && (parsed.config.provider === "jooble" || parsed.config.provider === "adzuna")) {
        result.status = "skipped";
        result.error = "No search titles yet: upload your CV and the app builds them by itself.";
        results.push(result);
        continue;
      }
      if (skipped) result.notes.push(`${skipped} more keyword${skipped === 1 ? "" : "s"} will be searched in the next runs (daily limits).`);

      const maxAge = opts.maxJobAgeDays ?? DEFAULT_MAX_JOB_AGE_DAYS;
      const found = await provider.searchJobs(queries, { ...optionsFor(parsed.config), maxDaysOld: maxAge });
      result.requests = found.requestsMade;
      result.notes.push(...found.notes);
      result.found = found.jobs.length;
      // Only recent vacancies are saved (Settings: "Only jobs posted in the last N days").
      const fresh = found.jobs.filter((j) => isFreshPosting(j, maxAge));
      if (fresh.length < found.jobs.length) result.notes.push(`${found.jobs.length - fresh.length} older than ${maxAge} days skipped.`);

      // A job saved with only its title gets its advert and real date, even when that date is old.
      for (const job of found.jobs) {
        if (!titleOnly.size || job.description.length < TITLE_ONLY_CHARS) continue;
        const known = index.find(job, jobFingerprint(job));
        if (!known || !titleOnly.has(known.existing.id)) continue;
        await fillIn(db, userId, known.existing, job, opts.candidate);
        titleOnly.delete(known.existing.id);
      }

      for (const job of fresh) {
        const hash = jobFingerprint(job);
        const dup = index.find(job, hash);
        if (dup) {
          await touchDuplicate(db, userId, dup.existing, job, source.id, now);
          result.duplicates++;
          continue;
        }
        const canonical = canonicaliseUrl(job.jobUrl);
        const match = scoreJob({ title: job.title, description: job.description, company: job.company, country: job.country, workArrangement: job.workArrangement }, opts.candidate);
        // A genuinely different vacancy can share text with another (same source, different id):
        // keep it, but without the unique fingerprint/URL so the database accepts it.
        const row = {
          ...jobRow(userId, source.id, job, index.hashTaken(hash) ? null : hash, index.urlTaken(canonical) ? null : canonical, match, now),
          // The employer's own recruitment page: its ATS board or career page (Phase 5).
          employer_careers_url: provider.sourceKind === "ats" || provider.sourceKind === "career_page" ? provider.getSourceUrl() : null,
        };
        const { data: inserted, error } = await db.from("jobs").insert(row).select("id").single();
        if (error) {
          if (error.code === "23505") {
            result.duplicates++;
            continue;
          }
          throw new Error(`Could not save "${job.title}": ${error.message}`);
        }
        const { error: mErr } = await db.from("job_matches").insert(matchRowFor(userId, inserted.id, match));
        if (mErr) throw new Error(`Saved "${job.title}" but not its match score: ${mErr.message}`);
        index.add({ id: inserted.id, source_name: job.sourceName, source_job_id: job.sourceJobId, canonical_url: row.canonical_url, company: job.company, title: job.title, location: job.location, content_hash: row.content_hash, sources: row.sources });
        result.new_jobs++;
        if (match.score >= opts.minimumScore) goodMatches.push({ jobId: inserted.id, title: job.title, company: job.company, location: job.location ?? job.country, country: job.country ?? null, score: match.score });
      }
      await db.from("job_sources").update({ last_success_at: now, last_error: null, last_checked_at: now, last_result: { found: result.found, new: result.new_jobs, duplicates: result.duplicates, notes: result.notes.slice(0, 5), ...(found.state ? { state: found.state } : {}), ...(bucket && skipped ? { next_title: (startTitle + found.requestsMade) % (queries.length + skipped) } : {}) } }).eq("id", source.id).eq("user_id", userId);
    } catch (e) {
      if (e instanceof ProviderError && e.kind === "not_configured") {
        // Waiting on a permission or setting, not a failure: no alerts, no error badge.
        result.status = "skipped";
        result.error = e.message;
        await db.from("job_sources").update({ last_checked_at: now, last_error: null }).eq("id", source.id).eq("user_id", userId);
        results.push(result);
        continue;
      }
      if (e instanceof ProviderError && e.kind === "quota_exhausted") {
        // Today's searches are used up: normal, and it continues after the reset.
        result.status = "skipped";
        result.notes.push(e.message);
        await db.from("job_sources").update({ last_error: null }).eq("id", source.id).eq("user_id", userId);
        results.push(result);
        continue;
      }
      result.status = "failed";
      result.error = e instanceof Error ? e.message : "Unknown error";
      await db.from("job_sources").update({ last_error: result.error.slice(0, 500), last_checked_at: now }).eq("id", source.id).eq("user_id", userId);
    }
    results.push(result);
  }

  const failed = results.filter((r) => r.status === "failed").length;
  const ok = results.filter((r) => r.status === "ok").length;
  const status: RunSummary["status"] = failed === 0 ? (ok > 0 ? "succeeded" : "skipped") : ok > 0 ? "partial" : "failed";
  const totals = results.reduce((a, r) => ({ found: a.found + r.found, newJobs: a.newJobs + r.new_jobs, duplicates: a.duplicates + r.duplicates }), { found: 0, newJobs: 0, duplicates: 0 });
  await db
    .from("monitoring_runs")
    .update({
      completed_at: new Date().toISOString(),
      status,
      jobs_found: totals.found,
      new_jobs: totals.newJobs,
      duplicates: totals.duplicates,
      errors: results.filter((r) => r.error).map((r) => ({ source: r.name, error: r.error })),
      source_results: results,
    })
    .eq("id", run.id)
    .eq("user_id", userId);

  // One in-app notification per new job at or above the user's minimum (deduplicated per job).
  // Jobs in a preferred country say so in the title; the key stays per job, so there is one alert per job.
  const alerts: NewNotification[] = goodMatches.slice(0, 50).map((m) => {
    const target = sameCountry(m.country, opts.candidate.preferredCountries);
    return {
      title: target ? `New ${m.score}% match in ${target}: ${m.title}` : `New ${m.score}% match: ${m.title}`,
      message: [m.company, m.location].filter(Boolean).join(" · ") || null,
      type: target ? "new_match_target_country" : "new_match",
      jobId: m.jobId,
      dedupeKey: `new_match:${m.jobId}`,
    };
  });
  // Failed sources: at most one alert per source per day.
  const day = new Date().toISOString().slice(0, 10);
  for (const r of results.filter((x) => x.status === "failed")) {
    alerts.push({ title: `Job search problem: ${r.name}`, message: r.error ?? "The source failed.", type: "monitoring_failed", dedupeKey: `source_failed:${r.source_id}:${day}` });
  }
  const nErr = await notify(db, userId, alerts);
  if (nErr) results.push({ source_id: "notifications", name: "Notifications", status: "failed", found: 0, new_jobs: 0, duplicates: 0, requests: 0, error: nErr, notes: [] });
  const newAboveMinimum = goodMatches.length;

  // Phase 5: contact details stated in the new adverts, and recruitment addresses on employers' own pages.
  try {
    await discoverContacts(db, userId, { pageChecks: goodMatches.map((m) => m.jobId).slice(0, 3) });
  } catch (e) {
    results.push({ source_id: "contacts", name: "Recruiter contacts", status: "failed", found: 0, new_jobs: 0, duplicates: 0, requests: 0, error: e instanceof Error ? e.message.slice(0, 300) : "Contact discovery failed.", notes: [] });
  }

  const message =
    status === "failed"
      ? "Every source failed. See the errors below."
      : `${totals.newJobs} new job${totals.newJobs === 1 ? "" : "s"} (${newAboveMinimum} at ${opts.minimumScore}%+), ${totals.duplicates} already known${failed ? `, ${failed} source${failed === 1 ? "" : "s"} failed` : ""}.`;
  return { runId: run.id, status, ...totals, newAboveMinimum, sources: results, message };
}
