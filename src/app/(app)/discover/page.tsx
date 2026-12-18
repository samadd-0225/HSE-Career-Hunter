import { ShieldCheck } from "lucide-react";
import { PageHeader, PhaseNotice } from "@/components/shared/page-header";
import { LinkedInPostTool } from "@/components/jobs/linkedin-post-tool";
import { requireUser } from "@/lib/data";

export const metadata = { title: "Discover Jobs" };

export default async function DiscoverPage() {
  await requireUser();
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Discover jobs"
        title="Score a LinkedIn vacancy post"
        description="Many HSE vacancies are shared as ordinary LinkedIn posts, not in the Jobs section. Paste one here to pull out the role, location, requirements and contact details, and see how well it matches you."
      />
      <div className="flex gap-3 rounded-2xl border border-border bg-white/80 p-4 text-sm text-muted-foreground">
        <ShieldCheck className="size-5 shrink-0 text-teal-ink" />
        <p>
          <b className="text-navy-deep">Why paste instead of auto-scan?</b> LinkedIn&apos;s terms forbid automated scraping and the app never logs in to LinkedIn, so it can&apos;t read your feed by itself. Pasting takes a few seconds, and any email or phone number in the post is saved with the post as its source.
        </p>
      </div>
      <LinkedInPostTool />
      <PhaseNotice phase={2}>
        Automatic discovery from Jooble, Adzuna, Greenhouse, Lever, RSS feeds and company career pages is built in Phase 2. Those jobs will appear here and be scored the same way.
      </PhaseNotice>
    </div>
  );
}
