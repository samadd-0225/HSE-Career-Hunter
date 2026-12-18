import Link from "next/link";
import { ExternalLink, Users } from "lucide-react";
import { PageHeader, EmptyState, PhaseNotice } from "@/components/shared/page-header";
import { requireUser } from "@/lib/data";
import { formatDate, safeHref } from "@/lib/format";

export const metadata = { title: "Recruiters" };

export default async function RecruitersPage() {
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("recruiter_contacts")
    .select("id, recruiter_name, company, email, phone, profile_url, source_url, source_description, verification_status, created_at, job_id, jobs(title)")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as { id: string; recruiter_name: string | null; company: string | null; email: string | null; phone: string | null; profile_url: string | null; source_url: string | null; source_description: string; verification_status: string; created_at: string; job_id: string | null; jobs: { title: string } | null }[];
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Recruiters" title="Recruiter and employer contacts" description="Only contact details that were published in a vacancy, each with its source. Personal emails and phone numbers are never guessed." />
      {rows.length === 0 ? (
        <EmptyState icon={<Users />} title="No contacts yet">Contacts appear when a saved vacancy (for example a LinkedIn post) includes an email, phone number or poster name. Add posts in <Link className="font-bold text-cyan-ink" href="/discover">Discover Jobs</Link>.</EmptyState>
      ) : (
        <div className="glass overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr><th className="p-3">Contact</th><th className="p-3">Company</th><th className="p-3">Email / phone</th><th className="p-3">For job</th><th className="p-3">Source</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-0 align-top">
                  <td className="p-3 font-bold text-navy-deep">
                    {r.recruiter_name ?? <span className="font-normal text-muted-foreground">Name not given</span>}
                    {safeHref(r.profile_url) && <a href={safeHref(r.profile_url)!} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 flex items-center gap-1 text-xs font-bold text-cyan-ink"><ExternalLink className="size-3" />Profile</a>}
                  </td>
                  <td className="p-3">{r.company ?? "—"}</td>
                  <td className="p-3">{r.email && <div>{r.email}</div>}{r.phone && <div>{r.phone}</div>}</td>
                  <td className="p-3">{r.job_id ? <Link className="font-bold text-cyan-ink hover:underline" href={`/jobs/${r.job_id}`}>{r.jobs?.title ?? "Open job"}</Link> : "—"}</td>
                  <td className="p-3 text-xs text-muted-foreground">{r.source_description}<br />{r.verification_status === "from_job_advert" ? "From the advert" : r.verification_status} · {formatDate(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <PhaseNotice phase={5}>Checking official employer recruitment pages and recording verified recruiter details with dates comes in Phase 5.</PhaseNotice>
    </div>
  );
}
