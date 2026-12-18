import { describe, expect, it } from "vitest";
import { contactsFromAdvert, findPhones, recruitmentEmailsOnPage, registrableDomain } from "@/lib/recruiters/extract";

describe("contactsFromAdvert", () => {
  it("takes a labelled recruiter, the stated email and phone", () => {
    const c = contactsFromAdvert("HSE Officer, Riyadh. Contact: Sara Ahmed. Send your CV to hse.jobs@acme-energy.example.org or call +966 50 123 4567.");
    expect(c).toEqual([{ name: "Sara Ahmed", designation: "Contact", email: "hse.jobs@acme-energy.example.org", phone: "+966 50 123 4567", profileUrl: null }]);
  });
  it("ignores no-reply and image addresses and never invents a name", () => {
    const c = contactsFromAdvert("Apply online. Questions: careers@acme.test. Do not write to noreply@acme.test. Logo logo@2x.png");
    expect(c.map((x) => x.email)).toEqual(["careers@acme.test"]);
    expect(c[0].name).toBeNull();
  });
  it("returns nothing when the advert states no contact", () => {
    expect(contactsFromAdvert("Job ID 0213 4567 8910. Apply through the link.")).toEqual([]);
  });
  it("keeps a profile link or phone when there is no email", () => {
    const c = contactsFromAdvert("Recruiter: Omar Khan https://www.linkedin.com/in/omar-khan-hr/ WhatsApp 0300 1234567");
    expect(c[0]).toMatchObject({ name: "Omar Khan", email: null, phone: "0300 1234567", profileUrl: "https://www.linkedin.com/in/omar-khan-hr" });
  });
  it("only accepts local numbers with a phone word nearby", () => {
    expect(findPhones("Reference 0300 1234567")).toEqual([]);
    expect(findPhones("Mobile: 0300 1234567")).toEqual(["0300 1234567"]);
  });
});

describe("employer page", () => {
  it("keeps only recruitment addresses on the employer's own domain", () => {
    const html = `<a href="mailto:careers@acme-energy.co.uk">Careers</a> john.smith@acme-energy.co.uk info@acme-energy.co.uk recruitment@otherfirm.com`;
    expect(recruitmentEmailsOnPage(html, "https://jobs.acme-energy.co.uk/careers")).toEqual(["careers@acme-energy.co.uk"]);
  });
  it("finds the registrable domain", () => {
    expect(registrableDomain("careers.acme.co.uk")).toBe("acme.co.uk");
    expect(registrableDomain("www.acme.com")).toBe("acme.com");
    expect(registrableDomain("apply.workable.com")).toBe("workable.com");
  });
});
