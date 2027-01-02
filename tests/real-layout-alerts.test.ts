/** Layouts seen in real alert emails, rebuilt with made-up jobs, companies, ids and tokens. */
import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { ADZUNA_ALERTS, BOARD_SITES, JOBSTREET, otherAlertsQuery, parseAlertEmail, parseAlertHtml, parseUnknownAlert, postedDate, SEEK } from "@/lib/alerts/job-alerts";
import { LINKEDIN_ALERT_QUERY, parseAlertText as linkedInText } from "@/lib/linkedin/alerts";
import { BOARD_ALERT_EMAILS_PER_RUN, BoardAlertsProvider } from "@/lib/sources/providers/board-alerts";
import { getMessageBodies } from "@/lib/gmail/client";
import type { GmailAlertReader } from "@/lib/sources/common";

const read = (html: string) => parseAlertHtml(html, BOARD_SITES);
const row = (j: ReturnType<typeof read>[number]) => [j.title, j.company, j.location, j.url];
const MAIL_DATE = "2027-01-02T08:00:00.000Z";

describe("alert emails that list whole cards inside one link", () => {
  it("Jooble: pay, company and place, advert text; the link is the public job page", () => {
    const card = (id: string, pay: string, who: string) =>
      `<a href="https://ae.jooble.org/away/${id}?ed=1&amp;token=SECRET"><table><tr><td><h2>HSE Officer</h2></td></tr><tr><td>${pay}<p>${who} • Abu Dhabi</p><p>We are looking for an HSE Officer to join our team at a sample site...</p>✅ Suggested</td></tr></table></a>`;
    const jobs = read(card("-2400000000000000001", "", "Via Sample Intl") + card("2400000000000000002", "<p>AED4500</p>", "Example Works LLC") + `<a href="https://ae.jooble.org/redir/alertview-from-letter/ABC/0?token=SECRET">Review all new jobs</a>`);
    expect(jobs.map(row)).toEqual([
      ["HSE Officer", "Via Sample Intl", "Abu Dhabi", "https://ae.jooble.org/desc/-2400000000000000001"],
      ["HSE Officer", "Example Works LLC", "Abu Dhabi", "https://ae.jooble.org/desc/2400000000000000002"],
    ]);
    expect(jobs[0].country).toBe("United Arab Emirates");
  });
  it("Jooble's daily summary holds counts, not jobs", () => {
    const html = `<a href="https://qa.jooble.org/redir/alertview-from-letter/ABC/0?token=S"><div>17 new jobs</div><h2>Hse engineer</h2><p>Qatar, 40 km</p></a>`;
    expect(read(html)).toEqual([]);
  });
  it("GulfTalent: no login token is kept in the link", () => {
    const html = `<a href="https://www.gulftalent.com/saudi-arabia/jobs/senior-environmental-engineer-600001?jwt=SECRET"><p>Senior Environmental Engineer</p><p>Sample Consulting</p><p>Khobar, Saudi Arabia</p><p>Today</p><p>Apply now</p></a>`;
    expect(read(html).map(row)).toEqual([["Senior Environmental Engineer", "Sample Consulting", "Khobar, Saudi Arabia", "https://www.gulftalent.com/saudi-arabia/jobs/senior-environmental-engineer-600001"]]);
  });
  it("Bayt: city and country in neighbouring cells", () => {
    const html = `<a href="https://www.bayt.com/en/uae/jobs/hsse-officer-5500001/?utm_source=x"><table><tr><td>HSSE Officer</td></tr><tr><td>Sample Group</td></tr><tr><td>Dubai •</td><td>UAE</td></tr><tr><td>2 days ago • Easy Apply</td></tr></table></a>`;
    expect(read(html)[0]).toMatchObject({ title: "HSSE Officer", company: "Sample Group", location: "Dubai • UAE", posted: "2 days ago" });
  });
  it("Glassdoor: the company comes first", () => {
    const html = `<a href="https://www.glassdoor.com/partner/jobListing.htm?pos=101&amp;jobListingId=1010000000001&amp;jrtk=S"><p><span>Example Builders</span><span>2.8 ★</span></p><p>Safety Officer</p><p>Karachi</p><p>Easy Apply</p><p>2d</p></a>`;
    expect(read(html)[0]).toMatchObject({ title: "Safety Officer", company: "Example Builders", location: "Karachi", posted: "2d", url: "https://www.glassdoor.com/job-listing/j?jl=1010000000001" });
  });
  it("NaukriGulf: twice-encoded links, experience skipped, old posting dates kept", () => {
    const page = "https://www.naukrigulf.com/hse-officer-jobs-in-jeddah-saudi-arabia-in-sample-3-to-8-years-n-jid-170926000001?utm_medium=email";
    const href = `https://ccs-tracking.naukrigulf.com?data=%7B%7D&redirect=${encodeURIComponent(`https://www.naukrigulf.com/login?rUrl=${encodeURIComponent(page)}`)}`;
    const html = `<a href="${href}"><p>HSE Officer</p><p>Sample Holding</p><p>3 - 8 Years</p><p>Jeddah - Saudi Arabia</p><p>17 Sep</p></a>`;
    expect(read(html)[0]).toMatchObject({ company: "Sample Holding", location: "Jeddah - Saudi Arabia", siteJobId: "170926000001", posted: "17 Sep" });
  });
});

