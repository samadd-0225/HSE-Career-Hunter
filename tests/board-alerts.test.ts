/** Job-site alert emails: Indeed, GulfTalent, Bayt, NaukriGulf, Rozee.pk (synthetic fixtures; no real emails or people). */
import { describe, expect, it } from "vitest";
import { BAYT, BOARD_SITES, findJobLink, GULFTALENT, gmailQueryFor, INDEED, NAUKRIGULF, parseAlertEmail, parseAlertHtml, parseAlertText, ROZEE } from "@/lib/alerts/job-alerts";
import { BoardAlertsProvider } from "@/lib/sources/providers/board-alerts";
import { providerFor, sourceConfigSchema } from "@/lib/sources/registry";
import { ProviderError } from "@/lib/sources/types";
import type { GmailAlertReader } from "@/lib/sources/common";

describe("job links of each site", () => {
  it("Indeed: any country site, jk or vjk, canonical viewjob link", () => {
    expect(INDEED.match("https://pk.indeed.com/viewjob?jk=0123456789abcdef&from=alert")).toEqual({ id: "0123456789abcdef", url: "https://pk.indeed.com/viewjob?jk=0123456789abcdef" });
    expect(INDEED.match("https://ae.indeed.com/rc/clk?jk=ABCDEF0123456789&tk=x")?.url).toBe("https://ae.indeed.com/viewjob?jk=abcdef0123456789");
    expect(INDEED.match("https://www.indeed.com/jobs?q=hse&vjk=1111222233334444")?.id).toBe("1111222233334444");
    expect(INDEED.match("https://pk.indeed.com/jobs?q=hse")).toBeNull();
  });
  it("GulfTalent, Bayt, NaukriGulf, Rozee", () => {
    expect(GULFTALENT.match("https://www.gulftalent.com/saudi-arabia/jobs/hse-administrator-507417?utm=x")).toEqual({ id: "507417", url: "https://www.gulftalent.com/saudi-arabia/jobs/hse-administrator-507417", slugTitle: "HSE Administrator" });
    expect(BAYT.match("https://www.bayt.com/en/uae/jobs/hseq-officer-75514357/?ref=alert")).toEqual({ id: "75514357", url: "https://www.bayt.com/en/uae/jobs/hseq-officer-75514357/", slugTitle: "HSEQ Officer" });
    expect(NAUKRIGULF.match("https://www.naukrigulf.com/hse-officer-jobs-in-dubai-uae-in-sample-co-3-to-5-years-n-jid-291026000200?src=alert")?.id).toBe("291026000200");
    expect(NAUKRIGULF.match("https://www.naukrigulf.com/hse-officer-jobs-in-dubai-uae-in-sample-co-3-to-5-years-n-jid-291026000200")?.slugTitle).toBe("HSE Officer");
    expect(ROZEE.match("https://www.rozee.pk/safety-officer-lahore-jobs-1873154?x=1")).toEqual({ id: "1873154", url: "https://www.rozee.pk/safety-officer-lahore-jobs-1873154" });
    expect(BAYT.match("https://www.bayt.com/en/uae/jobs/")).toBeNull();
  });
  it("unwraps click-tracking links that carry the job address URL-encoded", () => {
    const wrapped = `https://click.example-mailer.com/ls/click?upn=${encodeURIComponent("https://www.gulftalent.com/uae/jobs/safety-officer-512345")}&amp;x=1`;
    expect(findJobLink(wrapped, BOARD_SITES)?.url).toBe("https://www.gulftalent.com/uae/jobs/safety-officer-512345");
    const twice = `https://t.example.com/r?u=${encodeURIComponent(encodeURIComponent("https://sa.indeed.com/viewjob?jk=aaaabbbbccccdddd"))}`;
    expect(findJobLink(twice, BOARD_SITES)?.site.id).toBe("indeed");
    expect(findJobLink("https://example.com/unsubscribe", BOARD_SITES)).toBeNull();
  });
  it("searches Gmail only for these senders, newest days only", () => {
    expect(gmailQueryFor(BOARD_SITES, 15)).toBe("from:(indeed.com OR gulftalent.com OR bayt.com OR naukrigulf.com OR rozee.pk OR rigjobsdirect.com) newer_than:15d");
  });
});

const HTML = `<html><body>
<p>New jobs for "HSE Officer"</p>
<table><tr><td><a href="https://pk.indeed.com/rc/clk?jk=0123456789abcdef&amp;from=ja">HSE Officer</a></td></tr>
<tr><td>Sample Builders Ltd - Karachi, Sindh</td></tr><tr><td>Just posted</td></tr></table>
<table><tr><td><a href="https://www.bayt.com/en/qatar/jobs/safety-engineer-75500001/"><img src="logo.png"></a></td></tr>
<tr><td><a href="https://www.bayt.com/en/qatar/jobs/safety-engineer-75500001/">Safety Engineer</a></td></tr>
<tr><td>Example Energy</td></tr><tr><td>Doha, Qatar</td></tr></table>
<a href="https://pk.indeed.com/jobs?q=hse">See more jobs</a>
<a href="https://www.bayt.com/en/myalerts/">Manage alerts</a>
</body></html>`;

