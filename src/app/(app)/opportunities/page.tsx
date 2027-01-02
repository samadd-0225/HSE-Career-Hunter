import { PageHeader } from "@/components/shared/page-header";
import { CountryTabs, FilterBar, HiddenNote, JobList, SortLinks, ThresholdToggle, applyFilters, scoreOf, type JobFilters } from "@/components/jobs/job-list";
import { RefreshJobs } from "@/components/jobs/refresh-jobs";
import { getPreferences, listJobsDetailed } from "@/lib/data";
import { nationalityLabel } from "@/lib/jobs/availability";

export const metadata = { title: "All Opportunities" };

export default async function OpportunitiesPage({ searchParams }: PageProps<"/opportunities">) {
  const sp = await searchParams;
  const prefs = await getPreferences();
  const min = prefs.minimum_match_score;
  const showBelow = sp.below === "1" || (sp.below === undefined && prefs.show_below_minimum);
  const rest = Object.fromEntries(Object.entries(sp).filter(([k]) => k !== "below"));
  const filters: JobFilters = Object.fromEntries(Object.entries(rest).filter(([, v]) => typeof v === "string" && v)) as JobFilters;
  const showRestricted = sp.restricted === "1";
  const showNoEmail = sp.noemail === "1";
  const newest = sp.sort === "newest";
  const res = await listJobsDetailed({ sort: newest ? "newest" : "focus", limit: 1000, showRestricted, showNoEmail });
  const all = res.jobs;
  const aboveLine = all.filter((j) => (scoreOf(j) ?? -1) >= min);
  const pool = showBelow ? all : aboveLine;
  const jobs = applyFilters(pool, filters);
  const toggleParams = new URLSearchParams({ ...(filters as Record<string, string>), below: showBelow ? "0" : "1" });
  const tabParams = { ...(filters as Record<string, string>), ...(sp.below ? { below: String(sp.below) } : {}) };
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="All opportunities"
        title="Every saved vacancy"
        description={showBelow ? `Showing all ${all.length} saved jobs, including those below your ${min}% minimum.` : `Showing ${aboveLine.length} jobs at ${min}% or above. ${all.length - aboveLine.length} lower-scoring jobs are hidden.`}
        actions={<><RefreshJobs /><ThresholdToggle showing={showBelow} hiddenCount={all.length - aboveLine.length} min={min} href={`/opportunities?${toggleParams.toString()}`} /></>}
      />
      <CountryTabs jobs={applyFilters(pool, { ...filters, country: undefined })} preferred={prefs.preferred_countries} current={filters.country} basePath="/opportunities" params={tabParams} />
      <FilterBar jobs={pool} filters={filters} basePath="/opportunities" extra={showBelow || showRestricted || showNoEmail || newest ? { ...(newest ? { sort: "newest" } : {}), ...(showBelow ? { below: "1" } : {}), ...(showRestricted ? { restricted: "1" } : {}), ...(showNoEmail ? { noemail: "1" } : {}) } : undefined} />
      <SortLinks basePath="/opportunities" params={tabParams} newest={newest} />
      <HiddenNote basePath="/opportunities" params={sp.below ? { ...(filters as Record<string, string>), below: String(sp.below) } : (filters as Record<string, string>)} hiddenRestricted={res.hiddenRestricted} hiddenNoEmail={res.hiddenNoEmail} showingRestricted={showRestricted} showingNoEmail={showNoEmail} nationality={nationalityLabel(res.nationality)} hiddenApplied={res.hiddenApplied} />
      <JobList
        basePath={filters.q || filters.source ? undefined : "/opportunities"}
        params={tabParams}
        jobs={jobs}
        emptyTitle={all.length ? "Nothing to show with these settings" : "No jobs saved yet"}
        emptyBody={<>The app searches every 30 minutes and keeps jobs posted in the last {prefs.max_job_age_days} days. New ones appear here by themselves.</>}
      />
    </div>
  );
}