describe("alert emails with a button under each job", () => {
  it("beBee: base64 links, title and company above the button", () => {
    const link = (slug: string) => `https://bebee.com/api/t/c/${Buffer.from(JSON.stringify({ m: "x", url: `https://bebee.com/pk/jobs/${slug}?utm_source=bebee` })).toString("base64url")}`;
    const html = `<a href="${link("")}">beBee</a><p>20 new jobs</p><p>Hi there,</p><p>We found 20 new opportunities:</p>
      <div>HSE Lead</div><div>Sample International · Karachi</div><a href="${link("hse-lead-sample-karachi--t7xk-1000000001")}">View job</a>
      <div>HEALTH &amp; SAFETY OFFICER</div><div>Example Ltd. · Karachi</div><a href="${link("health-safety-officer--ss-pk-abc001")}">View job</a>`;
    expect(read(html).map(row)).toEqual([
      ["HSE Lead", "Sample International", "Karachi", "https://bebee.com/pk/jobs/hse-lead-sample-karachi--t7xk-1000000001"],
      ["HEALTH & SAFETY OFFICER", "Example Ltd.", "Karachi", "https://bebee.com/pk/jobs/health-safety-officer--ss-pk-abc001"],
    ]);
  });
  it("JobLeads: the employer named in a re-posted title", () => {
    const html = `<p>New jobs for 2 January</p><p>Most relevant results based on your search for 'Safety Officer'</p>
      <div>Assistant Manager HSE Job in Lahore | Sample Foods Sample Foods (Sample Group)</div><div>Reposting Agency</div><div>•</div><div>Lahore | On-site</div><div>•</div><div>PKR 1,800,000 - 3,000,000 | Full-time</div>
      <a href="https://www.jobleads.com/pk/job/assistant-manager-hse--lahore--e017c3d65626118c04558de2?kuuid=SECRET">View job</a>`;
    expect(read(html).map(row)).toEqual([["Assistant Manager HSE", "Sample Foods (Sample Group)", "Lahore", "https://www.jobleads.com/pk/job/assistant-manager-hse--lahore--e017c3d65626118c04558de2"]]);
  });
});

