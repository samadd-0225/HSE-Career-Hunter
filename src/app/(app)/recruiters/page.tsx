import Link from "next/link";
import { Building2, ExternalLink, Users } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/shared/page-header";
import { CopyButton } from "@/components/jobs/job-detail-client";
import { requireUser } from "@/lib/data";
import { formatDate, safeHref } from "@/lib/format";
import { scanAdverts } from "@/lib/recruiters/discover";

export const metadata = { title: "Recruiters" };

type Row = {
  id: string;
  recruiter_name: string | null;
  designation: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
  profile_url: string | null;
  source_url: string | null;
  source_description: string;
  verification_status: string;
  verified_at: string | null;
  contact_kind: string;
  created_at: string;
  job_id: string | null;
  jobs: { title: string; employer_careers_url: string | null } | null;
};

const STATUS_LABEL: Record<string, string> = {
  from_job_advert: "Stated in the advert",
  verified: "Verified on the employer's page",
  unverified: "Not verified",
  invalid: "Marked invalid",
};

export default async function RecruitersPage() {
  const { db, user } = await requireUser();
  // Adverts saved before contact scanning existed are scanned on first view.
  await scanAdverts(db, user.id);
  const [{ data, error }, { count: jobCount }] = await Promise.all([
    db
      .from("recruiter_contacts")
      .select("id, recruiter_name, designation, company, email, phone, profile_url, source_url, source_description, verification_status, verified_at, contact_kind, created_at, job_id, jobs(title, employer_careers_url)")
      .order("created_at", { ascending: false })
      .limit(500),
    db.from("jobs").select("id", { count: "exact", head: true }),
  ]);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as Row[];
  const jobsWithContact = new Set(rows.map((r) => r.job_id).filter(Boolean)).size;
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Recruiters"
        title="Recruiter and employer contacts"
        description="Found automatically after every search: details stated in each advert, then recruitment addresses on the employer's own careers page. Each contact keeps its source. Personal emails and phone numbers are never guessed."
      />
      <p className="text-sm text-muted-foreground">
        {jobsWithContact} of {jobCount ?? 0} saved job{jobCount === 1 ? "" : "s"} have a public contact. For the rest, the recruiter contact is not publicly available; apply through the job link.
      </p>
      {rows.length === 0 ? (
        <EmptyState icon={<Users />} title="No public contacts yet">
          None of your saved adverts state a recruiter or email yet. New adverts are checked after every search. LinkedIn posts you paste in <Link className="font-bold text-cyan-ink" href="/discover">Discover Jobs</Link> often include one.
        </EmptyState>
      ) : (
        <div className="glass overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr><th className="p-3">Contact</th><th className="p-3">Company</th><th className="p-3">Email / phone</th><th className="p-3">For job</th><th className="p-3">Source</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-0 align-top">
                  <td className="p-3 font-bold text-navy-deep">
                    {r.recruiter_name ?? <span className="font-normal text-muted-foreground">{r.contact_kind === "employer_recruitment" ? "Employer recruitment" : "Name not given"}</span>}
                    {r.designation && <div className="text-xs font-normal text-muted-foreground">{r.designation}</div>}
                    {safeHref(r.profile_url) && <a href={safeHref(r.profile_url)!} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 flex items-center gap-1 text-xs font-bold text-cyan-ink"><ExternalLink className="size-3" />Open profile</a>}
                  </td>
                  <td className="p-3">
                    {r.company ?? "—"}
                    {safeHref(r.jobs?.employer_careers_url) && <a href={safeHref(r.jobs!.employer_careers_url)!} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 flex items-center gap-1 text-xs font-bold text-cyan-ink"><Building2 className="size-3" />Careers page</a>}
                  </td>
                  <td className="space-y-1.5 p-3">
                    {r.email && <div className="flex flex-wrap items-center gap-2">{r.email}<CopyButton text={r.email} label="Copy" what="Email" /></div>}
                    {r.phone && <div className="flex flex-wrap items-center gap-2">{r.phone}<CopyButton text={r.phone} label="Copy" what="Phone number" /></div>}
                    {!r.email && !r.phone && <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="p-3">{r.job_id ? <Link className="font-bold text-cyan-ink hover:underline" href={`/jobs/${r.job_id}`}>{r.jobs?.title ?? "Open job"}</Link> : "—"}</td>
                  <td className="p-3 text-xs text-muted-foreground">
                    {safeHref(r.source_url) ? <a className="underline" href={safeHref(r.source_url)!} target="_blank" rel="noopener noreferrer nofollow">{r.source_description}</a> : r.source_description}
                    <br />
                    {STATUS_LABEL[r.verification_status] ?? r.verification_status} · {formatDate(r.verified_at ?? r.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
