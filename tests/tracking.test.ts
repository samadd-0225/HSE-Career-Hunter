import { describe, expect, it } from "vitest";
import { checkStatusChange, followUpDue, isStatus, STATUSES, BOARD_COLUMNS } from "@/lib/tracking/statuses";

const now = new Date("2026-12-18T10:00:00Z");

describe("status changes", () => {
  it("needs confirmation to mark Applied", () => {
    const r = checkStatusChange("applied", { appliedAt: "2026-12-18", now });
    expect(r.ok).toBe(false);
  });
  it("needs a date to mark Applied", () => {
    expect(checkStatusChange("applied", { confirmApplied: true, appliedAt: null, now }).ok).toBe(false);
    expect(checkStatusChange("applied", { confirmApplied: true, appliedAt: "18/12/2026", now }).ok).toBe(false);
  });
  it("refuses a future application date", () => {
    expect(checkStatusChange("applied", { confirmApplied: true, appliedAt: "2026-12-25", now }).ok).toBe(false);
  });
  it("accepts a confirmed past date", () => {
    const r = checkStatusChange("applied", { confirmApplied: true, appliedAt: "2026-12-17", now });
    expect(r).toEqual({ ok: true, appliedAt: "2026-12-17T12:00:00.000Z" });
  });
  it("keeps the applied date on later stages", () => {
    expect(checkStatusChange("interview", { currentAppliedAt: "2026-12-17T12:00:00.000Z", now })).toEqual({ ok: true, appliedAt: "2026-12-17T12:00:00.000Z" });
  });
  it("knows every status and puts each on the board once", () => {
    expect(isStatus("applied")).toBe(true);
    expect(isStatus("sent")).toBe(false);
    const onBoard = BOARD_COLUMNS.flatMap((c) => c.statuses);
    expect([...onBoard].sort()).toEqual([...STATUSES].sort());
  });
  it("detects due follow-ups", () => {
    expect(followUpDue("2026-12-18T09:00:00Z", now)).toBe(true);
    expect(followUpDue("2026-12-19T09:00:00Z", now)).toBe(false);
    expect(followUpDue(null, now)).toBe(false);
  });
});
