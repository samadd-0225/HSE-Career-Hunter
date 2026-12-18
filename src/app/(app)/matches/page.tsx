import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { FilterBar, JobList, applyFilters, type JobFilters } from "@/components/jobs/job-list";
import { RescoreButton } from "@/components/jobs/rescore-button";
import { getPreferences, listJobs } from "@/lib/data";

export const metadata = { title: "Best Matches" };

export default async function MatchesPage({ searchParams }: PageProps<"/matches">) {
  const sp = await searchParams;
  const filters: JobFilters = Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === "string" && v)) as JobFilters;
  const prefs = await getPreferences();
  const min = prefs.minimum_match_score;
  const all = await listJobs({ minScore: min, limit: 1000 });
  const jobs = applyFilters(all, filters);
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Best matches"
        title={`Jobs matching you ${min}% or more`}
        description={<>Ranked by score, best first. Jobs below {min}% are left out so you can focus on the strongest fits. Change the minimum in <Link href="/settings" className="font-bold text-cyan-ink">Settings</Link>.</>}
        actions={<RescoreButton label="Re-analyse all" />}
      />
      <FilterBar jobs={all} filters={filters} basePath="/matches" />
      <JobList
        jobs={jobs}
        emptyTitle={all.length ? "No jobs match these filters" : `No jobs at ${min}% or above yet`}
        emptyBody={<>The app searches every 30 minutes for jobs posted in the last {prefs.max_job_age_days} days and shows strong matches here. Lower-scoring jobs are kept in <Link className="font-bold text-cyan-ink" href="/opportunities">All Opportunities</Link>.</>}
      />
    </div>
  );
}
