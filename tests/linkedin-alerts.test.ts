/** LinkedIn job-alert emails (synthetic fixtures; no real emails or people). */
import { describe, expect, it } from "vitest";
import { LINKEDIN_ALERT_QUERY, parseAlertEmail, parseAlertHtml, parseAlertText } from "@/lib/linkedin/alerts";
import { LinkedInAlertsProvider } from "@/lib/sources/providers/linkedin-alerts";
import { linkedInSearchLinks, linkedInSearchUrl } from "@/lib/linkedin/search-links";
import { buildAuthUrl, GMAIL_COMPOSE_SCOPE, GMAIL_READONLY_SCOPE } from "@/lib/gmail/oauth";
import { hasReadScope } from "@/lib/gmail/client";
import { ProviderError } from "@/lib/sources/types";
import type { GmailAlertReader } from "@/lib/sources/common";

const HTML = `<html><body>
<table><tr><td><a href="https://www.linkedin.com/comm/jobs/view/4100000001/?trackingId=abc&amp;refId=x">HSE Engineer</a></td></tr>
<tr><td>Example Contracting Co</td></tr><tr><td>Riyadh, Saudi Arabia</td></tr><tr><td>Actively recruiting</td></tr>
<tr><td><a href="https://www.linkedin.com/comm/jobs/view/4100000001/">View job</a></td></tr></table>
<table><tr><td><a href="https://www.linkedin.com/comm/jobs/view/4100000002/">Senior Safety Officer</a></td></tr>
<tr><td>Sample Energy · Doha, Qatar</td></tr></table>
<a href="https://www.linkedin.com/comm/jobs/search/?keywords=hse">See all jobs</a>
<a href="https://www.linkedin.com/comm/psettings/job-alerts">Unsubscribe</a>
</body></html>`;

const TEXT = `Your job alert for HSE Engineer in Saudi Arabia

HSE Engineer
Example Contracting Co
Riyadh, Saudi Arabia
View job: https://www.linkedin.com/comm/jobs/view/4100000001/?trackingId=abc

Senior Safety Officer
Sample Energy · Doha, Qatar
View job: https://www.linkedin.com/comm/jobs/view/4100000002/

See all jobs: https://www.linkedin.com/comm/jobs/search/?keywords=hse
`;

describe("LinkedIn alert email parser", () => {
  it("reads job cards from the HTML part", () => {
    const jobs = parseAlertHtml(HTML);
    expect(jobs).toEqual([
      { linkedinJobId: "4100000001", title: "HSE Engineer", company: "Example Contracting Co", location: "Riyadh, Saudi Arabia", url: "https://www.linkedin.com/jobs/view/4100000001/" },
      { linkedinJobId: "4100000002", title: "Senior Safety Officer", company: "Sample Energy", location: "Doha, Qatar", url: "https://www.linkedin.com/jobs/view/4100000002/" },
    ]);
  });
  it("reads job cards from the plain-text part", () => {
    const jobs = parseAlertText(TEXT);
    expect(jobs.map((j) => [j.linkedinJobId, j.title, j.company, j.location])).toEqual([
      ["4100000001", "HSE Engineer", "Example Contracting Co", "Riyadh, Saudi Arabia"],
      ["4100000002", "Senior Safety Officer", "Sample Energy", "Doha, Qatar"],
    ]);
  });
  it("prefers HTML, falls back to text, and finds nothing in other emails", () => {
    expect(parseAlertEmail({ html: "<p>No jobs</p>", text: TEXT })).toHaveLength(2);
    expect(parseAlertEmail({ html: "<p>Weekly newsletter</p>", text: "Hello" })).toEqual([]);
  });
  it("never keeps tracking parameters in the job link", () => {
    for (const j of parseAlertHtml(HTML)) expect(j.url).not.toContain("trackingId");
  });
  it("searches only LinkedIn's alert senders", () => {
    expect(LINKEDIN_ALERT_QUERY).toContain("jobalerts-noreply@linkedin.com");
  });
});

function reader(emails: Record<string, { html: string | null; text: string | null; date: string | null }>, seen: string[] = []): () => Promise<GmailAlertReader> {
  return async () => ({
    list: async (q) => {
      seen.push(q);
      return Object.keys(emails);
    },
    get: async (id) => emails[id],
  });
}

