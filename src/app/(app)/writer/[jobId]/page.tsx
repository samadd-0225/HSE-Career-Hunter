import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { ScoreRing } from "@/components/jobs/score";
import { WriterEditor } from "@/components/writer/writer-editor";
import { effectiveScore, requireUser, type JobRow, type MatchRow } from "@/lib/data";
import { safeHref } from "@/lib/format";
import { buildPack } from "@/app/actions/writer";
import { gmailDraftsUrl, gmailStatus } from "@/lib/gmail/client";
import { isPlainEmail } from "@/lib/gmail/mime";

export const metadata = { title: "Application Writer" };

export default async function WriterJobPage({ params }: PageProps<"/writer/[jobId]">) {
  const { jobId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) notFound();
  const { db, user } = await requireUser();
  const [{ data: job }, { data: match }, { data: app }, { data: docs }, built, gmail, { data: contacts }] = await Promise.all([
    db.from("jobs").select("*").eq("id", jobId).maybeSingle<JobRow>(),
    db.from("job_matches").select("*").eq("job_id", jobId).maybeSingle<MatchRow>(),
    db.from("applications").select("id, cover_letter, email_subject, email_body, recruiter_message, selected_cv_id, status").eq("job_id", jobId).maybeSingle(),
    db.from("candidate_documents").select("id, version_label, file_name, document_type").order("created_at", { ascending: false }),
    buildPack(jobId, 0),
    gmailStatus(db, user.id),
    db.from("recruiter_contacts").select("email").eq("job_id", jobId),
  ]);
  if (!job || !built.ok) notFound();
  const saved = app?.email_body
    ? {
        coverLetter: (app.cover_letter as string) ?? "",
        emailSubject: (app.email_subject as string) ?? "",
        emailBody: app.email_body as string,
        recruiterMessage: (app.recruiter_message as string) ?? "",
        selectedCvId: (app.selected_cv_id as string | null) ?? null,
      }
    : null;
  const recipients = [...new Set([job.application_email, ...(contacts ?? []).map((c) => c.email as string | null)]
    .filter((e): e is string => !!e && isPlainEmail(e.trim()))
    .map((e) => e.trim().toLowerCase()))];
  const { data: liveDraft } = app?.id
    ? await db.from("email_drafts").select("created_at, recipient").eq("application_id", app.id as string).eq("draft_status", "created").maybeSingle()
    : { data: null };
  const gmailEmail = gmail.state === "connected" || gmail.state === "needs_reconnect" ? gmail.email : null;
  const href = safeHref(job.job_url);
  return (
    <div className="space-y-6">
      <Link href="/writer" className="inline-flex items-center gap-1 text-sm font-bold text-cyan-ink hover:underline"><ArrowLeft className="size-4" />All applications to write</Link>
      <PageHeader
        eyebrow="Application writer"
        title={job.title}
        description={<>{job.company ?? "Company not stated"}{job.location ? ` · ${job.location}` : ""}. Written from your CV and this advert only. Edit anything, then save. Nothing is sent from here.{saved ? " Showing your saved draft." : ""}</>}
        actions={
          <div className="flex items-center gap-3">
            <ScoreRing score={effectiveScore(match ?? null)} size={54} />
            {href && <Button asChild variant="outline"><a href={href} target="_blank" rel="noopener noreferrer nofollow"><ExternalLink />Open job</a></Button>}
          </div>
        }
      />
      <WriterEditor
        jobId={job.id}
        initial={built.pack}
        saved={saved}
        docs={(docs ?? []).map((d) => ({ id: d.id as string, label: (d.version_label as string) || (d.file_name as string) }))}
        gmail={{ state: gmail.state, email: gmailEmail }}
        recipients={recipients}
        existingDraft={liveDraft ? { createdAt: liveDraft.created_at as string, recipient: (liveDraft.recipient as string | null) ?? null, url: gmailDraftsUrl(gmailEmail) } : null}
        slug={job.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase().slice(0, 60)}
      />
    </div>
  );
}
