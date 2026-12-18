import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { extractProfileFromCv } from "@/lib/cv/profile-extract";
import { mergeCvIntoProfile } from "@/lib/cv/apply";
import type { Profile } from "@/lib/profile";

const sample = fs.readFileSync(path.join(import.meta.dirname, "fixtures-cv-sample.txt"), "utf8");

const ALT = `Sara Khan
Environmental Engineer
Email: sara.khan@example.test | Mobile: +971 50 123 4567 | Dubai, UAE
Profile
Environmental engineer focused on EIA, ISO 14001 and biodiversity monitoring for solar projects.
Professional Experience
Environmental Engineer at Desert Solar Co (Jun 2022 - Current)
- EIA studies and IFC Performance Standards compliance
- Biodiversity action plans
Graduate Trainee Engineer, Clean Grid Ltd, 2020 – 2022
- Environmental monitoring and waste management
Academic Qualifications
Master of Science in Environmental Engineering – University of Leeds (2020)
Bachelor of Engineering, NED University, 2018
Licenses & Certifications
IOSH Managing Safely 2021
References
Available on request`;

describe("extractProfileFromCv", () => {
  it("reads a typical HSE CV", () => {
    const cv = extractProfileFromCv(sample);
    expect(cv).toMatchObject({
      full_name: "Abdul Samad",
      email: "abdul.samad@example.test",
      phone: "+92 300 1234567",
      city: "Karachi",
      country: "Pakistan",
      nationality: "Pakistani",
      headline: "EHS Engineer | HSE & Environmental Compliance",
      current_position: "EHS Engineer / HSE Consultant",
      organisation: "HESS Sustainability Consultancy",
      linkedin_url: "https://linkedin.com/in/abdul-samad-ehs",
      portfolio_url: "https://abdul-samad-ehs-portfolio.vercel.app",
      total_experience_years: 3,
    });
    expect(cv.professional_summary).toMatch(/^EHS Engineer with 3 years/);
    expect(cv.experience).toEqual([
      expect.objectContaining({ title: "EHS Engineer / HSE Consultant", organisation: "HESS Sustainability Consultancy", start: "Jan 2023", end: "Present" }),
      expect.objectContaining({ title: "HSE Officer", organisation: "Gulf Wind Power", start: "Mar 2021", end: "Dec 2022" }),
    ]);
    expect(cv.experience[0].summary).toMatch(/permit-to-work/);
    expect(cv.education).toEqual([{ degree: "BS Biomedical Engineering", field: "Biomedical Engineering", institution: "Sir Syed University of Engineering and Technology", year: "2020" }]);
    expect(cv.certifications).toEqual([
      { name: "NEBOSH International General Certificate (IGC)", status: "obtained", year: "2022" },
      { name: "ISO 45001 Lead Auditor", status: "in_progress", year: null },
    ]);
    expect(cv.skills).toEqual(expect.arrayContaining(["Risk assessment", "HIRA", "MS Office", "Permit-to-work"]));
    expect(cv.sectors).toEqual(["Renewable energy"]);
  });

  it("does not take skills from employer names", () => {
    // "HESS Sustainability Consultancy" must not become an ESG skill.
    expect(extractProfileFromCv(sample).skills.join(" ")).not.toMatch(/ESG|sustainability/i);
  });

  it("handles other layouts", () => {
    const cv = extractProfileFromCv(ALT);
    expect(cv.full_name).toBe("Sara Khan");
    expect(cv.headline).toBe("Environmental Engineer");
    expect(cv.country).toBe("United Arab Emirates");
    expect(cv.city).toBe("Dubai");
    expect(cv.phone).toBe("+971 50 123 4567");
    expect(cv.professional_summary).toMatch(/EIA, ISO 14001/);
    expect(cv.current_position).toBe("Environmental Engineer");
    expect(cv.organisation).toBe("Desert Solar Co");
    expect(cv.experience[1]).toMatchObject({ title: "Graduate Trainee Engineer", organisation: "Clean Grid Ltd", start: "2020", end: "2022" });
    expect(cv.education.map((e) => [e.degree, e.institution, e.year])).toEqual([
      ["Master of Science in Environmental Engineering", "University of Leeds", "2020"],
      ["Bachelor of Engineering", "NED University", "2018"],
    ]);
    expect(cv.certifications[0]).toEqual({ name: "IOSH Managing Safely", status: "obtained", year: "2021" });
  });

  it("leaves out what the CV does not state", () => {
    const cv = extractProfileFromCv("John Smith\nSafety Officer\njohn@example.test");
    expect(cv.total_experience_years).toBeNull();
    expect(cv.nationality).toBeNull();
    expect(cv.phone).toBeNull();
    expect(cv.country).toBeNull();
    expect(cv.experience).toEqual([]);
    expect(cv.education).toEqual([]);
  });
});

const baseProfile = (over: Partial<Profile> = {}): Profile => ({
  id: "u", full_name: null, email: "login@example.test", phone: null, country: null, city: null, nationality: null, headline: null,
  current_position: null, organisation: null, professional_summary: null, portfolio_url: null, linkedin_url: null, total_experience_years: null,
  sectors: [], experience_areas: [], education: [], certifications: [], skills: [], experience: [], work_authorisation: [],
  profile_verified: true, verified_at: "2026-12-01T00:00:00.000Z", created_at: "", updated_at: "", ...over,
});