describe("LinkedIn alerts provider", () => {
  it("turns alert emails into jobs, de-duplicated, dated by the email, within the age limit", async () => {
    const seen: string[] = [];
    const p = new LinkedInAlertsProvider({ reserve: async () => true, gmailAlerts: reader({ a1: { html: HTML, text: null, date: "2026-12-17T06:00:00.000Z" }, a2: { html: null, text: TEXT, date: "2026-12-16T06:00:00.000Z" } }, seen) });
    const res = await p.searchJobs([], { maxPages: 1, resultsPerPage: 100, maxDaysOld: 15 });
    expect(seen[0]).toBe(`${LINKEDIN_ALERT_QUERY} newer_than:15d`);
    expect(res.jobs).toHaveLength(2);
    const [first] = res.jobs;
    expect(first).toMatchObject({ sourceName: "LinkedIn", sourceJobId: "4100000001", title: "HSE Engineer", company: "Example Contracting Co", country: "Saudi Arabia", jobUrl: "https://www.linkedin.com/jobs/view/4100000001/", sourceUpdatedAt: "2026-12-17T06:00:00.000Z", postedAt: null, description: "" });
    expect(res.notes[0]).toContain("2 LinkedIn alert emails");
  });
  it("says so when alert emails can't be read", async () => {
    const p = new LinkedInAlertsProvider({ reserve: async () => true, gmailAlerts: reader({ a1: { html: "<p>changed layout</p>", text: null, date: null } }) });
    const res = await p.searchJobs([], { maxPages: 1, resultsPerPage: 100 });
    expect(res.jobs).toEqual([]);
    expect(res.notes.join(" ")).toMatch(/had no jobs the app could read/);
  });
  it("passes on 'not configured' when Gmail read permission is missing", async () => {
    const p = new LinkedInAlertsProvider({ reserve: async () => true, gmailAlerts: async () => { throw new ProviderError("not_configured", "Allow LinkedIn job alerts"); } });
    await expect(p.searchJobs([], { maxPages: 1, resultsPerPage: 1 })).rejects.toMatchObject({ kind: "not_configured" });
    expect(new LinkedInAlertsProvider({ reserve: async () => true }).isConfigured()).toBe(false);
  });
});

describe("Gmail read permission", () => {
  it("asks for read-only Gmail only when LinkedIn alerts are chosen", () => {
    const cfg = { clientId: "id", clientSecret: "s", redirectUri: "https://app.example/api/gmail/callback" };
    const plain = new URL(buildAuthUrl(cfg, "st")).searchParams.get("scope");
    const alerts = new URL(buildAuthUrl(cfg, "st", null, { readAlerts: true })).searchParams.get("scope");
    expect(plain).toBe(GMAIL_COMPOSE_SCOPE);
    expect(alerts?.split(" ")).toEqual([GMAIL_COMPOSE_SCOPE, GMAIL_READONLY_SCOPE]);
    expect(alerts).not.toContain("gmail.send");
    expect(hasReadScope(`${GMAIL_COMPOSE_SCOPE} ${GMAIL_READONLY_SCOPE}`)).toBe(true);
    expect(hasReadScope(GMAIL_COMPOSE_SCOPE)).toBe(false);
  });
});

describe("LinkedIn one-click searches", () => {
  it("builds past-week, newest-first search links", () => {
    const u = new URL(linkedInSearchUrl("HSE Engineer", "Saudi Arabia"));
    expect(u.hostname).toBe("www.linkedin.com");
    expect(u.searchParams.get("keywords")).toBe("HSE Engineer");
    expect(u.searchParams.get("location")).toBe("Saudi Arabia");
    expect(u.searchParams.get("f_TPR")).toBe("r604800");
    expect(u.searchParams.get("sortBy")).toBe("DD");
  });
  it("caps the list and works without countries", () => {
    expect(linkedInSearchLinks(["A", "B", "C", "D"], ["X", "Y", "Z", "W"])).toHaveLength(9);
    expect(linkedInSearchLinks(["HSE Engineer"], [])).toEqual([{ label: "HSE Engineer", url: linkedInSearchUrl("HSE Engineer", null) }]);
  });
});
