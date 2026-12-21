"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckSquare, Square, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { markJobApplied, unmarkJobApplied } from "@/app/actions/applications";

/** Today's date where the owner is (not the server's), as YYYY-MM-DD. */
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The "I applied" tick: moves the job to the Applied list (today's date). */
export function AppliedToggle({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="w-full justify-start border-teal/40 text-teal-ink hover:bg-teal/10"
        disabled={pending || done}
        data-testid="mark-applied"
        aria-pressed={done}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await markJobApplied(jobId, localToday());
            if (!r.ok) return setError(r.error);
            setDone(true);
            router.refresh();
          })
        }
      >
        {done ? <CheckSquare /> : <Square />}
        {done ? "Applied" : pending ? "Saving…" : "I applied"}
      </Button>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </div>
  );
}

/** On the Applied list: puts a job back in the job lists. */
export function UndoAppliedButton({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={pending}
        data-testid="undo-applied"
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await unmarkJobApplied(jobId);
            if (!r.ok) return setError(r.error);
            router.refresh();
          })
        }
      >
        <Undo2 />
        {pending ? "Moving…" : "Not applied, move back"}
      </Button>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </div>
  );
}
