/** careers-page.com (Manatal), SelectMinds, one-file job lists, blocked sites (synthetic fixtures only). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { boardFromUrl, detectFromUrl } from "@/lib/sources/detect";
import { ManatalProvider, manatalSlugFromUrl } from "@/lib/sources/providers/manatal";
import { relativeDate, SelectMindsProvider, selectMindsJobLinks } from "@/lib/sources/providers/selectminds";
import { feedJobs, jobFeedLinksInHtml, JsonFeedProvider } from "@/lib/sources/providers/json-feed";
import { CareerSiteProvider } from "@/lib/sources/providers/career-site";
import { providerFor, sourceConfigSchema } from "@/lib/sources/registry";
import { NO_QUOTA } from "@/lib/sources/common";
import { STARTER_COMPANIES } from "@/lib/sources/starter-companies";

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
const Q = [{ keyword: "HSE Officer" }];

describe("careers-page.com (Manatal)", () => {
  it("reads the page name from the address", () => {
    expect(manatalSlugFromUrl("https://careers-page.com/sample-agency/")).toBe("sample-agency");
    expect(manatalSlugFromUrl("https://www.careers-page.com/sampleagency/job/AB12CD34")).toBe("sampleagency");
    expect(manatalSlugFromUrl("https://example.com/sampleagency")).toBeNull();
    expect(boardFromUrl("https://careers-page.com/sampleagency/", "Sample Agency")).toEqual({ provider: "manatal", slug: "sampleagency", company: "Sample Agency" });
  });

  it("uses the current jobs feed, with the posting date from each relevant post", async () => {
    mockFetch((u) => {
      if (u.includes("/open/v1/career-pages/sampleagency/job-posts"))
        return json({
          items: [
            { id: "11111111-1111-1111-1111-111111111111", status: "published", location: { country: "Qatar", city: "Doha" }, translations: [{ language_code: "en", name: "HSE Officer", description: "<p>NEBOSH IGC required</p>" }] },
            { id: "22222222-2222-2222-2222-222222222222", status: "published", location: { country: "Pakistan", city: "Karachi" }, translations: [{ language_code: "en", name: "Bank Teller", description: "" }] },
          ],
          total: 2,
          pages: 1,
        });
      if (u.includes("/open/v1/job-posts/11111111")) return json({ id: "11111111-1111-1111-1111-111111111111", published_at: "2026-12-15T08:00:00Z" });
      return json({}, 404);
    });
    const p = new ManatalProvider("sampleagency", "Sample Agency");
    const r = await p.searchJobs(Q, OPTS);
    expect(r.jobs).toHaveLength(1);
    expect(r.jobs[0]).toMatchObject({ title: "HSE Officer", company: "Sample Agency", country: "Qatar", city: "Doha", postedAt: "2026-12-15T08:00:00.000Z", jobUrl: "https://sampleagency.careers-page.com/jobs/11111111-1111-1111-1111-111111111111" });
    expect(r.jobs[0].description).toContain("NEBOSH");
    expect(calls[0]).toMatch(/size=250&created_at__gte=\d{2}-\d{2}-\d{4}/);
  });

  it("falls back to the older feed for older career pages", async () => {
    mockFetch((u) => {
      if (u.includes("/open/v1/career-pages/")) return json({ code: "CAREER_PAGE_NOT_FOUND" }, 404);
      if (u.includes("/open/v3/career-page/oldagency/jobs/"))
        return json({ count: 1, results: [{ id: 9, hash: "AB12CD34", position_name: "Project Safety Officer", description: "<p>Qatar project</p>", city: "Doha", country: "Qatar", location_display: "Doha, Qatar", contract_details: "full_time" }] });
      return json({}, 404);
    });
    const p = new ManatalProvider("oldagency", "Old Agency");
    const health = await p.healthCheck();
    expect(health.ok).toBe(true);
    const r = await p.searchJobs(Q, OPTS);
    expect(r.jobs[0]).toMatchObject({ title: "Project Safety Officer", jobUrl: "https://www.careers-page.com/oldagency/job/AB12CD34", country: "Qatar", employmentType: "full time" });
    expect(calls.some((c) => /created_at__gte=\d{4}-\d{2}-\d{2}/.test(c))).toBe(true);
  });

  it("says clearly when the page name doesn't exist", async () => {
    mockFetch(() => json({ code: "CAREER_PAGE_NOT_FOUND" }, 404));
    await expect(new ManatalProvider("nosuchagency", null).healthCheck()).rejects.toThrow(/no careers-page.com page called "nosuchagency"/);
  });
});

describe("SelectMinds job sites", () => {
  const host = "sample.referrals.selectminds.com";
  const page = (title: string, loc: string, posted: string) =>
    `<h1 class="title"> ${title} </h1><h4 class="primary_location"><a href="#"><span>&#128269;</span> ${loc} </a></h4><dd class="job_post_date"><span class="field_value">${posted}</span></dd><dd class="job_external_id"><span class="field_value">0042</span></dd><div class="job_description"><p>Lead site safety.</p></div><div class="job_inside_info"></div>`;

  it("finds job links and reads relative dates", () => {
    const html = `<a href="https://${host}/jobs/hse-advisor-11653">x</a><a href="https://${host}/jobs/11653/other-jobs-matching/location-only">y</a><a href="https://${host}/jobs/accountant-i-12307">z</a>`;
    expect(selectMindsJobLinks(html, host)).toEqual([`https://${host}/jobs/hse-advisor-11653`, `https://${host}/jobs/accountant-i-12307`]);
    const now = Date.parse("2026-12-21T00:00:00Z");
    expect(relativeDate("6 days ago", now)).toBe("2026-12-15T00:00:00.000Z");
    expect(relativeDate("Today", now)).toBe("2026-12-21T00:00:00.000Z");
    expect(relativeDate("sometime", now)).toBeNull();
    expect(relativeDate("Nov 26, 2026", now)?.slice(0, 7)).toBe("2026-11");
    expect(boardFromUrl(`https://${host}/`, "Sample")).toEqual({ provider: "selectminds", host, company: "Sample" });
  });

  it("opens only HSE-looking jobs from the latest-jobs lists and remembers them", async () => {
    mockFetch((u) => {
      if (u.endsWith("/robots.txt")) return text("User-agent: *\nDisallow:", 200, "text/plain");
      if (u.endsWith("/latest-jobs") || u === `https://${host}/` || u.endsWith("/hot-jobs")) return text(`<a href="https://${host}/jobs/hse-advisor-11653">a</a><a href="https://${host}/jobs/accountant-i-12307">b</a>`);
      if (u.endsWith("/jobs/hse-advisor-11653")) return text(page("HSE Advisor", "Abu Dhabi, United Arab Emirates", "2 days ago"));
      return text("no", 404);
    });
    const p = new SelectMindsProvider(host, "Sample Contractor");
    const r = await p.searchJobs(Q, OPTS);
    expect(r.jobs).toHaveLength(1);
    expect(r.jobs[0]).toMatchObject({ title: "HSE Advisor", company: "Sample Contractor", jobUrl: `https://${host}/jobs/hse-advisor-11653`, sourceJobId: `${host}:11653` });
    expect(r.jobs[0].location).toBe("Abu Dhabi, United Arab Emirates");
    expect(r.jobs[0].postedAt).not.toBeNull();
    expect(calls.some((c) => c.includes("accountant"))).toBe(false);
    expect(r.state).toEqual({ read_pages: [`https://${host}/jobs/hse-advisor-11653`] });
    const again = providerFor({ provider: "selectminds", host, company: "Sample Contractor" }, { ...NO_QUOTA, sourceState: r.state });
    const r2 = await again!.searchJobs(Q, OPTS);
    expect(r2.jobs).toHaveLength(0);
  });
});

describe("jobs pages that load one job-list file", () => {
  const feed = { generated_at: "2026-12-21", jobs: [
    { id: "R1", title: "Lead HSE Engineer", location: "Al Khobar, Eastern Province, Saudi Arabia", employment_type: "Full time", is_remote: "No", application_url: "https://sample.wd5.myworkdayjobs.com/Careers/job/Al-Khobar/Lead-HSE-Engineer_R1" },
    { id: "R2", title: "Sr. Designer", location: "Chennai, India", application_url: "https://sample.wd5.myworkdayjobs.com/Careers/job/Chennai/Sr-Designer_R2" },
  ] };

  it("finds the file only from the page's own code", () => {
    expect(jobFeedLinksInHtml(`const JOBS_DATA_URL = 'data/sample-jobs.json';`, "https://jobs.sample.example/location.html")).toEqual(["https://jobs.sample.example/data/sample-jobs.json"]);
    expect(jobFeedLinksInHtml(`fetch('https://other.example/jobs.json')`, "https://jobs.sample.example/")).toEqual([]);
    expect(feedJobs(feed)).toHaveLength(2);
    expect(feedJobs({ quote: 1 })).toBeNull();
  });

  it("detects it and keeps the HSE jobs", async () => {
    mockFetch((u) => {
      if (u.endsWith("/robots.txt")) return text("", 404);
      if (u.endsWith("/data/sample-jobs.json")) return json(feed);
      return text(`<title>Careers at Sample</title><script>const JOBS_DATA_URL = 'data/sample-jobs.json';</script>`);
    });
    const d = await detectFromUrl("https://jobs.sample-feed.example/", "Sample");
    expect(d).toMatchObject({ ok: true, config: { provider: "json_feed", url: "https://jobs.sample-feed.example/data/sample-jobs.json", company: "Sample" } });
    const r = await new JsonFeedProvider("https://jobs.sample-feed.example/data/sample-jobs.json", "Sample").searchJobs(Q, OPTS);
    expect(r.jobs.map((j) => j.title)).toEqual(["Lead HSE Engineer"]);
    expect(r.jobs[0]).toMatchObject({ country: "Saudi Arabia", employmentType: "Full time" });
  });
});

describe("refusals", () => {
  it("says when a site blocks automated reading", async () => {
    mockFetch((u) => (u.endsWith("/robots.txt") ? text("<title>Attention Required! | Cloudflare</title>", 403) : text("<title>Attention Required! | Cloudflare</title>", 403)));
    const d = await detectFromUrl("https://careers.blocked-sample.example/", "Blocked");
    expect(d).toEqual({ ok: false, reason: expect.stringMatching(/blocks automated reading.*job alert/) });
  });

  it("accepts an empty job sitemap (no openings today)", async () => {
    mockFetch((u) => (u.endsWith("/robots.txt") ? text("User-agent: *\nDisallow: /services/", 200, "text/plain") : text(`<?xml version="1.0"?><urlset xmlns="http://www.google.com/schemas/sitemap/0.9"></urlset>`, 200, "text/xml")));
    const h = await new CareerSiteProvider("https://careers.empty-sample.example/", "Empty").healthCheck();
    expect(h).toEqual({ ok: true, message: expect.stringMatching(/empty today/) });
  });

  it("stores the new systems' settings", () => {
    expect(sourceConfigSchema.safeParse({ provider: "manatal", slug: "SampleAgency" }).success).toBe(true);
    expect(sourceConfigSchema.safeParse({ provider: "manatal", slug: "../x" }).success).toBe(false);
    expect(sourceConfigSchema.safeParse({ provider: "selectminds", host: "evil.example.com" }).success).toBe(false);
    expect(STARTER_COMPANIES.find((c) => c.name === "KBR")?.url).toBe("https://jobs.kbr.com/");
    expect(STARTER_COMPANIES.some((c) => /aramco|atkins/i.test(c.name))).toBe(false);
  });
});