describe("mergeCvIntoProfile", () => {
  const cv = extractProfileFromCv(sample);

  it("fills empty fields and keeps what the user typed", () => {
    const { update, changed } = mergeCvIntoProfile(baseProfile({ headline: "My own headline", skills: ["HIRA"] }), cv, "fill");
    expect(update.full_name).toBe("Abdul Samad");
    expect(update.phone).toBe("+92 300 1234567");
    expect(update.total_experience_years).toBe(3);
    expect(update).not.toHaveProperty("headline");
    expect(update).not.toHaveProperty("email"); // already set
    expect((update.skills as string[]).filter((s) => s === "HIRA")).toHaveLength(1);
    expect(update.experience).toHaveLength(2);
    expect(update.profile_verified).toBe(false);
    expect(changed).toEqual(expect.arrayContaining(["name", "phone", "2 roles"]));
  });

  it("adds dates and details to roles and degrees already listed", () => {
    const p = baseProfile({
      experience: [{ title: "EHS Engineer / HSE Consultant", organisation: "HESS Sustainability Consultancy", start: null, end: null, summary: "Wind." }],
      education: [{ degree: "BS Biomedical Engineering", field: "Biomedical Engineering", institution: null, year: null }],
      certifications: [{ name: "NEBOSH International General Certificate (IGC)", status: "obtained", year: null }],
    });
    const { update } = mergeCvIntoProfile(p, cv, "fill");
    const exp = update.experience as Profile["experience"];
    expect(exp[0]).toMatchObject({ start: "Jan 2023", end: "Present", summary: "Wind." });
    expect(exp).toHaveLength(2);
    expect((update.education as Profile["education"])[0]).toMatchObject({ institution: "Sir Syed University of Engineering and Technology", year: "2020" });
    const certs = update.certifications as Profile["certifications"];
    expect(certs[0].year).toBe("2022");
    expect(certs).toHaveLength(2);
  });

  it("replace mode lets the CV win only where it states a value", () => {
    const { update } = mergeCvIntoProfile(baseProfile({ headline: "Old", work_authorisation: ["UK"] }), cv, "replace");
    expect(update.headline).toBe(cv.headline);
    expect(update.email).toBe("abdul.samad@example.test");
    expect(update).not.toHaveProperty("work_authorisation");
  });

  it("changes nothing when the profile already has everything", () => {
    const first = mergeCvIntoProfile(baseProfile(), cv, "fill");
    const filled = { ...baseProfile(), ...first.update } as Profile;
    const second = mergeCvIntoProfile(filled, cv, "fill");
    expect(second.changed).toEqual([]);
    expect(second.update).toEqual({});
  });
});

const BELOW = `Omar Test
HSE Officer | Health & Safety Professional
Lahore, Pakistan • +92 300 0000000 • omar@example.test
CERTIFICATIONS & PROFESSIONAL DEVELOPMENT
IOSH Managing Safely
Example Training Institute, Lahore, Pakistan
PROFESSIONAL EXPERIENCE
HSE Officer Mar 2024 – Present
Example Power – Solar Park Projects (Alpha Ltd., Beta Pvt. Ltd.,
Gamma Ltd.) | Bahawalpur, Pakistan
• Administer the Permit-to-Work system for hot work and confined space entry, and lead root cause
investigations for incidents and near misses.
• Coordinate hazardous waste segregation and disposal for site contractors and prepare monthly
reports for management.
ADDITIONAL EXPERIENCE (FREELANCE & SECONDARY)
Research Associate (Freelance) Jan 2022 – Dec 2023
Example Writers | Lahore, Pakistan
• Wrote technical reports.`;

describe("CV layout with the employer below the title line", () => {
  const cv = extractProfileFromCv(BELOW, new Date(Date.UTC(2025, 2, 15)));
  it("reads employer, freelance role and dates", () => {
    expect(cv.experience[0]).toMatchObject({ title: "HSE Officer", organisation: "Example Power – Solar Park Projects", start: "Mar 2024", end: "Present" });
    expect(cv.experience[1]).toMatchObject({ title: "Research Associate (Freelance)", organisation: "Example Writers" });
    expect(cv.organisation).toBe("Example Power – Solar Park Projects");
  });
  it("does not list the training provider as a certificate", () => {
    expect(cv.certifications.map((c) => c.name)).toEqual(["IOSH Managing Safely"]);
  });
  it("finds skills in the full role text", () => {
    expect(cv.skills).toEqual(expect.arrayContaining(["Permit-to-work", "Hot work", "Confined space"]));
  });
  it("adds up only dated HSE roles for years of experience", () => {
    expect(cv.total_experience_years).toBeNull();
    expect(cv.hse_years_from_dates).toBe(1.0); // Mar 2024 – Mar 2025 inclusive = 13 months
  });
  it("fills an empty years field from those dates", () => {
    const base = { total_experience_years: null, skills: [], experience_areas: [], sectors: [], certifications: [], education: [], experience: [] } as unknown as Profile;
    const r = mergeCvIntoProfile(base, cv, "fill");
    expect(r.update.total_experience_years).toBe(1.0);
  });
});
