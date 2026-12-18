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
        <EmptyState icon={<Activity />} title="No monitoring runs yet">The GitHub Actions workflow and protected collection endpoint are built in Phase 3. Each run will be listed here with its sources, new jobs, duplicates and errors.</EmptyState>
      ) : (
        <div className="glass overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-border text-left text-xs uppercase text-muted-foreground"><tr><th className="p-3">Started</th><th className="p-3">Finished</th><th className="p-3">Status</th><th className="p-3">Found</th><th className="p-3">New</th><th className="p-3">Duplicates</th></tr></thead>
            <tbody>{(runs ?? []).map((r) => (
              <tr key={r.id} className="border-b border-border last:border-0"><td className="p-3">{formatDateTime(r.started_at)}</td><td className="p-3">{formatDateTime(r.completed_at)}</td><td className="p-3">{r.status}</td><td className="p-3">{r.jobs_found}</td><td className="p-3">{r.new_jobs}</td><td className="p-3">{r.duplicates}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <PhaseNotice phase={3}>The 30-minute GitHub Actions schedule, manual runs, overlap protection, retries and quota tracking are built in Phase 3.</PhaseNotice>
    </div>
  );
}
