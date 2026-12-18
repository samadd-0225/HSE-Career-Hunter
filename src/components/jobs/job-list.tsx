import Link from "next/link";
import { Eye, EyeOff, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/page-header";
import { JobCard } from "./job-card";
import { effectiveScore, type JobWithMatch } from "@/lib/data";

export interface JobFilters {
  q?: string;
  country?: string;
  source?: string;
  eligibility?: string;
  arrangement?: string;
  accommodation?: string;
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

export function JobList({ jobs, emptyTitle, emptyBody }: { jobs: JobWithMatch[]; emptyTitle: string; emptyBody: React.ReactNode }) {
  if (jobs.length === 0) return <EmptyState icon={<Star />} title={emptyTitle}>{emptyBody}</EmptyState>;
  return <div className="space-y-3">{jobs.map((j) => <JobCard key={j.id} job={j} />)}</div>;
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
