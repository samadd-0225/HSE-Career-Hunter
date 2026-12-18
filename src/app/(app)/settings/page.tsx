import { PageHeader } from "@/components/shared/page-header";
import { SettingsForm } from "@/components/settings-form";
import { IntegrationList } from "@/components/shared/integration-list";
import { getPreferences } from "@/lib/data";
import { integrationStatuses } from "@/lib/env";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const prefs = await getPreferences();
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Settings" title="Preferences and integrations" />
      <SettingsForm prefs={prefs} />
      <section className="glass p-5 sm:p-6">
        <h2 className="mb-1 text-lg">Integration status</h2>
        <p className="mb-2 text-sm text-muted-foreground">Read from the server&apos;s environment variables. Values are never shown.</p>
        <IntegrationList items={integrationStatuses()} />
      </section>
    </div>
  );
}
