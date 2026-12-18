import Link from "next/link";
import { PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState, PhaseNotice } from "@/components/shared/page-header";
import { ScoreRing } from "@/components/jobs/score";
import { effectiveScore, getPreferences, listJobs } from "@/lib/data";
import { CV_TYPE_LABELS, type CvType } from "@/lib/matching/engine";

export const metadata = { title: "Application Writer" };

export default async function WriterPage() {
  const prefs = await getPreferences();
  const jobs = await listJobs({ minScore: prefs.minimum_match_score, limit: 50 });
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Application writer" title="Prepare applications" description={`Pick one of your ${prefs.minimum_match_score}%+ matches to see its application email (with your portfolio link) and the CV version to attach.`} />
      <PhaseNotice phase={6}>Today this gives you a short, grounded application email for each job. Full cover letters, recruiter LinkedIn messages, editing and regeneration are built in Phase 6.</PhaseNotice>
      {jobs.length === 0 ? (
        <EmptyState icon={<PenLine />} title="No matches to write for yet">Save vacancies in <Link className="font-bold text-cyan-ink" href="/discover">Discover Jobs</Link>. Jobs scoring {prefs.minimum_match_score}% or more appear here.</EmptyState>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {jobs.map((j) => (
            <li key={j.id} className="glass flex items-center gap-4 p-4">
              <ScoreRing score={effectiveScore(j.match)} size={54} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold text-navy-deep">{j.title}</p>
                <p className="truncate text-xs text-muted-foreground">{j.company ?? "Company not stated"} · {CV_TYPE_LABELS[(j.match?.suggested_cv_type as CvType) ?? "hse_engineer"]}</p>
              </div>
              <Button asChild size="sm"><Link href={`/jobs/${j.id}#application`}>Open draft</Link></Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
