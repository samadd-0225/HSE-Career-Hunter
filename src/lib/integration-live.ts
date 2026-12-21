/**
 * Upgrades integration statuses from "key set" to "working" (or "failing")
 * using what the user's own sources and runs actually did. Pure: callers pass
 * the rows they already loaded.
 */
import type { IntegrationStatus } from "./env";

export interface LiveSourceRow {
  provider_name: string;
  enabled?: boolean | null;
  last_success_at?: string | null;
  last_error?: string | null;
}

export interface LiveRunRow {
  trigger: string;
  status: string;
  started_at: string;
}

const DAY = 86_400_000;

function providerState(rows: LiveSourceRow[], now: number): { state: "connected" | "failing"; when: string } | null {
  const recent = rows
    .filter((r) => r.last_success_at && now - Date.parse(r.last_success_at) < 2 * DAY)
    .sort((a, b) => Date.parse(b.last_success_at!) - Date.parse(a.last_success_at!));
  if (recent.length) return { state: "connected", when: recent[0].last_success_at! };
  const failing = rows.find((r) => r.enabled !== false && r.last_error);
  return failing ? { state: "failing", when: failing.last_error! } : null;
}

export function applyLiveStatus(
  items: IntegrationStatus[],
  sources: LiveSourceRow[],
  runs: LiveRunRow[] = [],
  now: number = Date.now(),
): IntegrationStatus[] {
  return items.map((i) => {
    if (i.state !== "configured") return i;
    if (i.key === "jooble" || i.key === "adzuna") {
      const rows = sources.filter((s) => s.provider_name === i.key);
      const live = providerState(rows, now);
      if (!live) return i;
      if (live.state === "connected") {
        const n = rows.filter((r) => r.last_success_at && now - Date.parse(r.last_success_at) < 2 * DAY).length;
        return { ...i, state: "connected", detail: `${i.detail} Working: ${n} search${n === 1 ? "" : "es"} ran successfully in the last 2 days.` };
      }
      return { ...i, state: "failing", detail: `${i.detail} Last error: ${live.when}` };
    }
    if (i.key === "scheduler") {
      const lastScheduled = runs.filter((r) => r.trigger === "scheduled").sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))[0];
      if (lastScheduled && now - Date.parse(lastScheduled.started_at) < 2 * 3_600_000) {
        return { ...i, state: "connected", detail: "Running: the last automatic search started less than 2 hours ago. The Monitoring Centre shows each run." };
      }
    }
    return i;
  });
}
