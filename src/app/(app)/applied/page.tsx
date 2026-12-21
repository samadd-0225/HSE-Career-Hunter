import Link from "next/link";
import { Building2, CalendarCheck, CheckSquare, ExternalLink, MapPin } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { UndoAppliedButton } from "@/components/jobs/applied-toggle";
import { requireUser } from "@/lib/data";
import { formatDate, safeHref } from "@/lib/format";
import { APPLIED_OR_LATER, STATUS_LABEL, type AppStatus } from "@/lib/tracking/statuses";

export const metadata = { title: "Applied Jobs" };

interface Row {
  id: string;
  status: AppStatus;
  applied_at: string | null;
  updated_at: string;
  job_id: string;
  jobs: { title: string; company: string | null; country: string | null; location: string | null; job_url: string | null } | null;
}

const DAY = 86_400_000;

/** Server-side counts by applied date (kept out of render for purity). */
function appliedCounts(rows: Row[]) {
  const now = Date.now();
  const since = (days: number) => rows.filter((r) => r.applied_at && now - Date.parse(r.applied_at) < days * DAY).length;
  return { week: since(7), month: since(30) };
}

export default async function AppliedPage() {
  const { db } = await requireUser();
  const { data, error } = await db
    .from("applications")
    .select("id, status, applied_at, updated_at, job_id, jobs(title, company, country, location, job_url)")
    .in("status", APPLIED_OR_LATER)
    .order("applied_at", { ascending: false });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as Row[];
  const recent = appliedCounts(rows);
  const inProcess = rows.filter((r) => r.status === "interview" || r.status === "assessment" || r.status === "offer").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Applied jobs"
        title={`You have applied to ${rows.length} job${rows.length === 1 ? "" : "s"}`}
        description={<>Jobs you ticked as applied leave Best Matches and All Opportunities and are kept here. Track replies, interviews and follow-ups in <Link href="/applications" className="font-bold text-cyan-ink">My Applications</Link>.</>}
      />

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="applied-stats">
        {[
          { label: "Applied in total", value: rows.length },
          { label: "Last 7 days", value: recent.week },
          { label: "Last 30 days", value: recent.month },
          { label: "Interview or offer", value: inProcess },
        ].map((s) => (
          <div key={s.label} className="glass p-4">
            <p className="text-xs font-bold text-muted-foreground">{s.label}</p>
            <p className="text-2xl font-extrabold text-navy-deep">{s.value}</p>
          </div>
        ))}
      </section>

      {rows.length === 0 ? (
        <EmptyState icon={<CheckSquare />} title="No applied jobs yet">
          When you apply to a job, press <b>I applied</b> on it in <Link href="/matches" className="font-bold text-cyan-ink">Best Matches</Link> or <Link href="/opportunities" className="font-bold text-cyan-ink">All Opportunities</Link>. It moves here with today&apos;s date.
        </EmptyState>
      ) : (
        <ul className="space-y-3" data-testid="applied-list">
          {rows.map((r) => {
            const href = safeHref(r.jobs?.job_url ?? null);
            return (
              <li key={r.id} className="glass flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1 space-y-1">
                  <Link href={`/jobs/${r.job_id}`} className="font-bold text-navy-deep hover:underline">{r.jobs?.title ?? "Job removed"}</Link>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
                    <span className="flex items-center gap-1"><Building2 className="size-3.5" />{r.jobs?.company ?? "Company not stated"}</span>
                    <span className="flex items-center gap-1"><MapPin className="size-3.5" />{r.jobs?.location ?? r.jobs?.country ?? "Location not stated"}</span>
                    {r.applied_at && <span className="flex items-center gap-1"><CalendarCheck className="size-3.5" />Applied {formatDate(r.applied_at)}</span>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="pill-teal">{STATUS_LABEL[r.status]}</span>
                  {href && <Button asChild size="sm" variant="outline"><a href={href} target="_blank" rel="noopener noreferrer nofollow"><ExternalLink />View job</a></Button>}
                  <Button asChild size="sm" variant="outline"><Link href={`/applications/${r.id}`}>Track</Link></Button>
                  {r.status === "applied" && <UndoAppliedButton jobId={r.job_id} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
