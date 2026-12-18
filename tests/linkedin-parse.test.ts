import { describe, expect, it } from "vitest";
import { parseLinkedInPost } from "@/lib/linkedin/parse-post";
import { POST_MULTI_ROLE, POST_NOT_A_JOB, POST_WIND_KSA } from "./fixtures";

describe("parseLinkedInPost", () => {
  it("parses a typed vacancy post", () => {
    const p = parseLinkedInPost(POST_WIND_KSA, "https://www.linkedin.com/posts/someone_hiring-activity-123?utm_source=share#x");
    expect(p.isLikelyJobPost).toBe(true);
    expect(p.roles.map((r) => r.title)).toContain("HSE Engineer");
    expect(p.roles.every((r) => r.hseRelevant)).toBe(true);
    expect(p.company).toBe("Desert Wind Power Co.");
    expect(p.city).toBe("Riyadh");
    expect(p.country).toBe("Saudi Arabia");
    expect(p.emails).toEqual(["careers@desertwind.example.com"]);
    expect(p.salaryCurrency).toBe("SAR");
    expect(p.salaryText).toBe("SAR 9,000 - 12,000 per month");
    expect(p.accommodation).toMatch(/accommodation/i);
    expect(p.visaSponsorship).toMatch(/visa provided/i);
    expect(p.applicationMethod).toBe("Email CV to careers@desertwind.example.com");
    expect(p.isLinkedInUrl).toBe(true);
    expect(p.postUrl).toBe("https://www.linkedin.com/posts/someone_hiring-activity-123");
  });

  it("finds several roles in one post", () => {
    const p = parseLinkedInPost(POST_MULTI_ROLE);
    const titles = p.roles.map((r) => r.title);
    expect(titles).toEqual(expect.arrayContaining(["HSE Officer", "Safety Supervisor", "Environmental Officer"]));
    expect(p.country).toBe("Qatar");
    expect(p.phones[0]).toContain("+974");
    expect(p.isLikelyJobPost).toBe(true);
  });

  it("does not treat an ordinary safety post as a vacancy", () => {
    const p = parseLinkedInPost(POST_NOT_A_JOB);
    expect(p.isLikelyJobPost).toBe(false);
    expect(p.roles).toHaveLength(0);
  });

  it("ignores non-http URLs", () => {
    const p = parseLinkedInPost(POST_WIND_KSA, "javascript:alert(1)");
    expect(p.postUrl).toBeNull();
    expect(p.isLinkedInUrl).toBe(false);
  });
});

describe("title phrases", () => {
  it("handles 'Hiring now: <title> for …'", () => {
    const p = parseLinkedInPost("Hiring now: Senior HSE Manager for an offshore oil and gas platform in Aberdeen, United Kingdom. Send CV.");
    expect(p.roles.map((r) => r.title)).toContain("Senior HSE Manager");
    expect(p.country).toBe("United Kingdom");
  });
});
