"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Loader2, RefreshCw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CopyButton } from "@/components/jobs/job-detail-client";
import { regenerateApplication, saveApplicationDraft } from "@/app/actions/writer";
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
  slug,
}: {
  jobId: string;
  initial: ApplicationPack;
  saved: { coverLetter: string; emailSubject: string; emailBody: string; recruiterMessage: string; selectedCvId: string | null } | null;
  docs: Doc[];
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
