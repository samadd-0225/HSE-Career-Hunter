import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { CountryTabs, FilterBar, HiddenNote, JobList, SortLinks, applyFilters, type JobFilters } from "@/components/jobs/job-list";
import { RefreshJobs } from "@/components/jobs/refresh-jobs";
import { RescoreButton } from "@/components/jobs/rescore-button";
import { getPreferences, listJobsDetailed } from "@/lib/data";
import { nationalityLabel } from "@/lib/jobs/availability";

export const metadata = { title: "Best Matches" };

export default async function MatchesPage({ searchParams }: PageProps<"/matches">) {
  const sp = await searchParams;
  const filters: JobFilters = Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === "string" && v)) as JobFilters;
  const prefs = await getPreferences();
  const min = prefs.minimum_match_score;
  const showRestricted = sp.restricted === "1";
  const showNoEmail = sp.noemail === "1";
  const newest = sp.sort === "newest";
  const res = await listJobsDetailed({ sort: newest ? "newest" : "focus", minScore: min, limit: 1000, showRestricted, showNoEmail });
  const all = res.jobs;
  const jobs = applyFilters(all, filters);
  const keep: Record<string, string> = { ...(showRestricted ? { restricted: "1" } : {}), ...(showNoEmail ? { noemail: "1" } : {}), ...(newest ? { sort: "newest" } : {}) };
  const tabParams = { ...(filters as Record<string, string>), ...keep };
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Best matches"
        title={`Jobs matching you ${min}% or more`}
        description={<>{newest ? "The most recently found jobs come first." : "Your top countries come first, best score first."} Jobs below {min}% are left out so you can focus on the strongest fits. Change the minimum in <Link href="/settings" className="font-bold text-cyan-ink">Settings</Link>.</>}
        actions={<><RefreshJobs /><RescoreButton label="Re-analyse all" size="default" /></>}
      />
      <CountryTabs jobs={applyFilters(all, { ...filters, country: undefined })} preferred={prefs.preferred_countries} current={filters.country} basePath="/matches" params={tabParams} />
      <FilterBar jobs={all} filters={filters} basePath="/matches" extra={Object.keys(keep).length ? keep : undefined} />
      <SortLinks basePath="/matches" params={tabParams} newest={newest} />
      <HiddenNote basePath="/matches" params={filters as Record<string, string>} hiddenRestricted={res.hiddenRestricted} hiddenNoEmail={res.hiddenNoEmail} showingRestricted={showRestricted} showingNoEmail={showNoEmail} nationality={nationalityLabel(res.nationality)} hiddenApplied={res.hiddenApplied} />
      <JobList
        basePath={filters.q || filters.source ? undefined : "/matches"}
        params={tabParams}
        jobs={jobs}
        emptyTitle={all.length ? "No jobs match these filters" : `No jobs at ${min}% or above yet`}
        emptyBody={<>The app searches every 30 minutes for jobs posted in the last {prefs.max_job_age_days} days and shows strong matches here. Lower-scoring jobs are kept in <Link className="font-bold text-cyan-ink" href="/opportunities">All Opportunities</Link>.</>}
      />
    </div>
  );
}
