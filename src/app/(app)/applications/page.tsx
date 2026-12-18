import Link from "next/link";
import { BellRing, ClipboardList } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireUser } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { BOARD_COLUMNS, followUpDue, isStatus, STATUS_LABEL, STATUSES, type AppStatus } from "@/lib/tracking/statuses";

export const metadata = { title: "My Applications" };

interface Row {
  id: string;
  status: AppStatus;
  applied_at: string | null;
  follow_up_at: string | null;
  updated_at: string;
  job_id: string;
  jobs: { title: string; company: string | null; country: string | null; job_url: string | null } | null;
}

export default async function ApplicationsPage({ searchParams }: PageProps<"/applications">) {
  const sp = await searchParams;
  const status = typeof sp.status === "string" && isStatus(sp.status) ? sp.status : null;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const due = sp.due === "1";
  const view = sp.view === "list" ? "list" : "board";
  const { db } = await requireUser();
  const { data, error } = await db
    .from("applications")
    .select("id, status, applied_at, follow_up_at, updated_at, job_id, jobs(title, company, country, job_url)")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  const all = (data ?? []) as unknown as Row[];
  const needle = q.toLowerCase();
  const rows = all.filter(
    (r) =>
      (!status || r.status === status) &&
      (!due || followUpDue(r.follow_up_at)) &&
      (!needle || `${r.jobs?.title ?? ""} ${r.jobs?.company ?? ""} ${r.jobs?.country ?? ""}`.toLowerCase().includes(needle)),
  );
  const dueCount = all.filter((r) => followUpDue(r.follow_up_at) && !["rejected", "withdrawn", "expired", "offer"].includes(r.status)).length;
  const qs = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const merged = { status, q: q || null, due: due ? "1" : null, view, ...extra };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `/applications?${p.toString()}`;
  };

  const card = (r: Row) => (
    <Link key={r.id} href={`/applications/${r.id}`} className="block rounded-2xl border border-border bg-white p-3 text-sm shadow-sm transition hover:border-cyan">
      <p className="font-bold text-navy-deep">{r.jobs?.title ?? "Job removed"}</p>
      <p className="text-xs text-muted-foreground">{r.jobs?.company ?? "Company not stated"}{r.jobs?.country ? ` · ${r.jobs.country}` : ""}</p>
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
        <span className="pill-cyan">{STATUS_LABEL[r.status]}</span>
        {r.applied_at && <span className="pill-grey">Applied {formatDate(r.applied_at)}</span>}
        {r.follow_up_at && <span className={followUpDue(r.follow_up_at) ? "pill-yellow" : "pill-grey"}>Follow up {formatDate(r.follow_up_at)}</span>}
      </div>
    </Link>
  );

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="My applications" title="Application tracker" description="Every job you work on, from shortlist to outcome. A job is only marked Applied when you confirm you submitted it." />

      {dueCount > 0 && (
        <Link href={qs({ due: "1", status: null })} className="flex items-center gap-2 rounded-2xl border border-yellow/40 bg-yellow/10 p-4 text-sm font-bold text-yellow-ink">
          <BellRing className="size-4" />{dueCount} follow-up{dueCount === 1 ? " is" : "s are"} due. Show them
        </Link>
      )}

      <form className="glass flex flex-col gap-3 p-4 sm:flex-row sm:items-end" action="/applications">
        <div className="flex-1 space-y-1">
          <label htmlFor="q" className="text-xs font-bold text-muted-foreground">Search</label>
          <Input id="q" name="q" defaultValue={q} placeholder="Title, company or country" />
        </div>
        <div className="space-y-1">
          <label htmlFor="status" className="text-xs font-bold text-muted-foreground">Status</label>
          <select id="status" name="status" defaultValue={status ?? ""} className="h-10 w-full rounded-xl border border-border bg-white px-3 text-sm sm:w-48">
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]} ({all.filter((r) => r.status === s).length})</option>)}
          </select>
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="due" value="1" defaultChecked={due} />Follow-up due</label>
        <input type="hidden" name="view" value={view} />
        <Button type="submit">Filter</Button>
        {(status || q || due) && <Button asChild variant="ghost"><Link href={`/applications?view=${view}`}>Clear</Link></Button>}
      </form>

      <div className="flex gap-2 text-sm">
        <Link href={qs({ view: "board" })} className={view === "board" ? "pill-cyan" : "pill-grey"}>Board</Link>
        <Link href={qs({ view: "list" })} className={view === "list" ? "pill-cyan" : "pill-grey"}>List</Link>
        <span className="ml-auto text-muted-foreground">{rows.length} of {all.length}</span>
      </div>

      {all.length === 0 ? (
        <EmptyState icon={<ClipboardList />} title="No applications tracked yet">
          Open a job and press <b>Track this job</b>, or write an application in the <Link href="/writer" className="font-bold text-cyan-ink">writer</Link>: saving it adds the job here. Your best jobs are in <Link href="/matches" className="font-bold text-cyan-ink">Best Matches</Link>.
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState icon={<ClipboardList />} title="Nothing matches these filters"><Link href="/applications" className="font-bold text-cyan-ink">Clear the filters</Link></EmptyState>
      ) : view === "board" ? (
        <div className="-mx-4 overflow-x-auto px-4 pb-2" data-testid="board">
          <div className="grid min-w-[1080px] grid-cols-6 gap-3">
            {BOARD_COLUMNS.map((col) => {
              const items = rows.filter((r) => col.statuses.includes(r.status));
              return (
                <section key={col.key} className="space-y-2 rounded-2xl bg-grey/60 p-2" aria-label={col.label}>
                  <h2 className="px-1 text-sm">{col.label} <span className="text-muted-foreground">({items.length})</span></h2>
                  {items.map(card)}
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <ul className="space-y-2">{rows.map((r) => <li key={r.id}>{card(r)}</li>)}</ul>
      )}
    </div>
  );
}
