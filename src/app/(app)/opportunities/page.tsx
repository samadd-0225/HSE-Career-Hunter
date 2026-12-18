import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { FilterBar, JobList, ThresholdToggle, applyFilters, scoreOf, type JobFilters } from "@/components/jobs/job-list";
import { getPreferences, listJobs } from "@/lib/data";

export const metadata = { title: "All Opportunities" };

export default async function OpportunitiesPage({ searchParams }: PageProps<"/opportunities">) {
  const sp = await searchParams;
  const prefs = await getPreferences();
  const min = prefs.minimum_match_score;
  const showBelow = sp.below === "1" || (sp.below === undefined && prefs.show_below_minimum);
  const rest = Object.fromEntries(Object.entries(sp).filter(([k]) => k !== "below"));
  const filters: JobFilters = Object.fromEntries(Object.entries(rest).filter(([, v]) => typeof v === "string" && v)) as JobFilters;
  const all = await listJobs({ limit: 1000 });
  const aboveLine = all.filter((j) => (scoreOf(j) ?? -1) >= min);
  const pool = showBelow ? all : aboveLine;
  const jobs = applyFilters(pool, filters);
  const toggleParams = new URLSearchParams({ ...(filters as Record<string, string>), below: showBelow ? "0" : "1" });
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="All opportunities"
        title="Every saved vacancy"
        description={showBelow ? `Showing all ${all.length} saved jobs, including those below your ${min}% minimum.` : `Showing ${aboveLine.length} jobs at ${min}% or above. ${all.length - aboveLine.length} lower-scoring jobs are hidden.`}
        actions={<ThresholdToggle showing={showBelow} hiddenCount={all.length - aboveLine.length} min={min} href={`/opportunities?${toggleParams.toString()}`} />}
      />
      <FilterBar jobs={pool} filters={filters} basePath="/opportunities" extra={showBelow ? { below: "1" } : undefined} />
      <JobList
        jobs={jobs}
        emptyTitle={all.length ? "Nothing to show with these settings" : "No jobs saved yet"}
        emptyBody={<>Add vacancies from LinkedIn posts in <Link className="font-bold text-cyan-ink" href="/discover">Discover Jobs</Link>.</>}
      />
    </div>
  );
}