describe("other known layouts", () => {
  it("company career sites: 'Title - Place' links, country codes written out", () => {
    const html = `Your Job Alert matched: <a href="https://careers.ke.com.pk/?from=email">careers.ke.com.pk</a><br/>
      <a class="agentjoblink" href="https://careers.ke.com.pk/job/Karachi-Assistant-Manager-HSE/1300000001/?from=email&refid=1&eid=SECRET">Assistant Manager HSE - Karachi, PK</a><br/>
      <a href="https://jobs.sample.com/sample/job/Riyadh-HSE-Engineer/1400000002/?eid=S">Engineer, HSE - Riyadh, Saudi Arabia</a><br/>
      <a href="https://careers.acwapower.com/job/HSE-Lead/1300000003/?eid=S">HSE Lead - SA</a>`;
    expect(read(html).map(row)).toEqual([
      ["Assistant Manager HSE", "K-Electric", "Karachi, Pakistan", "https://careers.ke.com.pk/job/Karachi-Assistant-Manager-HSE/1300000001/"],
      ["Engineer, HSE", "Sample", "Riyadh, Saudi Arabia", "https://jobs.sample.com/sample/job/Riyadh-HSE-Engineer/1400000002/"],
      ["HSE Lead", "ACWA Power", "Saudi Arabia", "https://careers.acwapower.com/job/HSE-Lead/1300000003/"],
    ]);
  });
  it("Adzuna, with badges between title and company", () => {
    const html = `<h2><a href="https://www.adzuna.com.au/land/ad/6000000001?v=S&amp;se=S">Site Safety Advisor</a></h2><span>TOP MATCH</span> <span>NEW</span><p>Sample Group - Hendra, Queensland - 70,000 to 85,000<br><a href="https://www.adzuna.com.au/land/ad/6000000001?v=S">more details »</a></p>`;
    expect(read(html).map(row)).toEqual([["Site Safety Advisor", "Sample Group", "Hendra, Queensland", "https://www.adzuna.com.au/details/6000000001"]]);
    expect(ADZUNA_ALERTS.match("https://www.adzuna.com.au/search?q=safety")).toBeNull();
  });
  it("Indeed: compressed tracking links", () => {
    const wrap = gzipSync(JSON.stringify({ u: "https://pk.indeed.com/rc/clk?jk=00112233445566aa&from=x" })).toString("base64url");
    expect(wrap.startsWith("H4sI")).toBe(true);
    const html = `<a href="https://cts.indeed.com/v3/${wrap}/sig">HSE Officer</a><div>Sample Hospital · Karachi</div>`;
    expect(read(html).map(row)).toEqual([["HSE Officer", "Sample Hospital", "Karachi", "https://pk.indeed.com/viewjob?jk=00112233445566aa"]]);
    expect(read(`<a href="https://cts.indeed.com/v3/H4sIbroken-broken-broken-broken">HSE Officer</a>`)).toEqual([]);
  });
  it("LinkedIn's text part, with its badge lines", () => {
    const text = `Manager QHSE\nSample Group\nLahore, Pakistan\n\nThis company is actively hiring\nApply with resume & profile\nView job: https://www.linkedin.com/comm/jobs/view/4100000001/?trackingId=S\n`;
    expect(linkedInText(text)[0]).toMatchObject({ title: "Manager QHSE", company: "Sample Group", location: "Lahore, Pakistan" });
    expect(LINKEDIN_ALERT_QUERY).toContain("-subject:application");
  });
  it("JobStreet and SEEK job links", () => {
    expect(JOBSTREET.match("https://sg.jobstreet.com/job/80000001?tracking=x")).toEqual({ id: "sg:80000001", url: "https://sg.jobstreet.com/job/80000001", country: "Singapore" });
    expect(JOBSTREET.match("https://id.jobstreet.com/id/job/80000002")).toMatchObject({ id: "id:80000002", country: "Indonesia" });
    expect(JOBSTREET.match("https://www.jobstreet.com.my/job/80000003")).toMatchObject({ url: "https://my.jobstreet.com/job/80000003", country: "Malaysia" });
    expect(SEEK.match("https://www.seek.com.au/job/80000004?ref=x")?.url).toBe("https://www.seek.com.au/job/80000004");
  });
});

describe("posting dates written on a card", () => {
  it.each([
    ["Just posted", "2027-01-02"],
    ["13h", "2027-01-02"],
    ["Yesterday", "2027-01-01"],
    ["3d", "2026-12-30"],
    ["30+ days ago", "2026-12-03"],
    ["2 weeks ago", "2026-12-19"],
    ["17 Sep", "2026-09-17"],
  ])("%s", (posted, day) => expect(postedDate(posted, MAIL_DATE)?.slice(0, 10)).toBe(day));
  it("says nothing without a date", () => {
    expect(postedDate(undefined, MAIL_DATE)).toBeNull();
    expect(postedDate("3d", null)).toBeNull();
  });
});

describe("alert emails from sites without their own reader", () => {
  it("takes only links that are HSE job titles", () => {
    const html = `<a href="https://www.gulfjobs.com/job/hse-officer-123?utm_source=mail">HSE Officer</a><p>Sample Trading LLC</p><p>Doha, Qatar</p>
      <a href="https://www.gulfjobs.com/job/accountant-9">Accountant</a><p>Sample Trading LLC</p>
      <a href="https://www.gulfjobs.com/hse-jobs">HSE Officer jobs in Qatar</a>
      <a href="https://www.gulfjobs.com/x">Your HSE Officer alert is active</a>`;
    const jobs = parseUnknownAlert({ html, from: "GULF JOBS <support@gulfjobs.com>" });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ siteName: "GulfJobs", title: "HSE Officer", company: "Sample Trading LLC", location: "Doha, Qatar", url: "https://www.gulfjobs.com/job/hse-officer-123" });
  });
  it("reads a title above a 'View job' button", () => {
    const html = `<p>Hello,</p><p>Safety Supervisor</p><p>Example Contracting</p><p>Muscat, Oman</p><a href="https://click.example.com/abc">View job</a>`;
    expect(parseUnknownAlert({ html, from: "alerts@jobs.example.com" })[0]).toMatchObject({ siteName: "jobs.example.com (job alert)", title: "Safety Supervisor", company: "Example Contracting", location: "Muscat, Oman" });
  });
  it("Google job alerts: whole cards, the same job once although its link changes", () => {
    const card = (t: string) => `<a href="https://notifications.googleapis.com/email/redirect?t=${t}"><table><tr><td>S</td><td><span>HSE Engineer</span><div>Sample Partners</div><div><span>Lahore, Pakistan</span></div><div>via Sampleboard.com</div><div><span>9 Dec</span><span>Full-time</span></div></td></tr></table></a>`;
    const html = `<a href="https://notifications.googleapis.com/email/redirect?t=h"><span>HSE engineer jobs in lahore</span></a>${card("a")}${card("b")}`;
    const jobs = parseUnknownAlert({ html, from: "Job alerts from Google <notify-noreply@google.com>" });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ title: "HSE Engineer", company: "Sample Partners", location: "Lahore, Pakistan", posted: "9 Dec" });
  });
  it("Google Alerts: job pages only, not news", () => {
    const html = `<a href="https://www.google.com/url?rct=j&amp;url=https://www.example.com/careers/hse-manager-doha&amp;ct=ga">HSE Manager - Doha</a>
      <a href="https://www.google.com/url?url=https://news.example.com/2027/safety-officer-award">Safety Officer wins award</a>`;
    expect(parseUnknownAlert({ html, from: "Google Alerts <googlealerts-noreply@google.com>" }).map((j) => j.url)).toEqual(["https://www.example.com/careers/hse-manager-doha"]);
  });
  it("searches by alert subject, never the user's own applications", () => {
    const q = otherAlertsQuery(15);
    expect(q).toContain('subject:"new jobs"');
    expect(q).toContain("-subject:application");
    expect(q).toContain("newer_than:15d");
  });
});

