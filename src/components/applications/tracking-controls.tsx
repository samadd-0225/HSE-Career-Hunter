"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ClipboardPlus, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { markAllNotificationsRead, markNotificationRead, trackJob, updateApplicationDetails, updateApplicationStatus } from "@/app/actions/applications";
import { STATUSES, STATUS_HINT, STATUS_LABEL, type AppStatus } from "@/lib/tracking/statuses";

const today = () => new Date().toISOString().slice(0, 10);

export function TrackJobButton({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await trackJob(jobId);
          if (!r.ok) return void toast.error(r.error);
          toast.success(r.message);
          router.push(`/applications/${r.id}`);
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <ClipboardPlus />}Track this job
    </Button>
  );
}

export function StatusControl({ appId, status }: { appId: string; status: AppStatus }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [next, setNext] = useState<AppStatus>(status);
  const [confirm, setConfirm] = useState(false);
  const [date, setDate] = useState(today());
  const save = () =>
    start(async () => {
      const r = await updateApplicationStatus(appId, { status: next, confirmApplied: confirm, appliedAt: next === "applied" ? date : null });
      if (r.ok) toast.success(r.message ?? "Saved.");
      else toast.error(r.error);
      setConfirm(false);
      router.refresh();
    });
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="app-status">Status</Label>
        <select id="app-status" className="h-10 w-full rounded-xl border border-border bg-white px-3 text-sm" value={next} onChange={(e) => setNext(e.target.value as AppStatus)}>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <p className="text-xs text-muted-foreground">{STATUS_HINT[next]}</p>
      </div>
      {next === "applied" && status !== "applied" && (
        <div className="space-y-2 rounded-2xl border border-yellow/40 bg-yellow/10 p-3">
          <div className="space-y-1.5">
            <Label htmlFor="applied-date">Date you applied</Label>
            <Input id="applied-date" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            I confirm I submitted this application myself.
          </label>
        </div>
      )}
      <Button onClick={save} disabled={pending || next === status || (next === "applied" && !confirm)}>
        {pending ? <Loader2 className="animate-spin" /> : <Save />}Update status
      </Button>
    </div>
  );
}

export function DetailsForm({
  appId,
  initial,
  contacts,
}: {
  appId: string;
  initial: { notes: string; outcome: string; followUpAt: string | null; recruiterContactId: string | null };
  contacts: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notes, setNotes] = useState(initial.notes);
  const [outcome, setOutcome] = useState(initial.outcome);
  const [followUp, setFollowUp] = useState(initial.followUpAt ?? "");
  const [contact, setContact] = useState(initial.recruiterContactId ?? "");
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await updateApplicationDetails(appId, { notes, outcome, followUpAt: followUp || null, recruiterContactId: contact || null });
          if (r.ok) toast.success(r.message ?? "Saved.");
          else toast.error(r.error);
          router.refresh();
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="follow-up">Follow-up date</Label>
          <Input id="follow-up" type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
          <p className="text-xs text-muted-foreground">You get a reminder on this date (once).</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contact">Recruiter contact</Label>
          <select id="contact" className="h-10 w-full rounded-xl border border-border bg-white px-3 text-sm" value={contact} onChange={(e) => setContact(e.target.value)}>
            <option value="">None</option>
            {contacts.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          {contacts.length === 0 && <p className="text-xs text-muted-foreground">No public contact was found for this job.</p>}
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="outcome">Outcome</Label>
        <Input id="outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)} maxLength={1000} placeholder="e.g. Interview on 5 Jan with the HSE Manager" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="notes">Notes</Label>
        <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={5} maxLength={5000} />
      </div>
      <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />}Save details</Button>
    </form>
  );
}

export function MarkReadButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await markNotificationRead(id); if (!r.ok) toast.error(r.error); router.refresh(); })}>
      Mark read
    </Button>
  );
}

export function MarkAllReadButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" disabled={pending} onClick={() => start(async () => { const r = await markAllNotificationsRead(); if (r.ok) toast.success(r.message ?? "Done."); else toast.error(r.error); router.refresh(); })}>
      Mark all as read
    </Button>
  );
}
