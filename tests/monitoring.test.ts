import { describe, expect, it } from "vitest";
import { isAuthorisedCron, isDue, minutesOverdue, slotStart } from "@/lib/monitoring/schedule";
import { queriesFor, scheduledQueriesPerRun } from "@/lib/sources/ingest";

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
  it("is due after the interval, allowing GitHub to start a little early or late", () => {
    const now = new Date("2026-12-18T11:07:00Z");
    expect(isDue(30, null, now)).toBe(true);
    expect(isDue(30, "2026-12-18T10:37:00Z", now)).toBe(true);
    expect(isDue(30, "2026-12-18T10:41:00Z", now)).toBe(true); // 26 min: within 5-min tolerance
    expect(isDue(30, "2026-12-18T10:50:00Z", now)).toBe(false);
    expect(isDue(120, "2026-12-18T10:07:00Z", now)).toBe(false);
    expect(isDue(120, "2026-12-18T09:07:00Z", now)).toBe(true);
  });
  it("reports a late scheduler only after interval + 30 minutes", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    expect(minutesOverdue("2026-12-18T11:30:00Z", 30, now)).toBeLessThan(0);
    expect(minutesOverdue("2026-12-18T10:30:00Z", 30, now)).toBeGreaterThan(0);
  });
});

describe("API budgets for scheduled runs", () => {
  it("keeps a day of 30-minute runs inside Jooble's 100 requests", () => {
    const perRun = scheduledQueriesPerRun("jooble", 30);
    expect(perRun).toBe(2);
    expect(perRun * 48).toBeLessThanOrEqual(100);
    expect(scheduledQueriesPerRun("jooble", 1440)).toBe(4);
  });
  it("never drops below one search per run", () => {
    expect(scheduledQueriesPerRun("adzuna", 30)).toBeGreaterThanOrEqual(1);
  });
  it("rotates through keywords with the scheduled budget", () => {
    const sets = [{ keywords: ["A", "B", "C", "D", "E"], countries: [], excluded_keywords: [] }];
    const cfg = { provider: "jooble" as const, region: "ae" };
    const seen = [0, 1, 2].flatMap((r) => queriesFor(cfg, sets, r, 2).queries.map((q) => q.keyword));
    expect(seen).toEqual(["A", "B", "C", "D", "E", "A"]);
  });
});
