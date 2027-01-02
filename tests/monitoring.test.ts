import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isAuthorisedCron, isDue, minutesOverdue, plannedTime, SLOT_MINUTES, slotStart } from "@/lib/monitoring/schedule";
import { API_QUERIES_PER_RUN, queriesFor } from "@/lib/sources/ingest";
import { quotaBucket, scheduledAllowance, sourceShare } from "@/lib/sources/pacing";

const SECRET = "s".repeat(40);

describe("cron authorisation", () => {
  it("accepts only the exact bearer secret", () => {
    expect(isAuthorisedCron(`Bearer ${SECRET}`, SECRET)).toBe(true);
    expect(isAuthorisedCron(`Bearer ${SECRET}x`, SECRET)).toBe(false);
    expect(isAuthorisedCron(SECRET, SECRET)).toBe(false);
    expect(isAuthorisedCron(null, SECRET)).toBe(false);
  });
  it("refuses everything when the secret is missing or short", () => {
    expect(isAuthorisedCron("Bearer short", "short")).toBe(false);
    expect(isAuthorisedCron("Bearer ", undefined)).toBe(false);
  });
});

describe("schedule slots", () => {
  it("rounds down to the 30-minute UTC slot", () => {
    expect(slotStart(new Date("2026-12-18T10:37:12Z")).toISOString()).toBe("2026-12-18T10:30:00.000Z");
    expect(slotStart(new Date("2026-12-18T10:07:00Z")).toISOString()).toBe("2026-12-18T10:00:00.000Z");
  });
  it("is due once the interval's slots have passed, however late the last run started", () => {
    const now = new Date("2026-12-18T11:01:00Z");
    expect(isDue(30, null, now)).toBe(true);
    expect(isDue(30, "2026-12-18T10:30:00Z", now)).toBe(true);
    expect(isDue(30, "2026-12-18T10:44:00Z", now)).toBe(true); // started 14 min late, 17 min ago
    expect(isDue(30, "2026-12-18T11:00:00Z", now)).toBe(false); // the other timer already ran this slot
    expect(isDue(30, "2026-12-18T11:30:00Z", now)).toBe(false); // an older run arriving after a newer one
    expect(isDue(60, "2026-12-18T10:30:00Z", now)).toBe(false);
    expect(isDue(120, "2026-12-18T09:14:00Z", now)).toBe(true);
  });
  it("uses the planned time the timer sends, unless it is missing, wrong or old", () => {
    const now = new Date("2026-12-18T11:14:30Z");
    expect(plannedTime("2026-12-18T11:00:00.000Z", now).toISOString()).toBe("2026-12-18T11:00:00.000Z");
    // Started after the next slot began: still counts for the slot it was planned for.
    expect(slotStart(plannedTime("2026-12-18T10:59:59Z", now)).toISOString()).toBe("2026-12-18T10:30:00.000Z");
    for (const bad of [null, "", "soon", "2026-12-18T11:30:00Z", "2026-12-18T08:00:00Z"]) expect(plannedTime(bad, now)).toBe(now);
  });
  it("has a Vercel schedule for every 30-minute slot, calling the collection route", () => {
    const { schedules } = JSON.parse(readFileSync("vercel.json", "utf8"));
    expect(schedules["job-monitoring"]).toEqual({ schedule: `*/${SLOT_MINUTES} * * * *`, path: "/api/cron/collect", requestMethod: "POST" });
  });
  it("reports a late scheduler only after interval + 30 minutes", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    expect(minutesOverdue("2026-12-18T11:30:00Z", 30, now)).toBeLessThan(0);
    expect(minutesOverdue("2026-12-18T10:30:00Z", 30, now)).toBeGreaterThan(0);
  });
});

describe("API budgets for scheduled runs", () => {
  /** A day of runs on one key shared by several sources, at the given gap between runs. */
  function day(limit: number, sources: number, gap: number, used = 0) {
    const order = Array.from({ length: sources }, (_, id) => id);
    const searches = Array<number>(sources).fill(0);
    let last = 0;
    for (let m = 0; m < 1440; m += gap) {
      const now = new Date(Date.UTC(2026, 11, 28, 0, m));
      let left = sources;
      const done: number[] = [];
      for (const id of order) {
        const n = sourceShare(scheduledAllowance(limit, used, gap, now), left--, API_QUERIES_PER_RUN);
        if (!n) continue;
        used += n;
        searches[id] += n;
        last = m;
        done.push(id);
      }
      order.push(...done.map((id) => order.splice(order.indexOf(id), 1)[0]));
    }
    return { used, searches, last };
  }
  it.each([30, 60])("five sources on one key last all day and share it fairly (every %i minutes)", (gap) => {
    const r = day(100, 5, gap);
    expect(r.used).toBe(100);
    expect(r.last).toBeGreaterThanOrEqual(1440 - gap);
    expect(Math.max(...r.searches) - Math.min(...r.searches)).toBeLessThanOrEqual(5);
  });
  it("a small daily cap is spread too", () => {
    const r = day(10, 1, 30);
    expect(r.used).toBe(10);
    expect(r.last).toBeGreaterThan(1300);
  });
  it("waits after a manual search used more than the day's share", () => {
    expect(scheduledAllowance(100, 60, 30, new Date("2026-12-28T06:00:00Z"))).toBe(0);
    expect(scheduledAllowance(100, 100, 30, new Date("2026-12-28T23:50:00Z"))).toBe(0);
  });
  it("sources on the same key share one bucket", () => {
    expect(quotaBucket({ provider: "jooble", region: "ae", location: "Qatar" })).toBe(quotaBucket({ provider: "jooble", region: "ae" }));
    expect(quotaBucket({ provider: "adzuna", country: "au" })).toBe("adzuna");
    expect(quotaBucket({ provider: "workable_search", country: "sa" })).toBeNull();
  });
  it("continues from the title where the last search stopped", () => {
    const sets = [{ keywords: ["A", "B", "C", "D", "E"], countries: [], excluded_keywords: [] }];
    const cfg = { provider: "jooble" as const, region: "ae" };
    const seen = [0, 2, 4].flatMap((start) => queriesFor(cfg, sets, start, 2).queries.map((q) => q.keyword));
    expect(seen).toEqual(["A", "B", "C", "D", "E", "A"]);
  });
});
