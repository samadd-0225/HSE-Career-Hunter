/** "I applied" status rules and the old-job removal cutoff. */
import { describe, expect, it } from "vitest";
import { isAppliedStatus, APPLIED_OR_LATER } from "@/lib/tracking/statuses";
import { REMOVE_AFTER_DAYS, removalCutoff } from "@/lib/jobs/cleanup";

describe("applied jobs leave the job lists", () => {
  it("counts applied and every later stage", () => {
    for (const s of ["applied", "interview", "assessment", "offer", "rejected", "withdrawn"]) expect(isAppliedStatus(s)).toBe(true);
    for (const s of ["discovered", "shortlisted", "draft_prepared", "awaiting_approval", "expired"]) expect(isAppliedStatus(s)).toBe(false);
    expect(APPLIED_OR_LATER).toContain("applied");
  });
});

describe("old postings", () => {
  it("are removed 30 days after posting, or later if the age limit is longer", () => {
    const now = Date.parse("2026-12-21T00:00:00Z");
    expect(REMOVE_AFTER_DAYS).toBe(30);
    expect(removalCutoff(15, now)).toBe("2026-11-21T00:00:00.000Z");
    expect(removalCutoff(45, now)).toBe("2026-11-06T00:00:00.000Z");
  });
});
