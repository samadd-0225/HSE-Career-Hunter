import { describe, expect, it } from "vitest";
import { countryCoverage } from "@/lib/sources/coverage";

const src = (provider_name: string, display_name: string, configuration: Record<string, unknown>, enabled = true) => ({ provider_name, display_name, configuration, enabled });

describe("country coverage", () => {
  it("shows which countries are really searched", () => {
    const rows = countryCoverage(["Saudi Arabia", "Pakistan", "Australia", "Qatar"], [
      src("jooble", "Jooble (AE)", { region: "ae" }),
      src("adzuna", "Adzuna (AU)", { country: "au" }),
      src("workable", "Workable: Jasara PMC", { account: "jasarapmc", company: "Jasara PMC" }),
      src("recruitee", "Recruitee: Hudson Manpower", { company_slug: "hudsonmanpower", company: "Hudson Manpower" }, false),
    ]);
    expect(rows[0]).toMatchObject({ country: "Saudi Arabia", level: "limited", boards: ["Jasara PMC"], joobleSite: "sa.jooble.org" });
    expect(rows[1]).toMatchObject({ country: "Pakistan", level: "none", joobleSite: "pk.jooble.org" });
    expect(rows[2]).toMatchObject({ country: "Australia", level: "good", searches: ["Adzuna (AU)"], joobleSite: null });
    expect(rows[3]).toMatchObject({ country: "Qatar", level: "none" }); // Hudson board is paused
  });
  it("counts a Jooble key for the country as a full search", () => {
    const [r] = countryCoverage(["United Arab Emirates"], [src("jooble", "Jooble (AE)", { region: "ae" })]);
    expect(r).toMatchObject({ level: "good", joobleSite: null });
  });
});
