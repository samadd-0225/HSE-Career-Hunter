/** Only HSE jobs are kept (Sam's list of wrong and right jobs, 2027-01-02). */
import { describe, expect, it } from "vitest";
import { belongsInLists, hseRole } from "@/lib/matching/role";
import { scoreJob } from "@/lib/matching/engine";
import { cvSearchKeywords } from "@/lib/autopilot/plan";
import { candidate } from "./fixtures";

/** The kind of text that made unrelated jobs score 84%. */
const BOILERPLATE =
  "ACWA Power develops renewable energy and solar plants in Saudi Arabia. You will follow HSE procedures, permit to work and risk assessment rules, support audits and inspections, " +
  "work with contractors and stakeholders, and ensure regulatory compliance with health and safety and environmental standards (ISO 14001, ISO 45001).";

const WRONG = [
  "Manager Civil", "Facilities Manager", "I&C Engineer", "Mechanical Engineer", "Platform ARCS Engineer", "Civil Engineer",
  "Environmental Sciences Visiting Professor — Teach & Inspire", "Visiting Assistant Professor, Environmental Sciences",
  "Nurse Manager: Quality, Safety & Care Excellence Lead", "Radiation Safety Medical Physicist — Compliance & Training", "Radiation Safety Engineer", "Radiation Safety Officer",
  "Food Safety Specialist", "Patient Safety Officer", "Drug Safety Associate", "Functional Safety Engineer", "Environment Artist", "Safety Valve Technician", "Cloud Environment Engineer",
  "Occupational Health Nurse", "Sales Executive - Safety Products", "Project Manager", "Site Supervisor", "Quantity Surveyor", "EHS Software Developer",
];
const RIGHT = [
  "J Group HSE Executive Jaffer Business Systems (Private) Limited ⌖ Pakistan Salary not disclosed View & apply →",
  "Group HSE & Safety Culture Leader", "Safety Coordinator", "EHS & Safety Compliance Engineer",
  "HSE Officer", "Sr. HSE Engineer", "Officer HSE", "Health & Safety Training Officer", "Lead Technical Health & Safety Engineer", "Manager - Health, Safety & Environment",
  "Project Trainee - Health Safety and Environment", "Safety Trainer - SMP", "WHS Advisor", "SHEQ Coordinator", "HSEQ Advisor", "Process Safety Engineer", "Fire & Safety Officer",
  "Environmental Engineer", "Civil / Environmental Engineer", "Environmental Officer", "Environment Officer", "E&S Specialist", "Ecologist", "Sustainability Officer", "ESG Analyst",
  "HSE Officer - Civil Works", "Mechanical Engineer / HSE Officer", "Construction Safety Manager", "HSE Officer (Food Production)", "Electrical Safety Engineer",
  "HSE Officer - Radiation Safety", "Industrial Hygienist", "Permit to Work Coordinator",
];

describe("hseRole", () => {
  it.each(WRONG)("leaves out %s, even when the advert is full of HSE words", (title) => {
    expect(hseRole(title, BOILERPLATE).isHse).toBe(false);
    expect(scoreJob({ title, description: BOILERPLATE, company: "ACWA Power", country: "Saudi Arabia" }, candidate).score).toBeLessThanOrEqual(40);
  });

  it.each(RIGHT)("keeps %s, even with no advert text", (title) => {
    expect(hseRole(title, "").isHse).toBe(true);
  });

  it("asks the advert to confirm titles that could be either", () => {
    for (const t of ["Compliance Officer", "Lead Auditor", "IMS Coordinator"]) {
      expect(hseRole(t, "Anti-money laundering checks, KYC and financial reporting for the bank. Health and safety matters to us.").isHse).toBe(false);
      expect(hseRole(t, "Maintain ISO 45001 and ISO 14001 certification and lead HSE audits.").isHse).toBe(true);
    }
  });

  it("keeps every title the app itself searches for", () => {
    const titles = cvSearchKeywords({ current_position: "EHS Engineer", headline: null, experience: [], skills: ["biodiversity", "ESG"], experience_areas: [], total_experience_years: 7 } as unknown as Parameters<typeof cvSearchKeywords>[0]);
    expect(titles.length).toBeGreaterThan(10);
    expect(titles.filter((t) => !hseRole(t, "").isHse)).toEqual([]);
  });
});

describe("belongsInLists", () => {
  const job = { title: "Mechanical Engineer", description: BOILERPLATE, source_kind: "api" };
  it("hides other professions, but never a job the owner pasted or scored", () => {
    expect(belongsInLists(job, null)).toBe(false);
    expect(belongsInLists(job, 80)).toBe(true);
    expect(belongsInLists({ ...job, source_kind: "manual_post" }, null)).toBe(true);
  });
});