describe("alert email parser (job sites)", () => {
  it("reads cards from the HTML part, across sites", () => {
    expect(parseAlertHtml(HTML, BOARD_SITES)).toEqual([
      { site: "indeed", siteJobId: "0123456789abcdef", title: "HSE Officer", company: "Sample Builders Ltd", location: "Karachi, Sindh", url: "https://pk.indeed.com/viewjob?jk=0123456789abcdef" },
      { site: "bayt", siteJobId: "75500001", title: "Safety Engineer", company: "Example Energy", location: "Doha, Qatar", url: "https://www.bayt.com/en/qatar/jobs/safety-engineer-75500001/" },
    ]);
  });
  it("uses the title from the job address when the link text is only a button", () => {
    const html = `<div><a href="https://www.gulftalent.com/oman/jobs/hse-coordinator-509999">View job</a><p>Sample Oilfield Services</p><p>Muscat, Oman</p></div>`;
    expect(parseAlertHtml(html, BOARD_SITES)[0]).toMatchObject({ title: "HSE Coordinator", company: "Sample Oilfield Services", location: "Muscat, Oman" });
  });
  it("falls back to the plain-text part", () => {
    const text = `Safety Officer\nSample Industries · Lahore\nhttps://www.rozee.pk/safety-officer-lahore-jobs-1873154\n\nHSE Supervisor\nSample Contracting\nDubai, UAE\nApply: https://www.naukrigulf.com/hse-supervisor-jobs-in-dubai-uae-in-sample-contracting-5-to-8-years-n-jid-291026000201\n`;
    const jobs = parseAlertEmail({ html: null, text }, BOARD_SITES);
    expect(jobs.map((j) => [j.site, j.title, j.company, j.location])).toEqual([
      ["rozee", "Safety Officer", "Sample Industries", "Lahore"],
      ["naukrigulf", "HSE Supervisor", "Sample Contracting", "Dubai, UAE"],
    ]);
    expect(parseAlertText("nothing here https://example.com", BOARD_SITES)).toEqual([]);
  });
  it("ignores LinkedIn links (LinkedIn has its own source)", () => {
    expect(parseAlertHtml(`<a href="https://www.linkedin.com/jobs/view/4100000001/">HSE Engineer</a>`, BOARD_SITES)).toEqual([]);
  });
});

function reader(emails: Record<string, { html: string | null; text: string | null; date: string | null }>, seen: string[] = []): GmailAlertReader {
  return {
    async list(q) {
      seen.push(q);
      return Object.keys(emails);
    },
    async get(id) {
      return emails[id];
    },
  };
}

describe("BoardAlertsProvider", () => {
  const reserve = async () => true;
  const OPTS = { maxPages: 1, resultsPerPage: 20 };
  it("is a known source type that the registry builds", () => {
    expect(sourceConfigSchema.safeParse({ provider: "board_alerts" }).success).toBe(true);
    expect(providerFor({ provider: "board_alerts" }, { reserve })?.providerName).toBe("board_alerts");
  });
  it("is skipped (not failed) without Gmail reading", async () => {
    const p = new BoardAlertsProvider({ reserve });
    expect(p.isConfigured()).toBe(false);
    await expect(p.searchJobs([], OPTS)).rejects.toBeInstanceOf(ProviderError);
  });
  it("lists each job once, named by its site, dated by the email", async () => {
    const seen: string[] = [];
    const p = new BoardAlertsProvider({
      reserve,
      gmailAlerts: async () =>
        reader({ m1: { html: HTML, text: null, date: "2026-12-20T08:00:00.000Z" }, m2: { html: HTML, text: null, date: "2026-12-21T08:00:00.000Z" }, m3: { html: "<p>Welcome</p>", text: null, date: null } }, seen),
    });
    const r = await p.searchJobs([], { ...OPTS, maxDaysOld: 10 });
    expect(seen[0]).toContain("newer_than:10d");
    expect(r.jobs).toHaveLength(2);
    expect(r.jobs[0]).toMatchObject({ sourceName: "Indeed", sourceJobId: "indeed:0123456789abcdef", title: "HSE Officer", jobUrl: "https://pk.indeed.com/viewjob?jk=0123456789abcdef", sourceUpdatedAt: "2026-12-20T08:00:00.000Z" });
    expect(r.jobs[1]).toMatchObject({ sourceName: "Bayt", country: "Qatar" });
    expect(r.notes.join(" ")).toMatch(/3 job-site alert emails.*2 jobs listed \(Indeed 1, Bayt 1\)/);
    expect(r.notes.join(" ")).toMatch(/1 alert email had no jobs/);
  });
  it("says what to do when no alert emails arrived", async () => {
    const p = new BoardAlertsProvider({ reserve, gmailAlerts: async () => reader({}) });
    const r = await p.searchJobs([], OPTS);
    expect(r.jobs).toEqual([]);
    expect(r.notes.join(" ")).toMatch(/Turn on job alerts/);
  });
});
