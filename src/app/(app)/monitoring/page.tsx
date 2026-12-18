import Link from "next/link";
import { Activity, Bell } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/shared/page-header";
import { RunSearchPanel } from "@/components/sources/source-tools";
import { getPreferences, requireUser } from "@/lib/data";
import { formatDateTime, timeAgo } from "@/lib/format";
import { minutesOverdue } from "@/lib/monitoring/schedule";

export const metadata = { title: "Monitoring Centre" };

interface SourceResult {
  name: string;
  status: string;
  new_jobs: number;
  error: string | null;
}

const STATUS_PILL: Record<string, string> = { succeeded: "pill-teal", partial: "pill-yellow", failed: "pill-red", running: "pill-cyan", skipped: "pill-grey" };

function intervalLabel(m: number) {
  if (m < 60) return `Every ${m} min`;
  if (m === 1440) return "Once a day";
  return `Every ${m / 60} h`;
}

export default async function MonitoringPage() {
  const { db } = await requireUser();
  const prefs = await getPreferences();
  const [{ data: runs, error }, { data: notes }] = await Promise.all([
    db.from("monitoring_runs").select("*").order("started_at", { ascending: false }).limit(50),
    db.from("notifications").select("id, title, message, related_job_id, created_at, read_at").in("notification_type", ["new_match", "new_match_target_country"]).order("created_at", { ascending: false }).limit(20),
  ]);
  if (error) throw new Error(error.message);
  const all = runs ?? [];
  const lastScheduled = all.find((r) => r.trigger === "scheduled");
  const lastSuccess = all.find((r) => r.status === "succeeded" || r.status === "partial");
  const cronConfigured = Boolean(process.env.CRON_SECRET && process.env.CRON_SECRET.length >= 32 && (process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL));
  // Real, observed state only: "late" when no scheduled run has started for interval + 30 minutes.
  const lateBy = lastScheduled ? minutesOverdue(lastScheduled.started_at, prefs.monitoring_interval_minutes) : null;
  const schedulerStatus = !prefs.monitoring_enabled
    ? "Paused in Settings"
    : !cronConfigured
      ? "Not set up on the server yet"
      : !lastScheduled
        ? "Waiting for the first scheduled run"
        : lateBy !== null && lateBy > 0
          ? `Late: last run ${timeAgo(lastScheduled.started_at)}`
          : `Running: last run ${timeAgo(lastScheduled.started_at)}`;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Monitoring centre"
        title="Scheduled job checks"
        description="Real run records only. GitHub's scheduler can start runs late or skip them when it is busy, so the planned slot is shown next to the actual start time."
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Schedule", prefs.monitoring_enabled ? intervalLabel(prefs.monitoring_interval_minutes) : "Off"],
          ["Scheduler status", schedulerStatus],
          ["Last successful run", lastSuccess ? formatDateTime(lastSuccess.completed_at ?? lastSuccess.started_at) : "No runs yet"],
          ["Runs recorded", String(all.length)],
        ].map(([k, v]) => (
          <div key={k} className="glass p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{k}</p>
            <p className="mt-1 font-extrabold text-navy-deep">{v}</p>
          </div>
        ))}
      </div>

      <section className="glass space-y-3 p-5 sm:p-6">
        <h2 className="text-lg">Run now</h2>
        <p className="text-sm text-muted-foreground">
          Searches all your enabled sources immediately. Change sources and keywords on <Link href="/sources" className="font-bold text-cyan-ink hover:underline">Job Sources</Link>, and the schedule in <Link href="/settings" className="font-bold text-cyan-ink hover:underline">Settings</Link>.
        </p>
        <RunSearchPanel minimumScore={prefs.minimum_match_score} />
      </section>

      {(notes ?? []).length > 0 && (
        <section className="glass p-5 sm:p-6">
          <h2 className="mb-3 flex items-center gap-2 text-lg"><Bell className="size-5" />New {prefs.minimum_match_score}%+ matches found by monitoring</h2>
          <ul className="divide-y divide-border text-sm">
            {(notes ?? []).map((n) => (
              <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span>
                  {n.related_job_id ? <Link href={`/jobs/${n.related_job_id}`} className="font-bold text-navy-deep hover:underline">{n.title}</Link> : <span className="font-bold">{n.title}</span>}
                  {n.message && <span className="text-muted-foreground"> · {n.message}</span>}
                </span>
                <span className="text-xs text-muted-foreground">{formatDateTime(n.created_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {all.length === 0 ? (
        <EmptyState icon={<Activity />} title="No monitoring runs yet">
          Press Run now above, or wait for the schedule once it is set up. Each run is listed here with its sources, new jobs, duplicates and errors.
        </EmptyState>
      ) : (
        <div className="glass overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <thead className="border-b border-border text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-3">Type</th>
                <th className="p-3">Planned slot</th>
                <th className="p-3">Started</th>
                <th className="p-3">Finished</th>
                <th className="p-3">Status</th>
                <th className="p-3">Found</th>
                <th className="p-3">New</th>
                <th className="p-3">Known</th>
                <th className="p-3">Sources</th>
              </tr>
            </thead>
            <tbody>
              {all.map((r) => (
                <tr key={r.id} className="border-b border-border align-top last:border-0">
                  <td className="p-3">{r.trigger === "scheduled" ? "Scheduled" : "Manual"}</td>
                  <td className="p-3">{r.scheduled_for ? formatDateTime(r.scheduled_for) : "-"}</td>
                  <td className="p-3">{formatDateTime(r.started_at)}</td>
                  <td className="p-3">{formatDateTime(r.completed_at)}</td>
                  <td className="p-3"><span className={STATUS_PILL[r.status] ?? "pill-grey"}>{r.status}</span></td>
                  <td className="p-3">{r.jobs_found}</td>
                  <td className="p-3">{r.new_jobs}</td>
                  <td className="p-3">{r.duplicates}</td>
                  <td className="p-3 text-xs">
                    {(Array.isArray(r.source_results) ? (r.source_results as SourceResult[]) : []).map((x, i) => (
                      <p key={i} className={x.status === "failed" ? "text-red-700" : undefined}>
                        {x.name}: {x.status === "ok" ? `${x.new_jobs} new` : x.status}
                        {x.error ? ` (${x.error})` : ""}
                      </p>
                    ))}
                    {Array.isArray(r.errors) && r.errors.length > 0 && !(Array.isArray(r.source_results) && r.source_results.length) &&
                      (r.errors as { error: string }[]).map((e, i) => <p key={i} className="text-red-700">{e.error}</p>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
