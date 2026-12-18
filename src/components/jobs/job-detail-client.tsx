"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, Loader2, Save, Search, Trash2, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { deleteJob, saveMatchFeedback } from "@/app/actions/jobs";
import { checkEmployerContacts } from "@/app/actions/recruiters";

export function CopyButton({ text, label, what }: { text: string; label: string; what: string }) {
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => toast.success(`${what} copied`),
          () => toast.error("Couldn't copy. Select the text and copy it manually."),
        )
      }
    >
      <Copy />{label}
    </Button>
  );
}

export function DownloadEmailButton({ subject, body, fileName }: { subject: string; body: string; fileName: string }) {
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() => {
        const blob = new Blob([`Subject: ${subject}\n\n${body}\n`], { type: "text/plain;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(a.href);
      }}
    >
      <Download />Download .txt
    </Button>
  );
}

export function FeedbackForm({ jobId, manualScore, feedback }: { jobId: string; manualScore: number | null; feedback: string | null }) {
  const [score, setScore] = useState(manualScore?.toString() ?? "");
  const [note, setNote] = useState(feedback ?? "");
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const n = score.trim() === "" ? null : Number(score);
        if (n !== null && (!Number.isInteger(n) || n < 0 || n > 100)) return toast.error("Enter a whole number from 0 to 100, or leave it empty.");
        start(async () => {
          const res = await saveMatchFeedback(jobId, { manualScore: n, feedback: note });
          if (res.ok) toast.success(res.message ?? "Saved");
          else toast.error(res.error);
          router.refresh();
        });
      }}
    >
      <label className="block text-sm font-semibold">Your corrected score (optional)
        <Input type="number" min={0} max={100} value={score} onChange={(e) => setScore(e.target.value)} placeholder="Leave empty to use the calculated score" className="mt-1" />
      </label>
      <label className="block text-sm font-semibold">Notes on this score
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={3} placeholder="e.g. I have done this exact work on the Jhimpir projects" className="mt-1" />
      </label>
      <Button type="submit" size="sm" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />}Save feedback</Button>
    </form>
  );
}

export function DeleteJobButton({ jobId }: { jobId: string }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!confirming) return <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setConfirming(true)}><Trash2 />Remove job</Button>;
  return (
    <div className="flex items-center gap-2 text-sm">
      <span>Remove this job and its score?</span>
      <Button size="sm" variant="destructive" disabled={pending} onClick={() => start(async () => {
        const res = await deleteJob(jobId);
        if (!res.ok) return void toast.error(res.error);
        toast.success(res.message ?? "Removed");
        router.push("/opportunities");
      })}>{pending ? <Loader2 className="animate-spin" /> : <Trash2 />}Remove</Button>
      <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
    </div>
  );
}

export function CheckEmployerButton({ jobId }: { jobId: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await checkEmployerContacts(jobId);
          if (r.ok) toast.success(r.message ?? "Checked.");
          else toast.error(r.error);
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <Search />}Check employer careers page
    </Button>
  );
}
