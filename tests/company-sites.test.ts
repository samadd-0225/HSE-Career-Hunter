/** Company career sites, SmartRecruiters, how to apply, live integration status (synthetic fixtures only). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { boardFromUrl, boardLinksInHtml, detectFromName, detectFromUrl, namesMatch, parseCompanyLine, slugCandidates } from "@/lib/sources/detect";
import { CareerSiteProvider, isJobPageUrl, parseSitemap, rankJobPages } from "@/lib/sources/providers/career-site";
import { SmartRecruitersProvider } from "@/lib/sources/providers/smartrecruiters";
import { parseSitemapLines } from "@/lib/sources/robots";
import { applyRoute, applySteps, companyEmails, companyKey, type ApplyJob } from "@/lib/jobs/apply";
import { applyLiveStatus } from "@/lib/integration-live";
import { autoSources } from "@/lib/autopilot/plan";
import { countryCoverage } from "@/lib/sources/coverage";
import { providerFor, sourceConfigSchema } from "@/lib/sources/registry";
import { STARTER_COMPANIES } from "@/lib/sources/starter-companies";
import type { IntegrationStatus } from "@/lib/env";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const text = (body: string, status = 200, type = "text/html") => new Response(body, { status, headers: { "content-type": type } });
let calls: string[] = [];
function mockFetch(handler: (url: string) => Response | Promise<Response>) {
  calls = [];
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    return handler(url);
  });
}
afterEach(() => vi.unstubAllGlobals());
const OPTS = { maxPages: 1, resultsPerPage: 20, maxDaysOld: 15 };
const day = 86_400_000;
const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * day).toISOString();

describe("company lines and job-board addresses", () => {
  it("reads name and address in any order", () => {
    expect(parseCompanyLine("Sample Energy | https://jobs.sample-energy.example/")).toEqual({ name: "Sample Energy", url: "https://jobs.sample-energy.example/" });
    expect(parseCompanyLine("https://careers.example.com/en")).toEqual({ name: null, url: "https://careers.example.com/en" });
    expect(parseCompanyLine("1. Sample Contracting Co")).toEqual({ name: "Sample Contracting Co", url: null });
    expect(parseCompanyLine("careers.example.com, Example Co")?.url).toBe("https://careers.example.com");
    expect(parseCompanyLine("   ")).toBeNull();
  });
  it("knows the public job-board systems", () => {
    expect(boardFromUrl("https://boards.greenhouse.io/samplehse/jobs/123")).toMatchObject({ provider: "greenhouse", board_token: "samplehse" });
    expect(boardFromUrl("https://jobs.eu.lever.co/sample")).toMatchObject({ provider: "lever", site: "sample", region: "eu" });
    expect(boardFromUrl("https://apply.workable.com/sample-co/j/ABC/")).toMatchObject({ provider: "workable", account: "sample-co" });
    expect(boardFromUrl("https://sample.recruitee.com/o/hse")).toMatchObject({ provider: "recruitee", company_slug: "sample" });
    expect(boardFromUrl("https://jobs.smartrecruiters.com/SampleGroup/7438")).toMatchObject({ provider: "smartrecruiters", company_id: "SampleGroup" });
    expect(boardFromUrl("https://careers.example.com/jobs")).toBeNull();
  });
  it("finds a job-board link on a careers page", () => {
    expect(boardLinksInHtml(`<a href="/about">About</a><iframe src="https://apply.workable.com/sample-co/"></iframe>`)).toEqual(["https://apply.workable.com/sample-co/"]);
  });
  it("matches company names loosely but not wrongly", () => {
    expect(namesMatch("Sample Contracting Co", "Sample Contracting Company LLC")).toBe(true);
    expect(namesMatch("Al Sample", "Al-Sample Group")).toBe(true);
    expect(namesMatch("Sample", "Other Company")).toBe(false);
    expect(slugCandidates("Sample & Partners")).toEqual(["sampleandpartners", "sample-and-partners", "sample"]);
  });
});

describe("detecting a company's job system", () => {
  it("uses the job board a careers page links to", async () => {
    mockFetch((u) => (u.endsWith("/robots.txt") ? text("User-agent: *\nAllow: /", 200, "text/plain") : text(`<title>Sample Co | Careers</title><a href="https://apply.workable.com/sampleco/">Open jobs</a>`)));
    const d = await detectFromUrl("https://www.sample-co.example/careers", null);
    expect(d).toMatchObject({ ok: true, config: { provider: "workable", account: "sampleco", company: "Sample Co" } });
  });
  it("falls back to the sitemap for other career sites, keeping the company's path", async () => {
    mockFetch((u) => (u.endsWith("/robots.txt") ? text("", 404) : text("<html><title>Jobs</title></html>")));
    const d = await detectFromUrl("https://careers.brand.example/brand_x/search/?q=hse", "Brand X");
    expect(d).toMatchObject({ ok: true, config: { provider: "career_site", url: "https://careers.brand.example/brand_x/", company: "Brand X" } });
  });
  it("refuses sites whose robots.txt forbids it", async () => {
    mockFetch((u) => (u.endsWith("/robots.txt") ? text("User-agent: *\nDisallow: /", 200, "text/plain") : text("x")));
    const d = await detectFromUrl("https://blocked.example.org/careers", null);
    expect(d.ok).toBe(false);
  });
  it("finds a name on a job board only when the board's own name matches", async () => {
    mockFetch((u) => (u.includes("apply.workable.com/api/v1/widget/accounts/samplecontracting") ? json({ name: "Sample Contracting LLC", jobs: [] }) : json({}, 404)));
    expect(await detectFromName("Sample Contracting")).toMatchObject({ ok: true, config: { provider: "workable", account: "samplecontracting" } });
    mockFetch((u) => (u.includes("apply.workable.com") ? json({ name: "Totally Different", jobs: [] }) : json({}, 404)));
    expect((await detectFromName("Sample Contracting")).ok).toBe(false);
  });
});

const SITEMAP_INDEX = `<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://careers.example.com/sitemap_pages.xml</loc></sitemap><sitemap><loc>https://careers.example.com/sitemap_jobs.xml</loc></sitemap></sitemapindex>`;
const JOB_SITEMAP = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>https://careers.example.com/job/Riyadh-HSE-Engineer/1001/</loc><lastmod>${iso(2)}</lastmod></url>
<url><loc>https://careers.example.com/job/Dubai-Senior-Accountant/1002/</loc><lastmod>${iso(1)}</lastmod></url>
<url><loc>https://careers.example.com/job/London-Safety-Officer/1003/</loc><lastmod>${iso(3)}</lastmod></url>
<url><loc>https://careers.example.com/job/Jeddah-HSE-Officer/1004/</loc><lastmod>${iso(40)}</lastmod></url>
<url><loc>https://careers.example.com/go/Engineering/555/</loc><lastmod>${iso(1)}</lastmod></url>
</urlset>`;
const jobPage = (title: string, city: string, country: string) =>
  `<html><script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "JobPosting", title, datePosted: iso(2), description: "<p>NEBOSH IGC required.</p>", hiringOrganization: { name: "Example Industries" }, jobLocation: { address: { addressLocality: city, addressCountry: country } } })}</script></html>`;

describe("company career site via sitemap and structured data", () => {
  it("reads sitemaps and job addresses", () => {
    expect(parseSitemap(SITEMAP_INDEX).sitemaps).toHaveLength(2);
    expect(parseSitemap(JOB_SITEMAP).urls).toHaveLength(5);
    expect(parseSitemapLines("User-agent: *\nSitemap: https://careers.example.com/sitemap.xml\n")).toEqual(["https://careers.example.com/sitemap.xml"]);
    expect(isJobPageUrl("https://x.example/job/Riyadh-HSE-Engineer/1001/")).toBe(true);
    expect(isJobPageUrl("https://x.example/en-US/External/job/Dubai/HSE-Advisor_R123")).toBe(true);
    expect(isJobPageUrl("https://x.example/go/Engineering/555/")).toBe(false);
    expect(isJobPageUrl("https://x.example/about-us")).toBe(false);
  });
  it("opens HSE pages in the owner's region first, skips other jobs and old pages", () => {
    const ranked = rankJobPages(parseSitemap(JOB_SITEMAP).urls, ["HSE Engineer"], 15).map((e) => e.loc);
    expect(ranked).toEqual(["https://careers.example.com/job/Riyadh-HSE-Engineer/1001/", "https://careers.example.com/job/London-Safety-Officer/1003/"]);
  });
  it("saves the jobs and remembers the pages it read", async () => {
    mockFetch((u) => {
      if (u.endsWith("/robots.txt")) return text("User-agent: *\nDisallow: /admin\nSitemap: https://careers.example.com/sitemap_index.xml", 200, "text/plain");
      if (u.endsWith("sitemap_index.xml")) return text(SITEMAP_INDEX, 200, "application/xml");
      if (u.endsWith("sitemap_pages.xml")) return text(`<urlset><url><loc>https://careers.example.com/about</loc></url></urlset>`, 200, "application/xml");
      if (u.endsWith("sitemap_jobs.xml")) return text(JOB_SITEMAP, 200, "application/xml");
      if (u.includes("/1001/")) return text(jobPage("HSE Engineer", "Riyadh", "SA"));
      if (u.includes("/1003/")) return text(jobPage("Safety Officer", "London", "GB"));
      return text("not found", 404);
    });
    const p = new CareerSiteProvider("https://careers.example.com/", "Example Industries", null, new Set(["https://careers.example.com/job/London-Safety-Officer/1003/"]));
    const r = await p.searchJobs([{ keyword: "HSE Engineer" }], OPTS);
    expect(r.jobs).toHaveLength(1);
    expect(r.jobs[0]).toMatchObject({ title: "HSE Engineer", company: "Example Industries", country: "Saudi Arabia", sourceName: "Company career site", jobUrl: "https://careers.example.com/job/Riyadh-HSE-Engineer/1001/" });
    expect(calls.some((c) => c.includes("/1003/"))).toBe(false); // already read
    expect(calls.some((c) => c.includes("/1002/"))).toBe(false); // accountant, never opened
    expect((r.state?.read_pages as string[])[0]).toBe("https://careers.example.com/job/Riyadh-HSE-Engineer/1001/");
  });
  it("reports a site with no readable sitemap instead of guessing", async () => {
    mockFetch((u) => (u.endsWith("/robots.txt") ? text("", 404) : text("nope", 404)));
    const p = new CareerSiteProvider("https://nositemap.example.com/", null);
    expect((await p.healthCheck()).ok).toBe(false);
    await expect(p.searchJobs([], OPTS)).rejects.toThrow(/sitemap/);
  });
});

describe("SmartRecruiters", () => {
  it("lists postings, then reads details for HSE ones only", async () => {
    mockFetch((u) => {
      if (u.includes("/postings?")) return json({ totalFound: 2, content: [{ id: "111", name: "HSE Officer", company: { name: "Sample Group" }, releasedDate: iso(2), location: { city: "Doha", country: "qa" } }, { id: "222", name: "Accountant", releasedDate: iso(1), location: { city: "Doha", country: "qa" } }] });
      if (u.endsWith("/postings/111")) return json({ id: "111", name: "HSE Officer", releasedDate: iso(2), location: { city: "Doha", country: "qa" }, applyUrl: "https://jobs.smartrecruiters.com/SampleGroup/111-hse-officer?oga=true", jobAd: { sections: { jobDescription: { title: "Job Description", text: "<p>Site safety.</p>" } } } });
      return json({}, 404);
    });
    const r = await new SmartRecruitersProvider("SampleGroup", null).searchJobs([{ keyword: "HSE Officer" }], OPTS);
    expect(calls[0]).toContain("releasedAfter=");
    expect(calls.some((c) => c.endsWith("/postings/222"))).toBe(false);
    expect(r.jobs).toHaveLength(1);
    expect(r.jobs[0]).toMatchObject({ title: "HSE Officer", country: "Qatar", jobUrl: "https://jobs.smartrecruiters.com/SampleGroup/111-hse-officer?oga=true", sourceJobId: "SampleGroup:111" });
    expect(r.jobs[0].description).toContain("Site safety.");
  });
  it("registry accepts the new source types", () => {
    expect(sourceConfigSchema.safeParse({ provider: "smartrecruiters", company_id: "SampleGroup" }).success).toBe(true);
    expect(sourceConfigSchema.safeParse({ provider: "career_site", url: "https://careers.example.com/" }).success).toBe(true);
    expect(providerFor({ provider: "career_site", url: "https://careers.example.com/", company: undefined }, { reserve: async () => true, sourceState: { read_pages: ["a"] } })?.providerName).toBe("career_site");
  });
});

const baseJob: ApplyJob = { id: "j1", company: "Sample Contracting LLC", description: "Great role.", application_email: null, source_kind: "api", source_name: "Jooble (SA)", job_url: "https://sa.jooble.org/desc/1" };

describe("how to apply", () => {
  it("uses the advert's email first, then a contact", () => {
    expect(applyRoute({ ...baseJob, description: "Send CV to hr@sample.example" })).toMatchObject({ kind: "email", email: "hr@sample.example", from: "advert" });
    expect(applyRoute(baseJob, ["recruit@sample.example"])).toMatchObject({ kind: "email", from: "contact" });
  });
  it("reuses the email the same company gave in another advert, and says so", () => {
    const other = { ...baseJob, id: "j2", company: "Sample Contracting", description: "Apply: careers@sample.example" };
    const map = companyEmails([baseJob, other]);
    const r = applyRoute(baseJob, [], map);
    expect(r).toMatchObject({ kind: "email", email: "careers@sample.example", from: "company", companyJobId: "j2" });
    expect(applySteps(r)[0]).toMatch(/another of its adverts/);
    expect(companyKey("Confidential")).toBeNull();
  });
  it("company-site jobs get site steps, board jobs get board steps", () => {
    const site = applyRoute({ ...baseJob, company: "Example Industries", source_kind: "career_page", source_name: "Company career site", job_url: "https://careers.example.com/job/1" });
    expect(site.kind).toBe("company_site");
    expect(applySteps(site).join(" ")).toMatch(/company's own careers site/);
    expect(applyRoute({ ...baseJob, company: "Other" })).toMatchObject({ kind: "job_board", site: "Jooble" });
    expect(applyRoute({ ...baseJob, company: null, job_url: null }).kind).toBe("unknown");
  });
});

describe("integration status from real runs", () => {
  const items: IntegrationStatus[] = [
    { key: "jooble", name: "Jooble API", state: "configured", detail: "Keys set.", phase: 2, envVars: [] },
    { key: "adzuna", name: "Adzuna API", state: "configured", detail: "Keys set.", phase: 2, envVars: [] },
    { key: "scheduler", name: "Scheduler", state: "configured", detail: "x", phase: 3, envVars: [] },
  ];
  it("shows Working after a recent success, and failing after errors", () => {
    const now = Date.now();
    const out = applyLiveStatus(items, [{ provider_name: "jooble", last_success_at: new Date(now - 3_600_000).toISOString() }, { provider_name: "adzuna", last_error: "HTTP 401", enabled: true }], [{ trigger: "scheduled", status: "succeeded", started_at: new Date(now - 600_000).toISOString() }], now);
    expect(out.map((i) => i.state)).toEqual(["connected", "failing", "connected"]);
    expect(out[0].detail).toMatch(/Working: 1 search/);
  });
  it("keeps 'key set' until anything has run", () => {
    expect(applyLiveStatus(items, [], [])[0].state).toBe("configured");
  });
});

describe("Gulf countries without their own Jooble key", () => {
  it("are searched through the UAE key by place name", () => {
    const p = autoSources(["Saudi Arabia", "United Arab Emirates", "Qatar", "Oman", "Bahrain", "Kuwait", "Pakistan"], { joobleRegions: ["ae", "pk", "sa"], adzunaConfigured: false, adzunaCountries: {} });
    const jooble = p.sources.filter((s) => s.provider === "jooble");
    expect(jooble).toContainEqual({ provider: "jooble", region: "ae", location: "Qatar" });
    expect(jooble).toContainEqual({ provider: "jooble", region: "ae", location: "Bahrain" });
    expect(jooble.filter((s) => "location" in s && s.location)).toHaveLength(4);
    const cov = countryCoverage(["Qatar"], [{ provider_name: "jooble", display_name: "Jooble (AE) · Qatar", enabled: true, configuration: { region: "ae", location: "Qatar" } }]);
    expect(cov[0].level).toBe("good");
  });
  it("starter companies all have evidence and https addresses", () => {
    for (const c of STARTER_COMPANIES) {
      expect(c.url.startsWith("https://")).toBe(true);
      expect(c.evidence.length).toBeGreaterThan(10);
    }
  });
});

describe("Oracle careers, RigJobsDirect, feeds", () => {
  it("reads an Oracle careers address and searches it", async () => {
    const { OracleCxProvider, oracleSiteFromUrl } = await import("@/lib/sources/providers/oracle-cx");
    const url = "https://fa-sample-saasfaprod1.fa.ocs.oraclecloud.com:443/hcmUI/CandidateExperience/en/sites/CX_1001";
    expect(oracleSiteFromUrl(url)).toEqual({ host: "fa-sample-saasfaprod1.fa.ocs.oraclecloud.com", site: "CX_1001" });
    expect(boardFromUrl(url, "Sample Energy")).toMatchObject({ provider: "oracle_cx", site: "CX_1001", company: "Sample Energy" });
    mockFetch((u) =>
      u.includes("keyword%3DHSE") || u.includes("keyword%3DSafety")
        ? json({ items: [{ TotalJobsCount: 2, requisitionList: [{ Id: "5001", Title: "HSE Officer", PostedDate: iso(3).slice(0, 10), PrimaryLocation: "Abu Dhabi, United Arab Emirates" }, { Id: "5002", Title: "Safety Engineer", PostedDate: iso(4).slice(0, 10), PrimaryLocation: "Abu Dhabi, United Arab Emirates" }] }] })
        : json({ items: [{ TotalJobsCount: 0, requisitionList: [] }] }),
    );
    const p = new OracleCxProvider("fa-sample-saasfaprod1.fa.ocs.oraclecloud.com", "CX_1001", "Sample Energy");
    const r = await p.searchJobs([{ keyword: "HSE Officer" }], OPTS);
    expect(calls[0]).toContain("/hcmRestApi/resources/11.13.18.05/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList&finder=findReqs");
    expect(r.jobs.map((j) => j.title)).toEqual(["HSE Officer", "Safety Engineer"]);
    expect(r.jobs[0]).toMatchObject({ company: "Sample Energy", country: "United Arab Emirates", jobUrl: "https://fa-sample-saasfaprod1.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/5001" });
  });
  it("reads RigJobsDirect job links in alert emails", async () => {
    const { RIGJOBSDIRECT, BOARD_SITES, parseAlertHtml } = await import("@/lib/alerts/job-alerts");
    expect(RIGJOBSDIRECT.match("https://rigjobsdirect.com/jobs/sample-energy-hse-officer-tm0yp7w?utm_source=x")).toEqual({ id: "tm0yp7w", url: "https://rigjobsdirect.com/jobs/sample-energy-hse-officer-tm0yp7w" });
    expect(parseAlertHtml(`<a href="https://rigjobsdirect.com/jobs/sample-energy-hse-officer-tm0yp7w">HSE Officer</a><p>Sample Energy</p><p>Abu Dhabi, UAE</p>`, BOARD_SITES)[0]).toMatchObject({ site: "rigjobsdirect", title: "HSE Officer", company: "Sample Energy" });
  });
  it("job-board feeds: 'Title at Company' and 'City, Country · Full-time'", async () => {
    const { RssProvider } = await import("@/lib/sources/providers/rss");
    mockFetch((u) =>
      u.endsWith("/robots.txt")
        ? text("", 404)
        : text(`<?xml version="1.0"?><rss version="2.0"><channel><title>Jobs</title><item><title>HSE Supervisor at Sample Power</title><link>https://feed.example/jobs/hse-supervisor-abc1234</link><guid>abc1234</guid><pubDate>${new Date(Date.now() - day).toUTCString()}</pubDate><description>Riyadh, Saudi Arabia · Full-time</description></item><item><title>Accountant at Other Co</title><link>https://feed.example/jobs/acc-1</link><guid>acc1</guid><description>Paris, France · Full-time</description></item></channel></rss>`, 200, "application/rss+xml"),
    );
    const r = await new RssProvider("https://feed.example/rss.xml", "Sample Feed").searchJobs([{ keyword: "HSE Engineer" }], OPTS);
    expect(r.jobs).toHaveLength(1);
    expect(r.jobs[0]).toMatchObject({ title: "HSE Supervisor", company: "Sample Power", location: "Riyadh, Saudi Arabia", country: "Saudi Arabia", sourceName: "Sample Feed" });
  });
  it("WordPress-style /career/<title> pages count as job pages", () => {
    expect(isJobPageUrl("https://sample.example/career/hse-officer-wind-project/")).toBe(true);
    expect(isJobPageUrl("https://sample.example/career/")).toBe(false);
  });
  it("autopilot adds the RigJobsDirect feed", () => {
    const p = autoSources(["Saudi Arabia"], { joobleRegions: [], adzunaConfigured: false, adzunaCountries: {} });
    expect(p.sources).toContainEqual({ provider: "rss", url: "https://rigjobsdirect.com/rss.xml", label: "RigJobsDirect" });
  });
});
