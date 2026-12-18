import { describe, expect, it } from "vitest";
import { analyseCvText, sniffMime } from "@/lib/cv/parse";

describe("CV parsing", () => {
  it("detects skills, certifications and years from CV text", () => {
    const cv = analyseCvText("Abdul Samad\nEHS Engineer with 3 years of experience.\nNEBOSH International General Certificate\nPermit to work, HIRA, ISO 45001 audits\nBS Biomedical Engineering, Sir Syed University\nabc@example.test +92 300 1234567");
    expect(cv.certifications.map((c) => c.id)).toContain("nebosh_igc");
    expect(cv.skills.map((s) => s.id)).toEqual(expect.arrayContaining(["ptw", "risk_assessment", "iso45001", "audits"]));
    expect(cv.yearsMentioned).toBe(3);
    expect(cv.educationLines[0]).toMatch(/Biomedical/);
    expect(cv.emails).toEqual(["abc@example.test"]);
  });
  it("identifies file types by content, not extension", () => {
    expect(sniffMime(new TextEncoder().encode("%PDF-1.7 ..."))).toBe("application/pdf");
    expect(sniffMime(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toMatch(/wordprocessingml/);
    expect(sniffMime(new TextEncoder().encode("not a pdf"))).toBeNull();
  });
});
