import { describe, expect, it } from "vitest";
import { writeApplication, recommendCv } from "@/lib/application/writer";
import { DEFAULT_PORTFOLIO_URL, type Profile } from "@/lib/profile";

const profile = {
  full_name: "Test Candidate",
  email: "candidate@example.test",
  phone: "+92 300 0000000",
  current_position: "EHS Engineer",
  organisation: "Example Wind Projects",
  portfolio_url: null,
  linkedin_url: null,
  profile_verified: true,
  sectors: ["Renewable energy"],
  skills: ["Permit-to-work", "Risk assessment"],
  experience_areas: [],
  certifications: [{ name: "NEBOSH International General Certificate (IGC)", status: "obtained", year: null }],
  education: [{ degree: "Bachelor of Engineering (BE) in Biomedical Engineering", field: "Biomedical Engineering", institution: "Example University, Karachi, Pakistan", year: "2021" }],
  experience: [
    {
      title: "EHS Engineer",
      organisation: "Example Wind Projects",
      start: "Jul 2025",
      end: "Present",
      summary:
        "Administer the Permit-to-Work (PTW) system for high-risk activities including working at height, hot work, electrical, and confined space operations; Conduct comprehensive risk assessments, site inspections, and safety audits to verify compliance with regulatory standards; Deliver HSE training programmes, toolbox talks, and awareness campaigns for site personnel and contractors; Coordinate effluent control and waste management, ensuring safe segregation, storage, and disposal of hazardous waste",
    },
  ],
} as unknown as Profile;

const job = { title: "HSE Officer", company: "Example PMC", location: "Riyadh, Saudi Arabia", description: "Manage the permit to work system, hot work and confined space entry. Conduct site inspections and audits. NEBOSH IGC required. 3+ years experience.", source: "Workable" };
const match = {
  matchedSkills: ["Permit-to-work", "Hot work", "HSE inspections"],
  mandatory: [{ kind: "experience", requirement: "3+ years of experience", status: "not_met", detail: "Your profile shows 1.5 years." }],
  suggestedCv: "hse_engineer" as const,
};

describe("writeApplication", () => {
  const pack = writeApplication(profile, job, match, [], { name: "Sara Ahmed" }, 0);
  it("uses the CV's own wording for the evidence, picked by the advert", () => {
    expect(pack.evidence[0]).toMatch(/^Administer the Permit-to-Work/);
    expect(pack.evidence.every((e) => profile.experience[0].summary!.toLowerCase().includes(e.slice(0, 40).toLowerCase()))).toBe(true);
    expect(pack.coverLetter).toContain("• Administer the Permit-to-Work");
  });
  it("addresses the named recruiter and includes the portfolio link", () => {
    expect(pack.coverLetter.startsWith("Dear Sara Ahmed,")).toBe(true);
    expect(pack.coverLetter).toContain(DEFAULT_PORTFOLIO_URL);
    expect(pack.emailBody).toContain(DEFAULT_PORTFOLIO_URL);
  });
  it("mentions NEBOSH because the advert asks for it, and never claims unmet experience", () => {
    expect(pack.coverLetter).toMatch(/NEBOSH International General Certificate \(IGC\), which the advert lists/);
    expect(pack.coverLetter).not.toMatch(/3\+? years/);
    expect(pack.cautions.join(" ")).toMatch(/3\+ years/);
  });
  it("avoids stock AI openings", () => {
    expect(pack.coverLetter).not.toMatch(/excited|thrilled|passionate|delighted to apply|I am confident/i);
  });
  it("keeps the LinkedIn note within 300 characters", () => {
    expect(pack.recruiterMessage.length).toBeLessThanOrEqual(300);
    expect(pack.recruiterMessage).toMatch(/^Hello Sara,/);
  });
  it("regenerate gives different wording", () => {
    const next = writeApplication(profile, job, match, [], { name: "Sara Ahmed" }, 1);
    expect(next.coverLetter).not.toBe(pack.coverLetter);
    expect(next.recruiterMessage.length).toBeLessThanOrEqual(300);
  });
});

describe("recommendCv", () => {
  it("prefers a CV tagged with the suggested type", () => {
    const r = recommendCv(
      [
        { id: "a", document_type: "environmental_sustainability", version_label: "Env CV", file_name: "env.pdf", is_default: true },
        { id: "b", document_type: "hse_engineer", version_label: "HSE CV", file_name: "hse.pdf", is_default: false },
      ],
      "hse_engineer",
    );
    expect(r.documentId).toBe("b");
  });
  it("falls back to the default CV and says why", () => {
    const r = recommendCv([{ id: "a", document_type: "other", version_label: null, file_name: "cv.pdf", is_default: true }], "hse_engineer");
    expect(r.documentId).toBe("a");
    expect(r.reason).toMatch(/default CV/);
  });
});
