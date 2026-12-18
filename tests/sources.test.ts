/**
 * Provider tests run against a stubbed fetch with payloads shaped like the
 * documented responses. They prove parsing, normalisation, paging, quota
 * handling and error mapping; they are not live API tests.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JoobleProvider } from "@/lib/sources/providers/jooble";
import { AdzunaProvider } from "@/lib/sources/providers/adzuna";
import { GreenhouseProvider } from "@/lib/sources/providers/greenhouse";
import { LeverProvider } from "@/lib/sources/providers/lever";
import { RssProvider, parseFeed } from "@/lib/sources/providers/rss";
import { CareerPageProvider, extractJobPostings } from "@/lib/sources/providers/career-page";
import { DuplicateIndex, jobFingerprint } from "@/lib/sources/dedupe";
import { isPathAllowed, parseRobots } from "@/lib/sources/robots";
import { htmlToText, matchesKeywords } from "@/lib/sources/text";
import { validatePublicUrl } from "@/lib/sources/http";
import { queriesFor } from "@/lib/sources/ingest";
import { sourceConfigSchema } from "@/lib/sources/registry";
import { NO_QUOTA, emptyJob } from "@/lib/sources/common";
import { ProviderError, type NormalisedJob } from "@/lib/sources/types";

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;
let calls: { url: string; init?: RequestInit }[] = [];

function mockFetch(handler: Handler) {
  calls = [];
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  });
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const OPTS = { maxPages: 2, resultsPerPage: 2 };

beforeEach(() => {
  vi.unstubAllEnvs();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("text helpers", () => {
  it("strips HTML, including Greenhouse's entity-encoded HTML", () => {
    const t = htmlToText("&lt;p&gt;Lead &lt;strong&gt;PTW&lt;/strong&gt; audits&lt;/p&gt;&lt;ul&gt;&lt;li&gt;NEBOSH IGC&lt;/li&gt;&lt;/ul&gt;&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(t).toContain("Lead PTW audits");
    expect(t).toContain("• NEBOSH IGC");
    expect(t).not.toMatch(/<|alert/);
  });

  it("matches short acronyms as whole words and excludes whole words only", () => {
    expect(matchesKeywords("HSE Engineer", "", ["hse"])).toBe(true);
    expect(matchesKeywords("Warehouse Lead", "", ["hse"])).toBe(false);
    expect(matchesKeywords("International HSE Advisor", "", ["hse"], ["intern"])).toBe(true);
    expect(matchesKeywords("HSE Intern", "", ["hse"], ["intern"])).toBe(false);
  });

  it("refuses private, non-https and credentialed URLs", () => {
    expect(validatePublicUrl("https://example.com/feed").ok).toBe(true);
    expect(validatePublicUrl("http://example.com/feed").ok).toBe(false);
    expect(validatePublicUrl("https://127.0.0.1/x").ok).toBe(false);
    expect(validatePublicUrl("https://192.168.1.4/x").ok).toBe(false);
    expect(validatePublicUrl("https://user:pw@example.com/").ok).toBe(false);
    expect(validatePublicUrl("javascript:alert(1)").ok).toBe(false);
  });
});

describe("Jooble", () => {
  beforeEach(() => vi.stubEnv("JOOBLE_API_KEYS", "ae=test-key-ae"));

  it("is configured only for regions with a key", () => {
    expect(new JoobleProvider("ae", NO_QUOTA).isConfigured()).toBe(true);
    expect(new JoobleProvider("sa", NO_QUOTA).isConfigured()).toBe(false);
  });

  it("POSTs to the regional endpoint, pages, and normalises", async () => {
    mockFetch(async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      const page = body.page as number;
      const jobs = page === 1
        ? [
            { id: 111, title: "HSE Engineer", location: "Dubai", snippet: "&nbsp;...NEBOSH <b>required</b>...", salary: "12000 - 15000 AED", source: "example.ae", type: "Full-time", link: "https://jooble.org/desc/111", company: "Acme Energy", updated: "2026-12-15T12:55:35.3870000" },
            { id: 112, title: "Safety Officer", location: "Abu Dhabi", snippet: "", salary: "", source: "x", type: "", link: "https://jooble.org/desc/112", company: "", updated: "2026-12-14T08:00:00.0000000" },
          ]
        : [{ id: 113, title: "HSE Advisor", location: "Sharjah", snippet: "", link: "https://jooble.org/desc/113", updated: "" }];
      return json({ totalCount: 3, jobs });
    });
    const p = new JoobleProvider("ae", NO_QUOTA);
    const res = await p.searchJobs([{ keyword: "HSE Engineer" }], OPTS);
    expect(calls[0].url).toBe("https://ae.jooble.org/api/test-key-ae");
    expect(calls[0].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init?.body))).toMatchObject({ keywords: "HSE Engineer", location: "United Arab Emirates", page: 1, ResultOnPage: 2 });
    expect(res.requestsMade).toBe(2);
    expect(res.jobs).toHaveLength(3);
    const j = res.jobs[0];
    expect(j).toMatchObject({ sourceName: "Jooble", sourceJobId: "111", company: "Acme Energy", country: "United Arab Emirates", city: "Dubai", salaryText: "12000 - 15000 AED", employmentType: "Full-time" });
    expect(j.description).toBe("...NEBOSH required...");
    expect(j.sourceUpdatedAt).toBe("2026-12-15T12:55:35.387Z");
  });

  it("stops at the daily limit and keeps what it already found", async () => {
    mockFetch(async () => json({ totalCount: 10, jobs: [{ id: 1, title: "HSE Engineer", link: "https://jooble.org/desc/1" }, { id: 2, title: "HSE Officer", link: "https://jooble.org/desc/2" }] }));
    let left = 1;
    const p = new JoobleProvider("ae", { reserve: async () => left-- > 0 });
    const res = await p.searchJobs([{ keyword: "HSE" }], OPTS);
    expect(res.jobs).toHaveLength(2);
    expect(res.notes.join(" ")).toMatch(/limit/);
  });

  it("reports an exhausted quota before any request", async () => {
    mockFetch(async () => json({}));
    const p = new JoobleProvider("ae", { reserve: async () => false });
    await expect(p.searchJobs([{ keyword: "HSE" }], OPTS)).rejects.toMatchObject({ kind: "quota_exhausted" });
    expect(calls).toHaveLength(0);
  });

  it("maps 403 to a key error and never puts the key in the message", async () => {
    mockFetch(async () => new Response("Forbidden", { status: 403 }));
    const err = await new JoobleProvider("ae", NO_QUOTA).searchJobs([{ keyword: "HSE" }], OPTS).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.kind).toBe("auth");
    expect(err.message).not.toContain("test-key-ae");
  });
});

describe("Adzuna", () => {
  beforeEach(() => {
    vi.stubEnv("ADZUNA_APP_ID", "id1");
    vi.stubEnv("ADZUNA_APP_KEY", "key1");
  });

  it("rejects countries Adzuna does not cover", () => {
    expect(new AdzunaProvider("gb", NO_QUOTA).isConfigured()).toBe(true);
    expect(new AdzunaProvider("ae", NO_QUOTA).isConfigured()).toBe(false);
  });

  it("builds the documented URL and treats predicted salaries as estimates", async () => {
    mockFetch(async () =>
      json({
        count: 1,
        results: [
          { id: "4821", title: "<strong>HSE</strong> Advisor", description: "Site safety...", redirect_url: "https://www.adzuna.co.uk/jobs/land/ad/4821?se=x", created: "2026-12-16T09:00:00Z", company: { display_name: "North Sea Ops" }, location: { display_name: "Aberdeen, Scotland", area: ["UK", "Scotland", "Aberdeen"] }, salary_min: 45000, salary_max: 52000, salary_is_predicted: "1", contract_time: "full_time", contract_type: "permanent", category: { label: "Energy, Oil & Gas Jobs" } },
        ],
      }),
    );
    const res = await new AdzunaProvider("gb", NO_QUOTA).searchJobs([{ keyword: "HSE Advisor", excluded: ["intern"] }], OPTS);
    const u = new URL(calls[0].url);
    expect(u.origin + u.pathname).toBe("https://api.adzuna.com/v1/api/jobs/gb/search/1");
    expect(u.searchParams.get("what")).toBe("HSE Advisor");
    expect(u.searchParams.get("what_exclude")).toBe("intern");
    expect(u.searchParams.get("results_per_page")).toBe("2");
    const j = res.jobs[0];
    expect(j).toMatchObject({ title: "HSE Advisor", company: "North Sea Ops", country: "United Kingdom", city: "Aberdeen", salaryMin: null, salaryMax: null, employmentType: "full time, permanent" });
    expect(j.salaryText).toMatch(/estimate/);
    expect(res.pagesFetched).toBe(1);
  });
});

describe("Greenhouse", () => {
  it("fetches the board with content and keeps HSE jobs only", async () => {
    mockFetch(async () =>
      json({
        jobs: [
          { id: 9001, title: "HSE Manager", updated_at: "2026-12-10T10:00:00-05:00", location: { name: "Riyadh, Saudi Arabia" }, absolute_url: "https://job-boards.greenhouse.io/acme/jobs/9001", content: "&lt;p&gt;NEBOSH, ISO 45001&lt;/p&gt;", departments: [{ name: "Operations" }], offices: [] },
          { id: 9002, title: "Frontend Developer", updated_at: "2026-12-10T10:00:00Z", location: { name: "Remote" }, absolute_url: "https://job-boards.greenhouse.io/acme/jobs/9002", content: "React" },
        ],
        meta: { total: 2 },
      }),
    );
    const res = await new GreenhouseProvider("acme", "Acme").searchJobs([{ keyword: "HSE Engineer" }], OPTS);
    expect(calls[0].url).toBe("https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true");
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]).toMatchObject({ sourceJobId: "acme:9001", company: "Acme", country: "Saudi Arabia", city: "Riyadh", description: "NEBOSH, ISO 45001" });
    expect(res.totalReported).toBe(2);
  });

  it("explains a missing board", async () => {
    mockFetch(async () => new Response("not found", { status: 404 }));
    await expect(new GreenhouseProvider("nope", null).healthCheck()).rejects.toMatchObject({ kind: "not_found" });
  });

  it("retries a 5xx then succeeds", async () => {
    let n = 0;
    mockFetch(async () => (++n === 1 ? new Response("oops", { status: 503 }) : json({ jobs: [], meta: { total: 0 } })));
    const h = await new GreenhouseProvider("acme", null).healthCheck();
    expect(h.ok).toBe(true);
    expect(n).toBe(2);
  });
});

describe("Lever", () => {
  it("pages with skip/limit and uses the EU host when asked", async () => {
    const posting = (i: number, title: string) => ({ id: `p${i}`, text: title, categories: { location: "Doha, Qatar", commitment: "Full-time" }, country: "QA", descriptionPlain: "Lead audits", lists: [{ text: "Requirements", content: "<li>NEBOSH</li>" }], hostedUrl: `https://jobs.eu.lever.co/acme/p${i}`, workplaceType: "on-site", createdAt: 1765000000000 });
    mockFetch(async (url) => {
      const skip = Number(new URL(url).searchParams.get("skip"));
      if (skip === 0) return json(Array.from({ length: 100 }, (_, i) => posting(i, i === 0 ? "HSE Engineer" : "Accountant")));
      return json([posting(200, "Environmental Officer")]);
    });
    const res = await new LeverProvider("acme", "eu", null).searchJobs([{ keyword: "HSE Engineer" }], OPTS);
    expect(calls[0].url).toBe("https://api.eu.lever.co/v0/postings/acme?mode=json&skip=0&limit=100");
    expect(calls[1].url).toContain("skip=100");
    expect(res.pagesFetched).toBe(2);
    expect(res.jobs.map((j) => j.title)).toEqual(["HSE Engineer", "Environmental Officer"]);
    expect(res.jobs[0]).toMatchObject({ country: "Qatar", city: "Doha", workArrangement: "onsite", sourceJobId: "acme:p0" });
    expect(res.jobs[0].description).toContain("• NEBOSH");
  });
});

describe("RSS / Atom", () => {
  const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>HSE Jobs</title>
    <item><title>HSE Officer - Muscat</title><link>https://jobs.example.com/1</link><guid>job-1</guid><pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate><description><![CDATA[<p>Oman site, PTW</p>]]></description></item>
    <item><title>Chef</title><link>https://jobs.example.com/2</link><description>Kitchen</description></item>
    <item><title>Bad link</title><link>javascript:alert(1)</link></item>
  </channel></rss>`;
  const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Feed</title>
    <entry><title>Environmental Specialist</title><link rel="alternate" href="https://jobs.example.com/a"/><id>urn:a</id><updated>2026-12-12T00:00:00Z</updated><summary>Karachi, EIA</summary></entry></feed>`;

  it("parses RSS and Atom, dropping unsafe links", () => {
    expect(parseFeed(rss).entries).toHaveLength(3);
    expect(parseFeed(atom).entries).toHaveLength(1);
    expect(() => parseFeed("<html><body>hi</body></html>")).toThrow(ProviderError);
  });

  it("checks robots.txt, then keeps relevant entries", async () => {
    mockFetch(async (url) => (url.endsWith("/robots.txt") ? new Response("User-agent: *\nDisallow: /private", { status: 200 }) : new Response(rss, { status: 200 })));
    const res = await new RssProvider("https://jobs.example.com/feed.xml", "Example").searchJobs([{ keyword: "HSE" }], OPTS);
    expect(calls[0].url).toBe("https://jobs.example.com/robots.txt");
    expect(res.jobs.map((j) => j.title)).toEqual(["HSE Officer - Muscat"]);
    expect(res.jobs[0]).toMatchObject({ country: "Oman", city: "Muscat", description: "Oman site, PTW" });
  });

  it("refuses when robots.txt disallows the feed", async () => {
    mockFetch(async (url) => (url.endsWith("/robots.txt") ? new Response("User-agent: *\nDisallow: /", { status: 200 }) : new Response(rss)));
    await expect(new RssProvider("https://blocked.example.org/feed", null).healthCheck()).rejects.toMatchObject({ kind: "blocked_by_robots" });
    expect(calls).toHaveLength(1);
  });
});

describe("career pages (JSON-LD)", () => {
  const page = `<html><head>
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Acme"},{"@type":"JobPosting","title":"HSE Engineer","url":"https://acme.example/careers/hse-1","identifier":{"@type":"PropertyValue","value":"HSE-1"},"datePosted":"2026-12-01","validThrough":"2027-01-15","employmentType":"FULL_TIME","hiringOrganization":{"@type":"Organization","name":"Acme Wind"},"jobLocation":{"@type":"Place","address":{"@type":"PostalAddress","addressLocality":"Jeddah","addressCountry":"SA"}},"description":"<p>Wind farm HSE</p>","baseSalary":{"@type":"MonetaryAmount","currency":"SAR","value":{"@type":"QuantitativeValue","minValue":15000,"maxValue":20000}}}]}</script>
    <script type="application/ld+json">{ broken json</script>
  </head><body></body></html>`;

  it("extracts JobPosting objects and skips broken blocks", () => {
    expect(extractJobPostings(page)).toHaveLength(1);
  });

  it("normalises a posting", async () => {
    mockFetch(async (url) => (url.endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response(page)));
    const res = await new CareerPageProvider("https://acme.example/careers", null).searchJobs([], OPTS);
    expect(res.jobs[0]).toMatchObject({ title: "HSE Engineer", company: "Acme Wind", country: "Saudi Arabia", city: "Jeddah", salaryMin: 15000, salaryMax: 20000, salaryCurrency: "SAR", employmentType: "full time", deadlineAt: "2027-01-15T00:00:00.000Z" });
  });

  it("reports pages without structured data instead of scraping them", async () => {
    mockFetch(async (url) => (url.endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response("<html><h1>Careers</h1></html>")));
    const h = await new CareerPageProvider("https://acme.example/careers", null).healthCheck();
    expect(h.ok).toBe(false);
    expect(h.message).toMatch(/structured job data/);
  });
});

describe("robots.txt", () => {
  it("uses the most specific group and longest match", () => {
    const rules = parseRobots("User-agent: *\nDisallow: /jobs\nAllow: /jobs/feed\n\nUser-agent: OtherBot\nDisallow: /");
    expect(isPathAllowed(rules, "/jobs/123")).toBe(false);
    expect(isPathAllowed(rules, "/jobs/feed.xml")).toBe(true);
    expect(isPathAllowed(rules, "/about")).toBe(true);
    expect(isPathAllowed(parseRobots("User-agent: *\nDisallow: /*.php$"), "/x.php")).toBe(false);
  });
});

describe("duplicate detection", () => {
  const base = (over: Partial<NormalisedJob>): NormalisedJob => ({ ...emptyJob({ sourceName: "Jooble", sourceKind: "api", title: "HSE Engineer" }), company: "Acme", location: "Riyadh", description: "Lead PTW", jobUrl: "https://a.example/1", sourceJobId: "1", ...over });

  it("follows the brief's order", () => {
    const j = base({});
    const idx = new DuplicateIndex([{ id: "a", source_name: "Jooble", source_job_id: "1", canonical_url: null, company: null, title: "x", location: null, content_hash: null }]);
    expect(idx.find(j, jobFingerprint(j))?.reason).toBe("source_id");

    const idx2 = new DuplicateIndex([{ id: "b", source_name: "Adzuna", source_job_id: "9", canonical_url: "https://a.example/1", company: null, title: "x", location: null, content_hash: null }]);
    expect(idx2.find(base({ jobUrl: "https://www.a.example/1/?utm_source=x" }), "h")?.reason).toBe("canonical_url");

    const idx3 = new DuplicateIndex([{ id: "c", source_name: "Greenhouse", source_job_id: "acme:5", canonical_url: "https://other", company: "ACME Ltd", title: "HSE  Engineer", location: "riyadh", content_hash: null }]);
    expect(idx3.find(base({ jobUrl: "https://b.example/2" }), "h")?.reason).toBe("employer_title_location");

    const j4 = base({ company: null, jobUrl: "https://c.example/3" });
    const idx4 = new DuplicateIndex([{ id: "d", source_name: "RSS feed", source_job_id: "z", canonical_url: null, company: null, title: "x", location: null, content_hash: jobFingerprint(j4) }]);
    expect(idx4.find(j4, jobFingerprint(j4))?.reason).toBe("text_fingerprint");
  });

  it("never merges two different ids from the same source", () => {
    const idx = new DuplicateIndex([{ id: "a", source_name: "Jooble", source_job_id: "1", canonical_url: null, company: "Acme", title: "HSE Engineer", location: "Riyadh", content_hash: "h" }]);
    const other = base({ sourceJobId: "2", jobUrl: "https://a.example/2" });
    expect(idx.find(other, "h")).toBeNull();
    expect(idx.hashTaken("h")).toBe(true);
  });

  it("matches a source id recorded in provenance", () => {
    const idx = new DuplicateIndex([{ id: "a", source_name: "Greenhouse", source_job_id: "acme:1", canonical_url: null, company: null, title: "x", location: null, content_hash: null, sources: [{ source_name: "Jooble", source_job_id: "77", job_url: null, first_seen_at: "" }] }]);
    expect(idx.find(base({ sourceJobId: "77" }), "q")?.existing.id).toBe("a");
  });
});

describe("source configuration and queries", () => {
  it("never accepts keys in configuration and validates tokens", () => {
    expect(sourceConfigSchema.safeParse({ provider: "greenhouse", board_token: "acme" }).success).toBe(true);
    expect(sourceConfigSchema.safeParse({ provider: "greenhouse", board_token: "../etc" }).success).toBe(false);
    const withKey = sourceConfigSchema.safeParse({ provider: "jooble", region: "ae", api_key: "x" });
    expect(withKey.success && "api_key" in withKey.data).toBe(false);
    expect(sourceConfigSchema.safeParse({ provider: "adzuna", country: "ae" }).success).toBe(false);
    expect(sourceConfigSchema.safeParse({ provider: "rss", url: "http://10.0.0.1/feed" }).success).toBe(false);
  });

  it("filters keyword sets by country and rotates API keywords across runs", () => {
    const sets = [
      { keywords: ["A", "B", "C", "D", "E", "F"], countries: [], excluded_keywords: [] },
      { keywords: ["UK only"], countries: ["United Kingdom"], excluded_keywords: [] },
    ];
    const jooble = { provider: "jooble" as const, region: "ae" };
    const r0 = queriesFor(jooble, sets, 0);
    const r1 = queriesFor(jooble, sets, 1);
    expect(r0.queries.map((q) => q.keyword)).toEqual(["A", "B", "C", "D"]);
    expect(r1.queries.map((q) => q.keyword)).toEqual(["E", "F", "A", "B"]);
    expect(r0.skipped).toBe(2);
    expect(queriesFor({ provider: "adzuna", country: "gb" }, sets, 0).queries.length).toBe(4);
    expect(queriesFor({ provider: "greenhouse", board_token: "x", company: undefined }, sets, 0).queries.length).toBe(7);
  });
});

describe("shapes seen in live responses (2026-12-18)", () => {
  it("Jooble: reads the exact id from the link, not the rounded JSON number", () => {
    const j = new JoobleProvider("us", NO_QUOTA).normaliseJob({
      id: 3247617697172187000,
      title: "Engineering Safety Coordinator III",
      location: "College Station, TX",
      snippet: "&nbsp;...Job Title  <b>Engineering </b>Safety Coordinator III \r\n\r\n Agency",
      link: "https://jooble.org/desc/3247617697172187026?ckey=HSE+Engineer&rgn=44&pos=1&p=1&scr=31.3",
      company: "Texas A&M University",
      updated: "2026-12-14T00:00:00.0000000",
      type: "Full-time",
    })!;
    expect(j.sourceJobId).toBe("3247617697172187026");
    expect(j.jobUrl).toBe("https://jooble.org/desc/3247617697172187026");
    expect(j.sourceUpdatedAt).toBe("2026-12-14T00:00:00.000Z");
  });

  it("Adzuna: drops utm parameters and keeps the searched country", () => {
    vi.stubEnv("ADZUNA_APP_ID", "id1");
    vi.stubEnv("ADZUNA_APP_KEY", "key1");
    const j = new AdzunaProvider("gb", NO_QUOTA).normaliseJob({
      id: "5989679875",
      title: "Senior HSE Advisor",
      description: "Vickerstock are working…",
      redirect_url: "https://www.adzuna.co.uk/jobs/land/ad/5989679875?se=abc&utm_medium=api&utm_source=test-app-id&v=30",
      created: "2026-12-04T14:01:06Z",
      company: { display_name: "VickerStock" },
      location: { display_name: "Omagh, Northern Ireland", area: ["UK", "Northern Ireland", "Omagh"] },
      salary_min: 45000,
      salary_max: 45000,
      salary_is_predicted: "0",
    })!;
    expect(j.jobUrl).not.toMatch(/utm_|test-app-id/);
    expect(j.country).toBe("United Kingdom");
    expect(j).toMatchObject({ salaryMin: 45000, salaryMax: 45000, salaryCurrency: "GBP" });
  });

  it("Lever: salary interval text and hybrid workplace", () => {
    const j = new LeverProvider("leverdemo", "global", null).normaliseJob({
      id: "ad208490", text: "Customer Success Manager", categories: { allLocations: ["Atlanta, Georgia"], location: "Atlanta, Georgia", commitment: "Regular Full Time (Salary)" },
      country: "US", createdAt: 1788199939703, descriptionPlain: "Test", hostedUrl: "https://jobs.lever.co/leverdemo/ad208490", workplaceType: "hybrid",
      salaryRange: { currency: "USD", interval: "per-year-salary", max: 175000, min: 85000 },
    })!;
    expect(j).toMatchObject({ country: "United States", workArrangement: "hybrid", salaryText: "per year salary", salaryMin: 85000 });
  });
});

import { RecruiteeProvider } from "@/lib/sources/providers/recruitee";
import { isFreshPosting, isRecent } from "@/lib/freshness";

describe("Recruitee provider", () => {
  const offer = {
    id: 2872499,
    title: "Safety Engineer | Power OHTL Projects | Saudi Arabia",
    company_name: "Hudson Manpower",
    description: "<p>NEBOSH IGC required. Site inspections, permit to work.</p>",
    requirements: "<ul><li>5 years HSE</li></ul>",
    location: "Riyadh, Riyadh Province, Saudi Arabia",
    city: "Riyadh",
    country: "Saudi Arabia",
    careers_url: "https://hudsonmanpower.recruitee.com/o/safety-engineer",
    published_at: "2026-12-15 11:09:47 UTC",
    created_at: "2026-12-15 11:06:19 UTC",
    close_at: null,
    status: "published",
  };
  it("normalises a live-shaped offer", () => {
    const j = new RecruiteeProvider("hudsonmanpower", "Hudson Manpower").normaliseJob(offer)!;
    expect(j.sourceJobId).toBe("hudsonmanpower:2872499");
    expect(j.postedAt).toBe("2026-12-15T11:09:47.000Z");
    expect(j.country).toBe("Saudi Arabia");
    expect(j.description).toContain("NEBOSH IGC");
    expect(j.description).toContain("5 years HSE");
  });
  it("skips unpublished offers", () => {
    expect(new RecruiteeProvider("x", null).normaliseJob({ ...offer, status: "closed" })).toBeNull();
  });
});

describe("freshness", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  it("keeps postings within the limit and drops older ones", () => {
    expect(isFreshPosting({ postedAt: "2026-12-10T00:00:00Z" }, 15, now)).toBe(true);
    expect(isFreshPosting({ postedAt: "2025-11-01T00:00:00Z" }, 15, now)).toBe(false);
    expect(isFreshPosting({ postedAt: null, sourceUpdatedAt: "2026-10-01T00:00:00Z" }, 15, now)).toBe(false);
    expect(isFreshPosting({ postedAt: null }, 15, now)).toBe(true);
  });
  it("hides saved jobs older than the limit, counting undated ones from discovery", () => {
    expect(isRecent({ posted_at: "2025-06-01T00:00:00Z", discovered_at: "2026-12-18T00:00:00Z" }, 15, now)).toBe(false);
    expect(isRecent({ posted_at: null, discovered_at: "2026-12-17T00:00:00Z" }, 15, now)).toBe(true);
    expect(isRecent({ posted_at: null, discovered_at: "2026-11-01T00:00:00Z" }, 15, now)).toBe(false);
  });
});
