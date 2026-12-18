import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, History, Mail, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DetailsForm, StatusControl } from "@/components/applications/tracking-controls";
import { requireUser } from "@/lib/data";
import { formatDate, formatDateTime, safeHref } from "@/lib/format";
import { STATUS_LABEL, isStatus, type AppStatus } from "@/lib/tracking/statuses";

export const metadata = { title: "Application" };

const EVENT_TEXT: Record<string, string> = {
  created: "Added to the tracker",
  status_changed: "Status changed",
  follow_up_set: "Follow-up date",
  notes_updated: "Notes edited",
  outcome_updated: "Outcome recorded",
  gmail_draft_created: "Gmail draft created",
};
const statusName = (s: unknown) => (isStatus(s) ? STATUS_LABEL[s] : String(s ?? ""));

export default async function ApplicationPage({ params }: PageProps<"/applications/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { db } = await requireUser();
  const { data: app } = await db.from("applications").select("*, jobs(id, title, company, location, country, job_url, deadline_at)").eq("id", id).maybeSingle();
  if (!app) notFound();
  const job = app.jobs as { id: string; title: string; company: string | null; location: string | null; country: string | null; job_url: string | null; deadline_at: string | null } | null;
  const [{ data: events }, { data: contacts }, { data: drafts }, { data: cv }] = await Promise.all([
    db.from("application_events").select("id, event_type, from_status, to_status, detail, created_at").eq("application_id", id).order("created_at", { ascending: false }).limit(100),
    db.from("recruiter_contacts").select("id, recruiter_name, email, phone, company").eq("job_id", app.job_id as string),
    db.from("email_drafts").select("id, gmail_draft_id, recipient, draft_status, created_at").eq("application_id", id).order("created_at", { ascending: false }),
    app.selected_cv_id ? db.from("candidate_documents").select("version_label, file_name").eq("id", app.selected_cv_id as string).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const href = safeHref(job?.job_url);
  const liveDraft = (drafts ?? []).find((d) => d.draft_status === "created");
  const fact = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-3 border-b border-border py-2 text-sm last:border-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-semibold text-navy-deep">{value}</dd>
    </div>
  );

  return (
    <div className="space-y-6">
      <Link href="/applications" className="inline-flex items-center gap-1 text-sm font-bold text-cyan-ink hover:underline"><ArrowLeft className="size-4" />All applications</Link>
      <PageHeader
        eyebrow={`Application · ${STATUS_LABEL[app.status as AppStatus]}`}
        title={job?.title ?? "Job removed"}
        description={<>{job?.company ?? "Company not stated"}{job?.location ? ` · ${job.location}` : job?.country ? ` · ${job.country}` : ""}</>}
        actions={
          <div className="flex flex-wrap gap-2">
            {job && <Button asChild variant="outline"><Link href={`/writer/${job.id}`}><PenLine />Application text</Link></Button>}
            {href && <Button asChild variant="outline"><a href={href} target="_blank" rel="noopener noreferrer nofollow"><ExternalLink />Open job</a></Button>}
          </div>
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px] [&>*]:min-w-0">
        <div className="space-y-6">
          <section className="glass space-y-3 p-6">
            <h2 className="text-lg">Notes, follow-up and outcome</h2>
            <DetailsForm
              appId={id}
              initial={{
                notes: (app.notes as string | null) ?? "",
                outcome: (app.outcome as string | null) ?? "",
                followUpAt: app.follow_up_at ? (app.follow_up_at as string).slice(0, 10) : null,
                recruiterContactId: (app.recruiter_contact_id as string | null) ?? null,
              }}
              contacts={(contacts ?? []).map((c) => ({ id: c.id as string, label: [c.recruiter_name, c.email, c.phone].filter(Boolean).join(" · ") || "Contact" }))}
            />
          </section>
          <section className="glass space-y-3 p-6">
            <h2 className="flex items-center gap-2 text-lg"><History className="size-5 text-cyan-ink" />History</h2>
            {(events ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No history yet.</p>
            ) : (
              <ol className="space-y-2 text-sm" data-testid="history">
                {(events ?? []).map((e) => (
                  <li key={e.id as string} className="flex flex-wrap justify-between gap-2 border-b border-border pb-2 last:border-0">
                    <span>
                      <b className="text-navy-deep">{EVENT_TEXT[e.event_type as string] ?? (e.event_type as string)}</b>
                      {e.event_type === "status_changed" && <> : {statusName(e.from_status)} → {statusName(e.to_status)}</>}
                      {e.event_type === "created" && e.to_status ? <> as {statusName(e.to_status)}</> : null}
                      {e.detail ? <span className="text-muted-foreground"> · {e.detail as string}</span> : null}
                    </span>
                    <time className="text-xs text-muted-foreground">{formatDateTime(e.created_at as string)}</time>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
        <div className="space-y-6">
          <section className="glass space-y-3 p-6">
            <h2 className="text-lg">Status</h2>
            <StatusControl appId={id} status={app.status as AppStatus} />
          </section>
          <section className="glass p-6">
            <h2 className="mb-2 text-lg">Record</h2>
            <dl>
              {fact("Position", job?.title ?? "–")}
              {fact("Company", job?.company ?? "Not stated")}
              {fact("Applied on", app.applied_at ? formatDate(app.applied_at as string) : "Not applied yet")}
              {fact("Closing date", job?.deadline_at ? formatDate(job.deadline_at) : "Not stated")}
              {fact("CV version", cv ? ((cv.version_label as string) || (cv.file_name as string)) : "Not chosen")}
              {fact("Cover letter", app.cover_letter ? "Saved" : "Not written")}
              {fact("Gmail draft", liveDraft ? <span className="inline-flex items-center gap-1"><Mail className="size-3.5" />{liveDraft.gmail_draft_id as string}</span> : "None")}
              {fact("Follow-up", app.follow_up_at ? formatDate(app.follow_up_at as string) : "Not set")}
              {fact("Added", formatDate(app.created_at as string))}
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
