import { RefreshJobsButton } from "./refresh-jobs-button";
import { requireUser } from "@/lib/data";
import { timeAgo } from "@/lib/format";

/** The Refresh jobs button, with the time of the last search that finished. */
export async function RefreshJobs() {
  const { db } = await requireUser();
  const { data } = await db
    .from("monitoring_runs")
    .select("completed_at")
    .in("status", ["succeeded", "partial"])
    .order("completed_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return <RefreshJobsButton lastSearched={timeAgo(data?.completed_at as string | null | undefined)} />;
}
