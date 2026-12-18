import { PageHeader, PhaseNotice } from "@/components/shared/page-header";
import { IntegrationList } from "@/components/shared/integration-list";
import { requireUser } from "@/lib/data";
import { integrationStatuses } from "@/lib/env";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Job Sources" };

export default async function SourcesPage() {
  const { supabase } = await requireUser();
  const { data: sources, error } = await supabase.from("job_sources").select("*").order("created_at");
  if (error) throw new Error(error.message);
  const items = integrationStatuses().filter((i) => !["supabase", "gmail", "anthropic", "scheduler"].includes(i.key));
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Job sources" title="Where jobs come from" description="Each source works on its own, so one failing source never stops the others. LinkedIn and Indeed are never scraped." />
      <section className="glass p-5 sm:p-6">
        <h2 className="mb-2 text-lg">Integrations</h2>
        <IntegrationList items={items} />
      </section>
      <section className="glass p-5 sm:p-6">
        <h2 className="mb-3 text-lg">Your sources</h2>
        {(sources ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No sources yet. The &quot;LinkedIn post (pasted)&quot; source is created the first time you save a post.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {(sources ?? []).map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="font-bold text-navy-deep">{s.display_name}</span>
                <span className="text-muted-foreground">{s.source_type} · {s.enabled ? "enabled" : "disabled"} · last success {formatDateTime(s.last_success_at)}{s.last_error ? ` · error: ${s.last_error}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <PhaseNotice phase={2}>Jooble, Adzuna, Greenhouse boards, Lever, RSS/Atom feeds, company career pages and saved LinkedIn/Indeed search links are added in Phase 2, each checked against its current documentation first.</PhaseNotice>
    </div>
  );
}
