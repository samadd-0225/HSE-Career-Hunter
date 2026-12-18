import { describe, expect, it } from "vitest";
import { applyEmail, hasExcludedTitle, inExcludedCountry, nationalityCountry, nationalityLabel, regionBlock } from "@/lib/jobs/availability";

const me = { nationality: null, country: "Pakistan" };
const job = (description: string, country: string | null = "Saudi Arabia") => ({ title: "HSE Engineer", description, country });

describe("open to the owner's nationality/region", () => {
  it("uses the profile nationality, or the owner's country when it is empty", () => {
    expect(nationalityCountry("Pakistani")).toBe("Pakistan");
    expect(nationalityLabel("Pakistan")).toBe("Pakistani");
  });
  it("blocks other-nationality-only adverts", () => {
    expect(regionBlock(job("This role is open to Saudi nationals only."), me)).toMatch(/Saudi Arabia nationals only/);
    expect(regionBlock(job("Saudization role. Saudi nationals preferred."), me)).toBeTruthy();
    expect(regionBlock(job("Indian nationals only. Apply now."), me)).toBeTruthy();
    expect(regionBlock(job("UAE nationals only.", "United Arab Emirates"), me)).toBeTruthy();
  });
  it("blocks locals-only adverts abroad, but not at home", () => {
    expect(regionBlock(job("Locals only."), me)).toMatch(/Local \(Saudi Arabia\) nationals only/);
    expect(regionBlock(job("Locals only.", "Pakistan"), me)).toBeNull();
  });
  it("blocks explicit exclusions of the owner's nationality", () => {
    expect(regionBlock(job("Pakistani nationals not accepted for this role."), me)).toMatch(/Pakistani candidates are not accepted/);
    expect(regionBlock(job("Open to all nationalities except Pakistani."), me)).toBeTruthy();
    expect(regionBlock(job("No Pakistanis please."), me)).toBeTruthy();
  });
  it("blocks adverts for people already in another country", () => {
    expect(regionBlock(job("Candidates must be currently residing in UAE with a valid visa.", "United Arab Emirates"), me)).toMatch(/already in United Arab Emirates/);
  });
  it("keeps adverts open to the owner", () => {
    expect(regionBlock(job("Pakistani nationals only."), me)).toBeNull();
    expect(regionBlock(job("Open to GCC and international candidates. NEBOSH IGC required."), me)).toBeNull();
    expect(regionBlock(job("Visa sponsorship provided for the right candidate."), me)).toBeNull();
    expect(regionBlock(job("Saudi nationals only."), { nationality: "Saudi Arabia", country: "Saudi Arabia" })).toBeNull();
  });
  it("says nothing when the owner's nationality and country are unknown", () => {
    expect(regionBlock(job("Saudi nationals only."), { nationality: null, country: null })).toBeNull();
  });
});

describe("email to apply", () => {
  it("prefers the stated application email, then saved contacts, then the advert text", () => {
    expect(applyEmail({ description: "x", application_email: "jobs@acme.test" }, ["c@acme.test"])).toBe("jobs@acme.test");
    expect(applyEmail({ description: "x", application_email: null }, ["c@acme.test"])).toBe("c@acme.test");
    expect(applyEmail({ description: "Send your CV to hse.jobs@builder.ae today." })).toBe("hse.jobs@builder.ae");
    expect(applyEmail({ description: "Apply on our website." })).toBeNull();
    expect(applyEmail({ description: "Contact noreply@builder.ae" })).toBeNull();
  });
});

describe("excluded titles and countries", () => {
  const terms = ["HSE Manager", "Health & Safety Manager", "Manager - HSE"];
  it("hides manager titles", () => {
    expect(hasExcludedTitle("Senior HSE Manager", terms)).toBe(true);
    expect(hasExcludedTitle("Health and Safety Manager (Construction)", terms)).toBe(true);
    expect(hasExcludedTitle("Manager - HSE", terms)).toBe(true);
    expect(hasExcludedTitle("HSE Engineer", terms)).toBe(false);
    expect(hasExcludedTitle("Assistant HSE Officer", terms)).toBe(false);
  });
  it("hides the UK including London and England", () => {
    const ex = ["United Kingdom"];
    expect(inExcludedCountry({ country: "United Kingdom", location: null }, ex)).toBe(true);
    expect(inExcludedCountry({ country: null, location: "London, England" }, ex)).toBe(true);
    expect(inExcludedCountry({ country: null, location: "Aberdeen" }, ex)).toBe(true);
    expect(inExcludedCountry({ country: "Saudi Arabia", location: "Riyadh" }, ex)).toBe(false);
    expect(inExcludedCountry({ country: null, location: "Kyiv, Ukraine" }, ex)).toBe(false);
    expect(inExcludedCountry({ country: "United Kingdom", location: null }, [])).toBe(false);
  });
});
