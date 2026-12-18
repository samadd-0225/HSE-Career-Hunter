import { describe, expect, it } from "vitest";
import { buildApplicationEmail } from "@/lib/application/email";
import { scoreJob } from "@/lib/matching/engine";
import { DEFAULT_PORTFOLIO_URL } from "@/lib/profile";
import { candidate, POST_WIND_KSA, starterProfile } from "./fixtures";

describe("buildApplicationEmail", () => {
  const match = scoreJob({ title: "HSE Engineer", description: POST_WIND_KSA, country: "Saudi Arabia" }, candidate);

  it("always includes the portfolio link", () => {
    const e = buildApplicationEmail(starterProfile, { title: "HSE Engineer", company: "Desert Wind Power Co.", location: "Riyadh, Saudi Arabia", source: "LinkedIn post" }, match);
    expect(e.body).toContain(DEFAULT_PORTFOLIO_URL);
    expect(e.subject).toBe("Application for HSE Engineer – Desert Wind Power Co. – Abdul Samad");
    expect(e.body).toContain("NEBOSH International General Certificate (IGC)");
    expect(e.body).toContain("LinkedIn post");
  });

  it("falls back to the default portfolio link when the profile has none", () => {
    const e = buildApplicationEmail({ ...starterProfile, portfolio_url: null }, { title: "HSE Officer", company: null, location: null, source: "Jooble" }, match);
    expect(e.body).toContain(DEFAULT_PORTFOLIO_URL);
  });

  it("does not invent contact details or years of experience", () => {
    const e = buildApplicationEmail(starterProfile, { title: "HSE Engineer", company: null, location: null, source: "x" }, match);
    expect(e.body).not.toMatch(/\d+\s+years/);
    expect(e.body).not.toMatch(/\+\d{6,}/);
    expect(e.warnings).toContain("Your profile isn't verified yet. Check it before sending anything.");
  });
});

describe("acronyms in the email", () => {
  it("keeps acronyms like IFC in capitals", () => {
    const e = buildApplicationEmail(starterProfile, { title: "HSE Engineer", company: null, location: null, source: "x" }, { matchedSkills: ["IFC Performance Standards / E&S documentation", "Hot work"], suggestedCv: "hse_engineer" });
    expect(e.body).toContain("IFC Performance Standards");
    expect(e.body).toContain("hot work");
  });
});
