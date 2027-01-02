import Link from "next/link";
import { Eye, EyeOff, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/page-header";
import { JobCard } from "./job-card";
import { limitPerCompany } from "@/lib/jobs/focus";
import { effectiveScore, type JobWithMatch } from "@/lib/data";

export interface JobFilters {
  q?: string;
  country?: string;
  source?: string;
  eligibility?: string;
  arrangement?: string;
  accommodation?: string;
  restricted?: string;
  noemail?: string;
  sort?: string;
}

export function applyFilters(jobs: JobWithMatch[], f: JobFilters): JobWithMatch[] {
  const q = f.q?.trim().toLowerCase();
  return jobs.filter((j) => {
    if (q && !`${j.title} ${j.company ?? ""} ${j.location ?? ""}`.toLowerCase().includes(q)) return false;
    if (f.country && (j.country ?? "Unknown") !== f.country) return false;
    if (f.source && j.source_name !== f.source) return false;
    if (f.eligibility && j.match?.eligibility_status !== f.eligibility) return false;
    if (f.arrangement && (j.work_arrangement ?? "unknown") !== f.arrangement) return false;
    if (f.accommodation === "stated" && !j.accommodation) return false;
    return true;
  });
}

export function FilterBar({ jobs, filters, basePath, extra }: { jobs: JobWithMatch[]; filters: JobFilters; basePath: string; extra?: Record<string, string> }) {
  const countries = Array.from(new Set(jobs.map((j) => j.country ?? "Unknown"))).sort();
  const sources = Array.from(new Set(jobs.map((j) => j.source_name))).sort();
  const sel = "h-9 rounded-xl border border-input bg-white px-3 text-sm";
  return (
    <form method="get" action={basePath} className="glass flex flex-wrap items-end gap-3 p-4">
      {extra && Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs font-bold text-muted-foreground">Search
        <input name="q" defaultValue={filters.q} placeholder="Title, company or location" className="h-9 rounded-xl border border-input bg-white px-3 text-sm font-normal text-ink" />
      </label>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted-foreground">Country
        <select name="country" defaultValue={filters.country ?? ""} className={sel}><option value="">All</option>{countries.map((c) => <option key={c}>{c}</option>)}</select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted-foreground">Source
        <select name="source" defaultValue={filters.source ?? ""} className={sel}><option value="">All</option>{sources.map((c) => <option key={c}>{c}</option>)}</select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted-foreground">Eligibility
        <select name="eligibility" defaultValue={filters.eligibility ?? ""} className={sel}>
          <option value="">All</option><option value="eligible">Eligible</option><option value="needs_verification">Check requirements</option><option value="not_eligible">Mandatory gap</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted-foreground">Work type
        <select name="arrangement" defaultValue={filters.arrangement ?? ""} className={sel}>
          <option value="">All</option><option value="onsite">On-site</option><option value="hybrid">Hybrid</option><option value="remote">Remote</option><option value="unknown">Not stated</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted-foreground">Accommodation
        <select name="accommodation" defaultValue={filters.accommodation ?? ""} className={sel}><option value="">Any</option><option value="stated">Stated in advert</option></select>
      </label>
      <Button type="submit" size="sm">Apply</Button>
      <Button type="button" size="sm" variant="ghost" asChild><Link href={basePath + (extra ? "?" + new URLSearchParams(extra).toString() : "")}>Reset</Link></Button>
    </form>
  );
}

/** Switches a job list between best matches first and most recently found first. */
export function SortLinks({ basePath, params, newest }: { basePath: string; params: Record<string, string>; newest: boolean }) {
  const link = (on: boolean) => {
    const p = new URLSearchParams(params);
    if (on) p.set("sort", "newest");
    else p.delete("sort");
    const qs = p.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  return (
    <nav aria-label="Sort jobs" className="flex items-center gap-2 text-sm">
      <span className="font-bold text-muted-foreground">Show</span>
      <Link href={link(false)} aria-current={newest ? undefined : "true"} className={newest ? "pill-grey" : "pill-cyan"}>Best first</Link>
      <Link href={link(true)} aria-current={newest ? "true" : undefined} className={newest ? "pill-cyan" : "pill-grey"}>Newest first</Link>
    </nav>
  );
}

/**
 * Says how many jobs the owner's Settings filters hid, with links to show them.
 * `params` are the page's current query parameters.
 */
export function HiddenNote({ basePath, params, hiddenRestricted, hiddenNoEmail, showingRestricted, showingNoEmail, nationality, hiddenApplied = 0 }: { basePath: string; params: Record<string, string>; hiddenRestricted: number; hiddenNoEmail: number; showingRestricted: boolean; showingNoEmail: boolean; nationality: string; hiddenApplied?: number }) {
  const link = (key: string, on: boolean) => {
    const p = new URLSearchParams(params);
    if (on) p.set(key, "1");
    else p.delete(key);
    const q = p.toString();
    return q ? `${basePath}?${q}` : basePath;
  };
  const parts: React.ReactNode[] = [];
  if (hiddenRestricted > 0) parts.push(<span key="r">{hiddenRestricted} not open to {nationality} candidates hidden (<Link className="font-bold text-cyan-ink hover:underline" href={link("restricted", true)}>show</Link>)</span>);
  if (showingRestricted) parts.push(<span key="r2">Showing jobs not open to {nationality} candidates (<Link className="font-bold text-cyan-ink hover:underline" href={link("restricted", false)}>hide</Link>)</span>);
  if (hiddenNoEmail > 0) parts.push(<span key="e">{hiddenNoEmail} without an email to apply hidden (<Link className="font-bold text-cyan-ink hover:underline" href={link("noemail", true)}>show</Link>)</span>);
  if (showingNoEmail) parts.push(<span key="e2">Showing jobs without an email to apply (<Link className="font-bold text-cyan-ink hover:underline" href={link("noemail", false)}>hide</Link>)</span>);
  const settings = parts.length > 0;
  if (hiddenApplied > 0) parts.push(<span key="a" data-testid="applied-note">{hiddenApplied} you applied to {hiddenApplied === 1 ? "is" : "are"} in <Link className="font-bold text-cyan-ink hover:underline" href="/applied">Applied jobs</Link></span>);
  if (parts.length === 0) return null;
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 rounded-2xl border border-border bg-white/70 px-4 py-2 text-xs text-muted-foreground" data-testid="hidden-note">
      {parts}
      {settings && <Link className="font-bold text-cyan-ink hover:underline" href="/settings">Change in Settings</Link>}
    </p>
  );
}

/** One-click country filter, the owner's target countries first. */
export function CountryTabs({ jobs, preferred, current, basePath, params }: { jobs: JobWithMatch[]; preferred: string[]; current?: string; basePath: string; params: Record<string, string> }) {
  const href = (country: string | null) => {
    const p = new URLSearchParams(params);
    if (country) p.set("country", country);
    else p.delete("country");
    const q = p.toString();
    return q ? `${basePath}?${q}` : basePath;
  };
  const tab = (label: string, count: number, country: string | null) => {
    const on = (current ?? null) === country;
    return (
      <Link key={label} href={href(country)} aria-current={on ? "page" : undefined} className={`rounded-xl border px-3 py-1.5 text-sm font-bold ${on ? "border-navy-deep bg-navy-deep text-white" : "border-border bg-white text-navy-deep hover:border-cyan"}`}>
        {label} <span className={on ? "text-yellow" : "text-muted-foreground"}>{count}</span>
      </Link>
    );
  };
  return (
    <nav aria-label="Jobs by country" className="flex flex-wrap gap-2" data-testid="country-tabs">
      {tab("All", jobs.length, null)}
      {preferred.slice(0, 8).map((c) => tab(c, jobs.filter((j) => j.country === c).length, c))}
    </nav>
  );
}

/** With `basePath`, one company shows a few jobs and the rest are behind a link. */
export function JobList({ jobs: all, emptyTitle, emptyBody, basePath, params = {} }: { jobs: JobWithMatch[]; emptyTitle: string; emptyBody: React.ReactNode; basePath?: string; params?: Record<string, string> }) {
  const { shown: jobs, more } = basePath ? limitPerCompany(all) : { shown: all, more: [] };
  if (jobs.length === 0) return <EmptyState icon={<Star />} title={emptyTitle}>{emptyBody}</EmptyState>;
  return (
    <div className="space-y-3">
      {more.length > 0 && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" data-testid="more-per-company">
          {more.map((m) => <Link key={m.company} href={`${basePath}?${new URLSearchParams({ ...params, q: m.company })}`} className="font-bold text-cyan-ink hover:underline">{m.count} more from {m.company}</Link>)}
        </p>
      )}
      {jobs.map((j) => <JobCard key={j.id} job={j} />)}
    </div>
  );
}

export function ThresholdToggle({ showing, hiddenCount, min, href }: { showing: boolean; hiddenCount: number; min: number; href: string }) {
  if (!showing && hiddenCount === 0) return null;
  return (
    <Button variant="outline" size="sm" asChild>
      <Link href={href}>{showing ? <EyeOff /> : <Eye />}{showing ? `Hide jobs below ${min}%` : `Show ${hiddenCount} job${hiddenCount === 1 ? "" : "s"} below ${min}%`}</Link>
    </Button>
  );
}

export function scoreOf(j: JobWithMatch) {
  return effectiveScore(j.match);
}
