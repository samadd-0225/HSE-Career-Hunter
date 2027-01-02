"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { runSearchNow } from "@/app/actions/sources";

/** Searches every source now, then shows the updated list. */
export function RefreshJobsButton({ lastSearched }: { lastSearched: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const refresh = () =>
    start(async () => {
      try {
        const res = await runSearchNow();
        if (!res.ok) toast.error(res.error);
        else if (res.summary.status === "failed") toast.error("No job site could be searched just now. Please try again in a few minutes.");
        // Nothing was searched, e.g. an automatic search is already running.
        else if (res.summary.status === "skipped") toast.info(res.summary.message);
        else if (res.summary.newJobs > 0)
          toast.success(res.summary.message, {
            duration: 15000,
            ...(res.summary.newAboveMinimum > 0 ? { action: { label: "Show newest", onClick: () => router.push("/matches?sort=newest") } } : {}),
          });
        else toast.success("Search finished. No new jobs since the last search.");
      } catch {
        toast.error("The connection was lost before the search finished. Reload this page in a few minutes to see any new jobs.");
      }
      router.refresh();
    });
  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <Button disabled={pending} onClick={refresh}>
        {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
        {pending ? "Searching…" : "Refresh jobs"}
      </Button>
      <p className="text-xs text-muted-foreground" aria-live="polite">{pending ? "This takes 2 to 4 minutes. Keep this page open." : `Last searched: ${lastSearched}`}</p>
    </div>
  );
}
