"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { Download, ExternalLink, Loader2, Mail, RefreshCw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CopyButton } from "@/components/jobs/job-detail-client";
import { regenerateApplication, saveApplicationDraft } from "@/app/actions/writer";
import { createGmailDraft } from "@/app/actions/gmail";
import type { ApplicationPack } from "@/lib/application/writer";

interface Doc {
  id: string;
  label: string;
}

export function WriterEditor({
  jobId,
  initial,
  saved,
  docs,
  gmail,
  recipients,
  existingDraft,
  slug,
}: {
  jobId: string;
  initial: ApplicationPack;
  saved: { coverLetter: string; emailSubject: string; emailBody: string; recruiterMessage: string; selectedCvId: string | null } | null;
  docs: Doc[];
  gmail: { state: "not_configured" | "not_connected" | "connected" | "needs_reconnect"; email: string | null };
  recipients: string[];
  existingDraft: { createdAt: string; recipient: string | null; url: string } | null;
  slug: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [variant, setVariant] = useState(0);
  const [pack, setPack] = useState(initial);
  const [coverLetter, setCoverLetter] = useState(saved?.coverLetter ?? initial.coverLetter);
  const [emailSubject, setEmailSubject] = useState(saved?.emailSubject ?? initial.emailSubject);
  const [emailBody, setEmailBody] = useState(saved?.emailBody ?? initial.emailBody);
  const [recruiterMessage, setRecruiterMessage] = useState(saved?.recruiterMessage ?? initial.recruiterMessage);
  const [cvId, setCvId] = useState<string | null>(saved?.selectedCvId ?? initial.cv.documentId);
  const [recipient, setRecipient] = useState(recipients[0] ?? "");
  const [draftUrl, setDraftUrl] = useState<string | null>(existingDraft?.url ?? null);
  const [duplicate, setDuplicate] = useState(false);

  const makeDraft = (replaceExisting: boolean) =>
    start(async () => {
      const r = await createGmailDraft(jobId, { coverLetter, emailSubject, emailBody, recruiterMessage, selectedCvId: cvId, recipient: recipient.trim() || null, replaceExisting });
      if (r.ok) {
        toast.success(r.message);
        setDraftUrl(r.draftUrl);
        setDuplicate(false);
      } else {
        toast.error(r.error);
        if (r.existingDraftUrl) {
          setDraftUrl(r.existingDraftUrl);
          setDuplicate(true);
        }
      }
      router.refresh();
    });

  const regenerate = () =>
    start(async () => {
      const next = variant + 1;
      const r = await regenerateApplication(jobId, next);
      if (!r.ok) return void toast.error(r.error);
      setVariant(next);
      setPack(r.pack);
      setCoverLetter(r.pack.coverLetter);
      setEmailSubject(r.pack.emailSubject);
      setEmailBody(r.pack.emailBody);
      setRecruiterMessage(r.pack.recruiterMessage);
      toast.success("New wording generated. Save it if you want to keep it.");
    });

  const save = () =>
    start(async () => {
      const r = await saveApplicationDraft(jobId, { coverLetter, emailSubject, emailBody, recruiterMessage, selectedCvId: cvId });
      if (r.ok) toast.success(r.message ?? "Saved.");
      else toast.error(r.error);
      router.refresh();
    });

  const download = () => {
    const text = `Subject: ${emailSubject}\n\n${emailBody}\n\n----- Cover letter -----\n\n${coverLetter}\n\n----- LinkedIn message -----\n\n${recruiterMessage}\n`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    a.download = `application-${slug}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Button onClick={save} disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />}Save draft</Button>
        <Button variant="outline" onClick={regenerate} disabled={pending}><RefreshCw />Regenerate</Button>
        <Button variant="outline" onClick={download}><Download />Download all</Button>
      </div>

      {pack.cautions.length > 0 && (
        <ul className="space-y-1 rounded-2xl border border-yellow/40 bg-yellow/10 p-4 text-sm text-yellow-ink">
          {pack.cautions.map((c) => <li key={c}>{c}</li>)}
        </ul>
      )}

      <section className="glass space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg">CV to attach</h2>
        </div>
        {docs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{pack.cv.reason}</p>
        ) : (
          <>
            <select aria-label="CV to attach" className="h-10 w-full rounded-xl border border-border bg-white px-3 text-sm" value={cvId ?? ""} onChange={(e) => setCvId(e.target.value || null)}>
              {docs.map((d) => <option key={d.id} value={d.id}>{d.label}{d.id === pack.cv.documentId ? " (recommended)" : ""}</option>)}
            </select>
            <p className="text-xs text-muted-foreground">{pack.cv.reason}</p>
          </>
        )}
      </section>

      <section className="glass space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg">Application email</h2>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={emailSubject} label="Copy subject" what="Subject" />
            <CopyButton text={emailBody} label="Copy email" what="Email" />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="w-subject">Subject</Label>
          <Input id="w-subject" value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} maxLength={300} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="w-email">Email</Label>
          <Textarea id="w-email" value={emailBody} onChange={(e) => setEmailBody(e.target.value)} rows={14} />
        </div>
      </section>

      <section className="glass space-y-3 p-5" aria-labelledby="gmail-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="gmail-heading" className="flex items-center gap-2 text-lg"><Mail className="size-5 text-cyan-ink" />Gmail draft</h2>
          {gmail.email && <span className="text-xs text-muted-foreground">Connected as {gmail.email}</span>}
        </div>
        {gmail.state === "connected" ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="w-to">To</Label>
              <Input id="w-to" type="email" list="w-to-options" value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="Leave empty to add the address in Gmail" maxLength={254} />
              <datalist id="w-to-options">{recipients.map((r) => <option key={r} value={r} />)}</datalist>
              <p className="text-xs text-muted-foreground">{recipients.length ? "Filled from the advert or a verified recruiter contact." : "The advert has no public email address, so the draft has no recipient unless you type one."}</p>
            </div>
            {existingDraft && !duplicate && (
              <p className="text-sm text-muted-foreground">A draft was created on {new Date(existingDraft.createdAt).toLocaleString()}{existingDraft.recipient ? ` to ${existingDraft.recipient}` : ""}.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => makeDraft(false)} disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Mail />}Create Gmail draft</Button>
              {draftUrl && <Button asChild variant="outline"><a href={draftUrl} target="_blank" rel="noopener noreferrer"><ExternalLink />Open Gmail drafts</a></Button>}
              {(duplicate || existingDraft) && <Button variant="outline" onClick={() => makeDraft(true)} disabled={pending}>I deleted it, create a new one</Button>}
            </div>
            <p className="text-xs text-muted-foreground">Saves your edits, then creates one draft in your Gmail with the selected CV attached. The app never sends: you review it in Gmail and press Send.</p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {gmail.state === "not_configured" && "Gmail is not set up on the server yet. Use Copy or Download above for now."}
            {gmail.state === "not_connected" && <>Gmail is not connected. <Link className="font-bold text-cyan-ink hover:underline" href="/gmail">Connect Gmail</Link> to create drafts here, or use Copy or Download above.</>}
            {gmail.state === "needs_reconnect" && <>Google access expired. <Link className="font-bold text-cyan-ink hover:underline" href="/gmail">Connect Gmail again</Link>, or use Copy or Download above.</>}
          </p>
        )}
      </section>

      <section className="glass space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg">Cover letter</h2>
          <CopyButton text={coverLetter} label="Copy letter" what="Cover letter" />
        </div>
        <Textarea id="w-letter" aria-label="Cover letter" value={coverLetter} onChange={(e) => setCoverLetter(e.target.value)} rows={22} />
        {pack.evidence.length > 0 && <p className="text-xs text-muted-foreground">The bullet points are your CV&apos;s own wording, picked because they match this advert.</p>}
      </section>

      <section className="glass space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg">LinkedIn message to the recruiter</h2>
          <CopyButton text={recruiterMessage} label="Copy message" what="Message" />
        </div>
        <Textarea id="w-linkedin" aria-label="LinkedIn message" value={recruiterMessage} onChange={(e) => setRecruiterMessage(e.target.value)} rows={4} />
        <p className={`text-xs ${recruiterMessage.length > 300 ? "font-bold text-red-700" : "text-muted-foreground"}`}>{recruiterMessage.length}/300 characters (LinkedIn&apos;s limit for a connection note)</p>
      </section>
    </div>
  );
}
