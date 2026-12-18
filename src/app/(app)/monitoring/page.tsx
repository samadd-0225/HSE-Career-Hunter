import { Activity } from "lucide-react";
import { PageHeader, EmptyState, PhaseNotice } from "@/components/shared/page-header";
import { getPreferences, requireUser } from "@/lib/data";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Monitoring Centre" };

export default async function MonitoringPage() {
  const { supabase } = await requireUser();
  const prefs = await getPreferences();
  const { data: runs, error } = await supabase.from("monitoring_runs").select("*").order("started_at", { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  const lastSuccess = (runs ?? []).find((r) => r.status === "succeeded" || r.status === "partial");
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Monitoring centre" title="Scheduled job checks" description="Real run records only. GitHub's scheduler can run late, so actual times are shown next to the plan." />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Scheduled interval", `Every ${prefs.monitoring_interval_minutes} min`],
          ["Scheduler status", "Not set up yet (Phase 3)"],
          ["Last successful run", lastSuccess ? formatDateTime(lastSuccess.completed_at ?? lastSuccess.started_at) : "No runs yet"],
          ["Runs recorded", String((runs ?? []).length)],
        ].map(([k, v]) => (
          <div key={k} className="glass p-4"><p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{k}</p><p className="mt-1 font-extrabold text-navy-deep">{v}</p></div>
        ))}
      </div>
      {(runs ?? []).length === 0 ? (
        <EmptyState icon={<Activity />} title="No monitoring runs yet">Use Run search now on Job Sources to run one. Scheduled runs arrive in Phase 3. Each run is listed here with its sources, new jobs, duplicates and errors.</EmptyState>
      ) : (
        <div className="glass overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-border text-left text-xs uppercase text-muted-foreground"><tr><th className="p-3">Started</th><th className="p-3">Finished</th><th className="p-3">Status</th><th className="p-3">Found</th><th className="p-3">New</th><th className="p-3">Duplicates</th><th className="p-3">Trigger</th><th className="p-3">Sources</th></tr></thead>
            <tbody>{(runs ?? []).map((r) => (
              <tr key={r.id} className="border-b border-border last:border-0"><td className="p-3">{formatDateTime(r.started_at)}</td><td className="p-3">{formatDateTime(r.completed_at)}</td><td className="p-3">{r.status}</td><td className="p-3">{r.jobs_found}</td><td className="p-3">{r.new_jobs}</td><td className="p-3">{r.duplicates}</td><td className="p-3">{r.trigger}</td><td className="p-3 text-xs">{(Array.isArray(r.source_results) ? r.source_results : []).map((x: { name: string; status: string; new_jobs: number; error: string | null }) => `${x.name}: ${x.status === "ok" ? `${x.new_jobs} new` : x.status}${x.error ? ` (${x.error})` : ""}`).join(" · ") || "-"}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <PhaseNotice phase={3}>Manual runs from Job Sources are recorded here now. The 30-minute GitHub Actions schedule and its protected endpoint are built in Phase 3.</PhaseNotice>
    </div>
  );
}
