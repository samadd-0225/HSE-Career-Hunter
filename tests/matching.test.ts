import { describe, expect, it } from "vitest";
import { classify, scoreJob } from "@/lib/matching/engine";
import { extractJobRequirements } from "@/lib/matching/requirements";
import { candidate, POST_MULTI_ROLE, POST_WIND_KSA } from "./fixtures";

describe("classify", () => {
  it("uses the brief's thresholds", () => {
    expect(classify(85)).toBe("strong");
    expect(classify(84)).toBe("good");
    expect(classify(70)).toBe("good");
    expect(classify(69)).toBe("possible");
    expect(classify(55)).toBe("possible");
    expect(classify(54)).toBe("low");
  });
});

describe("extractJobRequirements", () => {
  it("extracts degree, certification and experience", () => {
    const r = extractJobRequirements("HSE Engineer", POST_WIND_KSA);
    expect(r.minExperienceYears).toBe(3);
    expect(r.degree?.level).toBe("bachelor");
    expect(r.degree?.fields).toContain("engineering");
    const nebosh = r.certifications.find((c) => c.id === "nebosh_igc");
    expect(nebosh?.strength).toBe("required");
    expect(r.skillIds).toEqual(expect.arrayContaining(["ptw", "hot_work", "confined_space", "inspections", "audits", "toolbox", "incident", "ifc"]));
  });

  it("detects nationality restrictions", () => {
    const r = extractJobRequirements("Environmental Officer", POST_MULTI_ROLE);
    expect(r.restrictions.some((x) => x.kind === "nationality" && x.targets.includes("Qatar"))).toBe(true);
  });
});

describe("scoreJob", () => {
  it("scores a well-matched wind HSE role at 70+ without assuming experience years", () => {
    const m = scoreJob({ title: "HSE Engineer", description: POST_WIND_KSA, company: "Desert Wind Power Co.", country: "Saudi Arabia" }, candidate);
    expect(m.score).toBeGreaterThanOrEqual(70);
    expect(m.breakdown.reduce((s, b) => s + b.max, 0)).toBe(100);
    // Years are not in the starter profile, so experience must be "unverified", not met
    const exp = m.mandatory.find((x) => x.kind === "experience");
    expect(exp?.status).toBe("unverified");
    expect(m.eligibility).toBe("needs_verification");
    expect(m.mandatory.find((x) => x.kind === "certification")?.status).toBe("met");
    expect(m.mandatory.find((x) => x.kind === "degree")?.status).toBe("met");
    expect(m.matchedSkills).toEqual(expect.arrayContaining(["Permit-to-work", "Hot work"]));
    expect(m.suggestedCv).toBe("international_hse");
  });

  it("caps the score below 70 when a mandatory requirement is not met", () => {
    const desc = "Environmental Officer for a wind farm in Riyadh. NEBOSH Diploma is mandatory. Environmental monitoring, biodiversity, ISO 14001 audits.";
    const m = scoreJob({ title: "Environmental Officer", description: desc, country: "Saudi Arabia" }, candidate);
    expect(m.mandatory.find((x) => x.kind === "certification")?.status).toBe("not_met");
    expect(m.score).toBeLessThanOrEqual(69);
    expect(m.eligibility).toBe("not_eligible");
  });

  it("marks a nationality restriction as unverified when nationality isn't in the profile", () => {
    const m = scoreJob({ title: "Environmental Officer", description: POST_MULTI_ROLE, country: "Qatar" }, candidate);
    expect(m.mandatory.find((x) => x.kind === "nationality")?.status).toBe("unverified");
  });

  it("marks a nationality restriction as not met when the profile nationality differs", () => {
    const m = scoreJob({ title: "Environmental Officer", description: POST_MULTI_ROLE, country: "Qatar" }, { ...candidate, nationality: "Pakistan" });
    expect(m.mandatory.find((x) => x.kind === "nationality")?.status).toBe("not_met");
    expect(m.score).toBeLessThanOrEqual(69);
  });

  it("gives a non-HSE role a low score", () => {
    const m = scoreJob({ title: "Senior Accountant", description: "Prepare financial statements, IFRS reporting, 5 years experience in audit firms. Dubai.", country: "United Arab Emirates" }, candidate);
    expect(m.score).toBeLessThan(55);
    expect(m.classification).toBe("low");
  });

  it("is deterministic", () => {
    const a = scoreJob({ title: "HSE Engineer", description: POST_WIND_KSA, country: "Saudi Arabia" }, candidate);
    const b = scoreJob({ title: "HSE Engineer", description: POST_WIND_KSA, country: "Saudi Arabia" }, candidate);
    expect(a).toEqual(b);
  });
});
