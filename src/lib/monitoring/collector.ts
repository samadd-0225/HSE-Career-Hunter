/**
 * Scheduled collection: runs every due user's enabled sources once per
 * 30-minute slot. Called only by the protected cron endpoint.
 */
import "server-only";
import type { Db } from "@/lib/db/query";
import { DEFAULT_PREFERENCES } from "@/lib/data";
import { normaliseProfileRow, toCandidate, type Preferences } from "@/lib/profile";
import { runSources } from "@/lib/sources/ingest";
import { ensureAutopilot } from "@/lib/autopilot/setup";
import { isOwnerEmail } from "@/lib/owner";
import type { StoredSource } from "@/lib/sources/registry";
import { isDue, slotStart } from "./schedule";
import { notify } from "@/lib/notifications/notify";
import { runReminders } from "@/lib/notifications/reminders";
import { rescoreOutdated } from "@/lib/matching/rescore";
import { removeOldJobs } from "@/lib/jobs/cleanup";

export { isAuthorisedCron, isDue, plannedTime, slotStart } from "./schedule";

export interface UserCollectResult {
  status: "succeeded" | "partial" | "failed" | "skipped" | "not_due" | "error";
  newJobs: number;
  newAboveMinimum: number;
  sourcesFailed: number;
  message: string;
}

export interface CollectSummary {
  slot: string;
  users: number;
  ran: number;
  notDue: number;
  errors: number;
  results: UserCollectResult[];
}

/**
 * `owner` is used only to list who has monitoring switched on. Each user's
 * collection then runs through `forUser(id)`, a connection limited by Row
 * Level Security to that user's own rows. `now` is the time the run was planned for.
 */
export async function collectForAllUsers(owner: Db, forUser: (userId: string) => Db, now = new Date()): Promise<CollectSummary> {
  const slot = slotStart(now).toISOString();
  const { data: prefRows, error } = await owner.from("user_preferences").select("*").eq("monitoring_enabled", true);
  if (error) throw new Error(`Could not load preferences: ${error.message}`);

  const summary: CollectSummary = { slot, users: prefRows?.length ?? 0, ran: 0, notDue: 0, errors: 0, results: [] };
  for (const row of prefRows ?? []) {
    const userId = row.user_id as string;
    const prefs: Preferences = { ...DEFAULT_PREFERENCES, ...row };
    try {
      const db = forUser(userId);
      const { data: last } = await db
        .from("monitoring_runs")
        .select("started_at, scheduled_for")
        .eq("user_id", userId)
        .eq("trigger", "scheduled")
        .neq("status", "skipped")
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!isDue(prefs.monitoring_interval_minutes, last?.scheduled_for ?? last?.started_at ?? null, now)) {
        summary.notDue++;
        summary.results.push({ status: "not_due", newJobs: 0, newAboveMinimum: 0, sourcesFailed: 0, message: "Not due yet." });
        continue;
      }
      // Personal app: only the owner's searches run.
      const { data: autoProfileRow } = await db.from("profiles").select("*").eq("id", userId).maybeSingle();
      if (!autoProfileRow || !(await isOwnerEmail(autoProfileRow.email as string | null))) {
        summary.results.push({ status: "skipped", newJobs: 0, newAboveMinimum: 0, sourcesFailed: 0, message: "Not the app owner." });
        continue;
      }
      // Keep the CV keywords and automatic sources in place before searching.
      await ensureAutopilot(db, userId, normaliseProfileRow(autoProfileRow), prefs);
      const [{ data: profileRow, error: pErr }, { data: sources, error: sErr }, { data: sets, error: kErr }] = await Promise.all([
        db.from("profiles").select("*").eq("id", userId).maybeSingle(),
        db.from("job_sources").select("*").eq("user_id", userId).eq("enabled", true).order("created_at"),
        db.from("search_queries").select("keywords, countries, excluded_keywords").eq("user_id", userId).eq("enabled", true),
      ]);
      if (pErr || sErr || kErr || !profileRow) throw new Error((pErr ?? sErr ?? kErr)?.message ?? "Profile not found.");
      const candidate = toCandidate(normaliseProfileRow(profileRow), prefs);
      // Saved jobs get a new score when the scoring rules have changed.
      await rescoreOutdated(db, userId, candidate).catch((e: unknown) => {
        summary.results.push({ status: "error", newJobs: 0, newAboveMinimum: 0, sourcesFailed: 0, message: e instanceof Error ? e.message.slice(0, 200) : "Scoring saved jobs again failed." });
      });
      const res = await runSources({
        db,
        userId,
        sources: (sources ?? []) as StoredSource[],
        keywordSets: sets ?? [],
        candidate,
        minimumScore: prefs.minimum_match_score,
        trigger: "scheduled",
        scheduledFor: slot,
        intervalMinutes: prefs.monitoring_interval_minutes,
        maxJobAgeDays: prefs.max_job_age_days,
      });
      if (res.runId) summary.ran++;
      summary.results.push({
        status: res.status,
        newJobs: res.newJobs,
        newAboveMinimum: res.newAboveMinimum,
        sourcesFailed: res.sources.filter((s) => s.status === "failed").length,
        message: res.message,
      });
      // Postings more than 30 days old that you never tracked are deleted.
      await removeOldJobs(db, userId, prefs.max_job_age_days).catch((e: unknown) => {
        summary.results.push({ status: "error", newJobs: 0, newAboveMinimum: 0, sourcesFailed: 0, message: e instanceof Error ? e.message.slice(0, 200) : "Old-job cleanup failed." });
      });
      const rErr = await runReminders(db, userId, prefs.minimum_match_score);
      if (rErr) summary.results.push({ status: "error", newJobs: 0, newAboveMinimum: 0, sourcesFailed: 0, message: rErr.slice(0, 200) });
    } catch (e) {
      summary.errors++;
      await notify(forUser(userId), userId, [{ title: "Scheduled job search failed", message: e instanceof Error ? e.message.slice(0, 300) : "Unknown error", type: "monitoring_failed", dedupeKey: `run_failed:${new Date().toISOString().slice(0, 10)}` }]).catch(() => null);
      // No personal data in the response: the message comes from our own code or the database.
      summary.results.push({ status: "error", newJobs: 0, newAboveMinimum: 0, sourcesFailed: 0, message: e instanceof Error ? e.message.slice(0, 200) : "Unknown error" });
    }
  }
  return summary;
}
