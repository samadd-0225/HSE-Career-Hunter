import { PageHeader } from "@/components/shared/page-header";
import { SettingsForm } from "@/components/settings-form";
import { IntegrationList } from "@/components/shared/integration-list";
import { getPreferences, requireUser } from "@/lib/data";
import { applyLiveStatus, type LiveRunRow, type LiveSourceRow } from "@/lib/integration-live";
import { integrationStatuses } from "@/lib/env";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const prefs = await getPreferences();
  const { db } = await requireUser();
  const [{ data: sources }, { data: runs }] = await Promise.all([
    db.from("job_sources").select("provider_name, enabled, last_success_at, last_error"),
    db.from("monitoring_runs").select("trigger, status, started_at").order("started_at", { ascending: false }).limit(10),
  ]);
  const items = applyLiveStatus(integrationStatuses(), (sources ?? []) as LiveSourceRow[], (runs ?? []) as LiveRunRow[]);
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Settings" title="Preferences and integrations" />
      <SettingsForm prefs={prefs} />
      <section className="glass p-5 sm:p-6">
        <h2 className="mb-1 text-lg">Integration status</h2>
        <p className="mb-2 text-sm text-muted-foreground">Keys are read from the server&apos;s settings (values are never shown); &quot;Working&quot; means a recent search with that service succeeded.</p>
        <IntegrationList items={items} />
      </section>
    </div>
  );
}