describe("BoardAlertsProvider with many senders", () => {
  const html = (id: string) => `<a href="https://www.mustakbil.com/jobs/job/${id}">HSE Officer ${id}</a><p>Sample · Karachi</p>`;
  const OPTS = { maxPages: 1, resultsPerPage: 20, maxDaysOld: 15 };
  function gmail(lists: Record<string, string[]>, opened: string[]): () => Promise<GmailAlertReader> {
    return async () => ({
      list: async (q) => Object.entries(lists).find(([k]) => q.startsWith(`from:(${k}`))?.[1] ?? [],
      get: async (id) => {
        opened.push(id);
        return { html: html(id), text: null, date: MAIL_DATE, from: "x@mustakbil.com" };
      },
    });
  }
  it("gives every site its turn and never opens an email twice", async () => {
    const daily = Array.from({ length: 50 }, (_, i) => `${100000 + i}`);
    const lists = { "jooble.org": daily, "jobs2web.com": ["900001", "900002"] };
    const opened: string[] = [];
    const reserve = async () => true;
    const first = await new BoardAlertsProvider({ reserve, gmailAlerts: gmail(lists, opened) }).searchJobs([], OPTS);
    expect(opened).toHaveLength(BOARD_ALERT_EMAILS_PER_RUN);
    expect(opened).toEqual(expect.arrayContaining(["900001", "900002"]));
    expect(first.notes.join(" ")).toMatch(/12 more emails will be read/);
    await new BoardAlertsProvider({ reserve, gmailAlerts: gmail(lists, opened), sourceState: first.state }).searchJobs([], OPTS);
    expect(opened).toHaveLength(52);
    expect(new Set(opened).size).toBe(52);
  });
  it("uses the ids of the sites' own searches, so a job found both ways is saved once", () => {
    const p = new BoardAlertsProvider({ reserve: async () => true });
    const job = p.normaliseJob({ site: "jooble", siteJobId: "-24", title: "HSE Officer", company: "Sample", location: "Al Ruwais", url: "https://ae.jooble.org/desc/-24", country: "United Arab Emirates", posted: "3d", alertDate: MAIL_DATE });
    expect(job).toMatchObject({ sourceName: "Jooble", sourceJobId: "-24", country: "United Arab Emirates", postedAt: "2026-12-30T08:00:00.000Z" });
  });
});

it("Gmail messages come with their sender", async () => {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ internalDate: "1798880000000", payload: { mimeType: "text/plain", headers: [{ name: "From", value: "A <a@jobs.example.com>" }], body: { data: Buffer.from("hi").toString("base64url") } } })));
  await expect(getMessageBodies("t", "abc")).resolves.toMatchObject({ text: "hi", from: "A <a@jobs.example.com>" });
  vi.unstubAllGlobals();
});

it("keeps known senders' marketing mail out of the general reader", async () => {
  const mail = { html: `<a href="https://cts.indeed.com/v3/x">HSE Officer</a>`, text: null, date: MAIL_DATE, from: "donotreply@indeed.com" };
  const r = await new BoardAlertsProvider({ reserve: async () => true, gmailAlerts: async () => ({ list: async () => ["a"], get: async () => mail }) }).searchJobs([], { maxPages: 1, resultsPerPage: 1 });
  expect(parseAlertEmail(mail, BOARD_SITES)).toEqual([]);
  expect(r.jobs).toEqual([]);
});
