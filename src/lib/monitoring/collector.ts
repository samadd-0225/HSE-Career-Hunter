/**
 * Scheduled collection: runs every due user's enabled sources once per
 * 30-minute slot. Called only by the protected cron endpoint.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_PREFERENCES } from "@/lib/data";
import { normaliseProfileRow, toCandidate, type Preferences } from "@/lib/profile";
import { runSources } from "@/lib/sources/ingest";
import type { StoredSource } from "@/lib/sources/registry";
import { isDue, slotStart } from "./schedule";

export { isAuthorisedCron, isDue, slotStart } from "./schedule";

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

export async function collectForAllUsers(admin: SupabaseClient, now = new Date()): Promise<CollectSummary> {
  const slot = slotStart(now).toISOString();
  const { data: prefRows, error } = await admin.from("user_preferences").select("*").eq("monitoring_enabled", true);
  if (error) throw new Error(`Could not load preferences: ${error.message}`);

  const summary: CollectSummary = { slot, users: prefRows?.length ?? 0, ran: 0, notDue: 0, errors: 0, results: [] };
  for (const row of prefRows ?? []) {
    const userId = row.user_id as string;
    const prefs: Preferences = { ...DEFAULT_PREFERENCES, ...row };
    try {
      const { data: last } = await admin
        .from("monitoring_runs")
        .select("started_at")
        .eq("user_id", userId)
        .eq("trigger", "scheduled")
        .neq("status", "skipped")
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!isDue(prefs.monitoring_interval_minutes, last?.started_at ?? null, now)) {
        summary.notDue++;
        summary.results.push({ status: "not_due", newJobs: 0, newAboveMinimum: 0, sourcesFailed: 0, message: "Not due yet." });
        continue;
      }
      const [{ data: profileRow, error: pErr }, { data: sources, error: sErr }, { data: sets, error: kErr }] = await Promise.all([
        admin.from("profiles").select("*").eq("id", userId).maybeSingle(),
        admin.from("job_sources").select("*").eq("user_id", userId).eq("enabled", true).order("created_at"),
        admin.from("search_queries").select("keywords, countries, excluded_keywords").eq("user_id", userId).eq("enabled", true),
      ]);
      if (pErr || sErr || kErr || !profileRow) throw new Error((pErr ?? sErr ?? kErr)?.message ?? "Profile not found.");
      const res = await runSources({
        supabase: admin,
        userId,
        sources: (sources ?? []) as StoredSource[],
        keywordSets: sets ?? [],
        candidate: toCandidate(normaliseProfileRow(profileRow), prefs),
        minimumScore: prefs.minimum_match_score,
        trigger: "scheduled",
        scheduledFor: slot,
        intervalMinutes: prefs.monitoring_interval_minutes,
        serviceRole: true,
      });
      if (res.runId) summary.ran++;
      summary.results.push({
        status: res.status,
        newJobs: res.newJobs,
        newAboveMinimum: res.newAboveMinimum,
        sourcesFailed: res.sources.filter((s) => s.status === "failed").length,
        message: res.message,
      });
    } catch (e) {
      summary.errors++;
      // No personal data in the response: the message comes from our own code or the database.
      summary.results.push({ status: "error", newJobs: 0, newAboveMinimum: 0, sourcesFailed: 0, message: e instanceof Error ? e.message.slice(0, 200) : "Unknown error" });
    }
  }
  return summary;
}
