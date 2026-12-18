import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { PageHeader, EmptyState, PhaseNotice } from "@/components/shared/page-header";
import { requireUser } from "@/lib/data";
import { formatDate } from "@/lib/format";

export const metadata = { title: "My Applications" };

const STATUSES = ["discovered", "under_review", "shortlisted", "draft_prepared", "awaiting_approval", "applied", "interview", "assessment", "rejected", "offer", "withdrawn", "expired"];
const label = (s: string) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export default async function ApplicationsPage() {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("applications").select("id, status, applied_at, follow_up_at, created_at, job_id, jobs(title, company)").order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as { id: string; status: string; applied_at: string | null; follow_up_at: string | null; created_at: string; job_id: string; jobs: { title: string; company: string | null } | null }[];
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="My applications" title="Application tracker" description="A job is only marked Applied when you confirm you submitted it." />
      <div className="flex flex-wrap gap-2">
        {STATUSES.map((s) => <span key={s} className="pill-grey">{label(s)}: {rows.filter((r) => r.status === s).length}</span>)}
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={<ClipboardList />} title="No applications tracked yet">The pipeline, status changes, follow-up dates and history are built in Phase 8. Your saved jobs are in <Link href="/opportunities" className="font-bold text-cyan-ink">All Opportunities</Link>.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id} className="glass flex items-center justify-between p-4 text-sm">
              <Link href={`/jobs/${r.job_id}`} className="font-bold text-navy-deep hover:underline">{r.jobs?.title} · {r.jobs?.company ?? "Company not stated"}</Link>
              <span className="pill-cyan">{label(r.status)}{r.applied_at ? ` · ${formatDate(r.applied_at)}` : ""}</span>
            </li>
          ))}
        </ul>
      )}
      <PhaseNotice phase={8}>Pipeline board, notes, follow-up reminders and notifications arrive in Phase 8.</PhaseNotice>
    </div>
  );
}
