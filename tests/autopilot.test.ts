import { describe, expect, it } from "vitest";
import { autoSources, cvSearchKeywords, CURATED_BOARDS } from "@/lib/autopilot/plan";
import { isAllowedEmail } from "@/lib/owner";
import { WorkableProvider } from "@/lib/sources/providers/workable";
import { sourceConfigSchema } from "@/lib/sources/registry";

const base = { current_position: null, headline: null, experience: [], skills: [], experience_areas: [], total_experience_years: null };

describe("cvSearchKeywords", () => {
  it("starts with the CV's own titles, then related titles at the same level", () => {
    const k = cvSearchKeywords({
      ...base,
      current_position: "EHS Engineer",
      headline: "EHS Engineer | Environmental, Health & Safety Professional",
      experience: [{ title: "Technical Content Writer (Freelance)", organisation: null, start: "Feb 2024", end: "Mar 2025", summary: null }],
      skills: ["Biodiversity monitoring", "IFC Performance Standards / E&S documentation"],
      total_experience_years: 1.5,
    });
    expect(k[0]).toBe("EHS Engineer");
    expect(k).toEqual(expect.arrayContaining(["HSE Engineer", "HSE Officer", "Environmental Engineer", "E&S Specialist"]));
    expect(k).not.toContain("Technical Content Writer");
    expect(k.filter((x) => /manager/i.test(x))).toEqual(["Assistant HSE Manager"]); // no full manager titles
    expect(new Set(k.map((x) => x.toLowerCase())).size).toBe(k.length);
  });
  it("adds manager titles only with 6+ years", () => {
    expect(cvSearchKeywords({ ...base, current_position: "HSE Officer", total_experience_years: 8 })).toContain("HSE Manager");
  });
  it("falls back to HSE titles with an empty profile", () => {
    expect(cvSearchKeywords(base)).toContain("HSE Officer");
  });
});

describe("autoSources", () => {
  const prefs = ["Saudi Arabia", "United Arab Emirates", "Qatar", "Pakistan", "United Kingdom", "Australia"];
  it("uses Jooble only for preferred countries and explains the missing keys", () => {
    const p = autoSources(prefs, { joobleRegions: ["us"], adzunaConfigured: false, adzunaCountries: { gb: "United Kingdom" } });
    expect(p.sources.find((s) => s.provider === "jooble")).toBeUndefined();
    expect(p.notes[0]).toMatch(/sa\.jooble\.org/);
    const q = autoSources(prefs, { joobleRegions: ["ae", "us"], adzunaConfigured: false, adzunaCountries: {} });
    expect(q.sources.filter((s) => s.provider === "jooble")).toEqual([{ provider: "jooble", region: "ae" }, { provider: "jooble", region: "ae", location: "Qatar" }]);
  });
  it("picks the two best-ranked Adzuna countries and the curated Gulf boards", () => {
    const p = autoSources(prefs, { joobleRegions: [], adzunaConfigured: true, adzunaCountries: { gb: "United Kingdom", au: "Australia" } });
    expect(p.sources.filter((s) => s.provider === "adzuna")).toEqual([{ provider: "adzuna", country: "gb" }, { provider: "adzuna", country: "au" }]);
    expect(p.sources.filter((s) => s.provider === "workable" || s.provider === "recruitee").length).toBe(CURATED_BOARDS.length);
  });
  it("every curated board passes source validation", () => {
    for (const b of CURATED_BOARDS) expect(sourceConfigSchema.safeParse(b.config).success).toBe(true);
  });
});

describe("owner lock", () => {
  it("allows only the configured owner emails", () => {
    expect(isAllowedEmail("Owner@Example.test", ["owner@example.test"], null)).toBe(true);
    expect(isAllowedEmail("other@example.test", ["owner@example.test"], null)).toBe(false);
  });
  it("without a list, the first account is the owner", () => {
    expect(isAllowedEmail("first@example.test", [], null)).toBe(true);
    expect(isAllowedEmail("first@example.test", [], "first@example.test")).toBe(true);
    expect(isAllowedEmail("second@example.test", [], "first@example.test")).toBe(false);
  });
});

describe("Workable", () => {
  it("normalises a job from the public widget", () => {
    const p = new WorkableProvider("examplepmc", "Example PMC");
    const j = p.normaliseJob({
      title: "HSE Officer",
      shortcode: "ABC123",
      employment_type: "Full-time",
      url: "https://apply.workable.com/j/ABC123",
      published_on: "2026-12-01",
      country: "Saudi Arabia",
      city: "Riyadh",
      locations: [{ country: "Saudi Arabia", countryCode: "SA", city: "Riyadh", region: "Riyadh Province" }],
      description: "<p>NEBOSH IGC required</p>",
    });
    expect(j).toMatchObject({ title: "HSE Officer", company: "Example PMC", country: "Saudi Arabia", city: "Riyadh", jobUrl: "https://apply.workable.com/j/ABC123", sourceJobId: "examplepmc:ABC123", employmentType: "Full-time" });
    expect(j?.description).toContain("NEBOSH IGC required");
    expect(p.normaliseJob({ title: "No link", shortcode: "X" })).toBeNull();
  });
});
