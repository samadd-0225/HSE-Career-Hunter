/** Indonesia, Malaysia, Singapore and assistant-manager jobs (synthetic fixtures only). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { autoSources, CURATED_SITES, cvSearchKeywords } from "@/lib/autopilot/plan";
import { hasExcludedTitle, regionBlock } from "@/lib/jobs/availability";
import { hseRole } from "@/lib/matching/role";
import { countryCoverage } from "@/lib/sources/coverage";
import { ManatalProvider } from "@/lib/sources/providers/manatal";
import { displayNameFor, sourceConfigSchema } from "@/lib/sources/registry";
import { countryCodeFromName, countryNameFromCode, detectCountryAndCity } from "@/lib/sources/text";

const NEW = ["Indonesia", "Malaysia", "Singapore"];
afterEach(() => vi.unstubAllGlobals());

describe("new countries", () => {
  it("are recognised by code, name and city", () => {
    for (const c of NEW) expect(countryNameFromCode(countryCodeFromName(c))).toBe(c);
    expect(detectCountryAndCity("South Jakarta, Jakarta")).toEqual({ country: "Indonesia", city: "Jakarta" });
    expect(detectCountryAndCity("Pasir Gudang, Johor").country).toBe("Malaysia");
    expect(detectCountryAndCity("Jurong Island, Singapore").country).toBe("Singapore");
  });
  it("get country-wide searches, employers and agencies", () => {
    const plan = autoSources(["Saudi Arabia", "Australia", ...NEW], { joobleRegions: [], adzunaConfigured: true, adzunaCountries: { au: "Australia", sg: "Singapore" } });
    expect(plan.sources.filter((s) => s.provider === "adzuna").map((s) => "country" in s && s.country)).toEqual(["au", "sg"]);
    const rows = plan.sources.map((c) => ({ provider_name: c.provider, display_name: displayNameFor(c), enabled: true, configuration: c as unknown as Record<string, unknown> }));
    for (const r of countryCoverage(NEW, rows)) {
      expect(r.level, r.country).toBe("good");
      expect(r.boards.length, r.country).toBeGreaterThan(3);
    }
  });
  it("every curated source is valid and has its own name", () => {
    for (const s of CURATED_SITES) expect(sourceConfigSchema.safeParse(s.config).success, s.evidence).toBe(true);
    const names = CURATED_SITES.map((s) => displayNameFor(s.config));
    expect(new Set(names).size).toBe(names.length);
  });
  it("hides jobs for local citizens only, not those that only prefer them", () => {
    const me = { nationality: "Pakistani", country: "Pakistan" };
    const job = (description: string, country: string) => regionBlock({ title: "HSE Officer", description, country }, me);
    expect(job("Open to Malaysian citizens only.", "Malaysia")).not.toBeNull();
    expect(job("Singaporeans only, due to MOM quota.", "Singapore")).not.toBeNull();
    expect(job("Candidate must be an Indonesian citizen (WNI).", "Indonesia")).not.toBeNull();
    expect(job("Malaysian citizens preferred.", "Malaysia")).toBeNull();
    expect(job("Work pass sponsorship for the right candidate.", "Singapore")).toBeNull();
  });
});

describe("assistant managers", () => {
  const hidden = ["HSE Manager", "EHS Manager", "Safety Manager", "Manager - HSE", "Manager, HSE"];
  it("are shown although manager titles are hidden", () => {
    for (const t of ["Assistant HSE Manager", "Assistant Manager - HSE", "Asst. Safety Manager", "Assistant EHS Manager / Manager | Senai"]) {
      expect(hasExcludedTitle(t, hidden), t).toBe(false);
      expect(hseRole(t, "").isHse, t).toBe(true);
    }
    for (const t of ["HSE Manager", "Manager - HSE", "Senior EHS Manager"]) expect(hasExcludedTitle(t, hidden), t).toBe(true);
    expect(hasExcludedTitle("Assistant HSE Manager", ["Assistant HSE Manager"])).toBe(true);
  });
  it("are searched for by name", () => {
    const k = cvSearchKeywords({ current_position: "EHS Engineer", headline: null, experience: [], skills: [], experience_areas: [], total_experience_years: 2 });
    expect(k.slice(0, 5)).toContain("Assistant HSE Manager");
  });
});

it("an agency's jobs in other countries are left out, jobs without a country are kept", async () => {
  const row = (id: number, position_name: string, location_display: string) => ({ id, hash: `ABC${id}XYZ`, position_name, location_display, description: "HSE work" });
  vi.stubGlobal("fetch", async (u: string | URL) =>
    String(u).includes("api.manatal.com")
      ? Response.json({ count: 3, results: [row(1, "HSE Officer", "Jakarta, Indonesia"), row(2, "HSE Officer", "Nairobi, Kenya"), row(3, "Safety Officer", "")] })
      : Response.json({ code: "CAREER_PAGE_NOT_FOUND" }, { status: 404 }),
  );
  const r = await new ManatalProvider("sample-agency", "Sample", NEW).searchJobs([{ keyword: "HSE Officer" }], { maxPages: 1, resultsPerPage: 20, maxDaysOld: 15 });
  expect(r.jobs.map((j) => j.country)).toEqual(["Indonesia", null]);
});
