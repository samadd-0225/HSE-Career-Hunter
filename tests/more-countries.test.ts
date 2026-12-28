/** Saudi Arabia, Pakistan and Australia coverage (synthetic fixtures only). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { autoSources, CURATED_SITES } from "@/lib/autopilot/plan";
import { inExcludedCountry, regionBlock } from "@/lib/jobs/availability";
import { byFocusThenScore, focusRank, limitPerCompany } from "@/lib/jobs/focus";
import { scoreJob, TITLE_ONLY_MAX } from "@/lib/matching/engine";
import { extractJobPostings } from "@/lib/sources/providers/career-page";
import { excerpt, EXCERPT_CHARS, rankJobPages } from "@/lib/sources/providers/career-site";
import { JsonFeedProvider } from "@/lib/sources/providers/json-feed";
import { parseWorkableTable, workableAdvertText, WorkableSearchProvider } from "@/lib/sources/providers/workable-search";
import { sourceConfigSchema } from "@/lib/sources/registry";
import { parseCrawlDelay } from "@/lib/sources/robots";
import { detectCountryAndCity } from "@/lib/sources/text";
import { candidate, POST_WIND_KSA } from "./fixtures";

let calls: string[] = [];
function mockFetch(handler: (url: string) => Response) {
  calls = [];
  vi.stubGlobal("fetch", async (input: string | URL) => {
    calls.push(String(input));
    return handler(String(input));
  });
}
afterEach(() => vi.unstubAllGlobals());
const OPTS = { maxPages: 1, resultsPerPage: 20, maxDaysOld: 15 };
const Q = [{ keyword: "HSE Officer" }, { keyword: "HSE Engineer" }];

describe("title-only adverts", () => {
  const base = { company: "Sample", country: "Saudi Arabia", workArrangement: null };
  it("never score as a strong match, whatever the title", () => {
    for (const title of ["HSE Engineer", "Lead HSE Engineer", "Safety Officer"]) expect(scoreJob({ ...base, title, description: "" }, candidate).score).toBeLessThanOrEqual(TITLE_ONLY_MAX);
  });
  it("rank below the same job with its advert", () => {
    expect(scoreJob({ ...base, title: "HSE Engineer", description: POST_WIND_KSA }, candidate).score).toBeGreaterThan(TITLE_ONLY_MAX);
  });
});

describe("what is shown first", () => {
  const prefs = ["Saudi Arabia", "Pakistan", "Australia", "Qatar"];
  it("puts the first three target countries before the others", () => {
    expect([focusRank("australia", prefs), focusRank("Qatar", prefs), focusRank(null, prefs)]).toEqual([0, 1, 2]);
    const jobs = [{ country: "Iraq", s: 95 }, { country: "Qatar", s: 90 }, { country: "Pakistan", s: 71 }, { country: "Saudi Arabia", s: 80 }];
    expect(byFocusThenScore(jobs, prefs, (j) => j.s).map((j) => j.country)).toEqual(["Saudi Arabia", "Pakistan", "Qatar", "Iraq"]);
  });
  it("folds away one company's fourth job and later, never jobs without a company", () => {
    const jobs = [...Array(5).fill({ company: "KBR" }), { company: "Other" }, ...Array(4).fill({ company: null })];
    const r = limitPerCompany(jobs);
    expect(r.shown).toHaveLength(8);
    expect(r.more).toEqual([{ company: "KBR", count: 2 }]);
  });
});

describe("countries", () => {
  it("New South Wales is in Australia, not Wales", () => {
    expect(detectCountryAndCity("Sydney, New South Wales").country).toBe("Australia");
    expect(detectCountryAndCity("Cardiff, Wales").country).toBe("United Kingdom");
    expect(inExcludedCountry({ country: null, location: "Newcastle, New South Wales" }, ["United Kingdom"])).toBe(false);
    expect(inExcludedCountry({ country: null, location: "Cardiff, Wales" }, ["United Kingdom"])).toBe(true);
  });
  it("Adzuna skips an excluded country, so Australia is searched", () => {
    const p = autoSources(["United Kingdom", "Saudi Arabia", "Australia"], { joobleRegions: [], adzunaConfigured: true, adzunaCountries: { gb: "United Kingdom", au: "Australia" } }, ["United Kingdom"]);
    expect(p.sources.filter((s) => s.provider === "adzuna")).toEqual([{ provider: "adzuna", country: "au" }]);
    expect(p.sources.filter((s) => s.provider === "workable_search")).toHaveLength(2);
  });
  it("every checked site is a valid source, listed once", () => {
    for (const s of CURATED_SITES) expect(sourceConfigSchema.safeParse(s.config).success).toBe(true);
    expect(new Set(CURATED_SITES.map((s) => JSON.stringify(s.config))).size).toBe(CURATED_SITES.length);
  });
  it("hides jobs for other nationals named in the title", () => {
    const me = { nationality: "Pakistani", country: "Pakistan" };
    for (const title of ["Safety Officer – MEP (Saudi Nationals)", "Regional HSE Manager (KSA National)"]) expect(regionBlock({ title, description: "Site safety work.", country: "Saudi Arabia" }, me)).toBeTruthy();
    expect(regionBlock({ title: "HSE Advisor", description: "Applicants must be Australian citizens to hold a clearance.", country: "Australia" }, me)).toMatch(/Australia nationals only/);
  });
});

describe("career sites", () => {
  it("reads SuccessFactors microdata", () => {
    const [p] = extractJobPostings(`<div itemscope itemtype="http://schema.org/JobPosting"><h1><span itemprop="title">HSE Officer</span></h1>
      <meta itemprop="datePosted" content="Mon Dec 21 00:00:00 UTC 2026"><span itemprop="jobLocation" itemscope itemtype="http://schema.org/Place"><meta itemprop="streetAddress" content="Riyadh, SA"></span>
      <span itemprop="description"><span>NEBOSH <b>IGC</b></span> required</span></div>`);
    expect(p.title).toBe("HSE Officer");
    expect(String(p.description)).toContain("required");
    expect(extractJobPostings("<html><h1>HSE Officer</h1></html>")).toEqual([]);
  });
  it("opens single jobs, not listing pages or translated copies", () => {
    const at = (p: string) => ({ loc: `https://jobs.sample.example${p}`, lastmod: null });
    const numbered = Array.from({ length: 10 }, (_, i) => at(`/jobs/safety-officer-5258066${i}/`));
    expect(rankJobPages([at("/jobs/australia/perth/"), ...numbered], [], undefined)).toHaveLength(10);
    expect(rankJobPages([at("/de/job/hse-officer-riyadh/1"), at("/job/hse-officer-riyadh/1")], [], undefined).map((e) => e.loc)).toEqual(["https://jobs.sample.example/job/hse-officer-riyadh/1"]);
  });
  it("quotes only a short passage, and keeps who may apply", () => {
    const text = `${"About the company. ".repeat(60)}Requirements: NEBOSH. ${"More detail here. ".repeat(60)}Open to Saudi nationals only.`;
    const e = excerpt(text);
    expect(e.length).toBeLessThan(EXCERPT_CHARS + 180);
    expect(e).toContain("Requirements: NEBOSH");
    expect(e).toContain("Saudi nationals only");
    expect(excerpt("Short advert.")).toBe("Short advert.");
  });
  it("respects the pause a site asks for", () => {
    expect(parseCrawlDelay("User-agent: *\nCrawl-delay: 5\n")).toBe(5000);
    expect(parseCrawlDelay("User-agent: otherbot\nCrawl-delay: 5\n")).toBe(0);
    expect(parseCrawlDelay("User-agent: *\nCrawl-delay: 600\n")).toBe(10_000);
  });
});

describe("one-file job lists", () => {
  const feed = { jobs: [1, 2, 3].map((id) => ({ id, title: "HSE Officer", location: "Riyadh, Saudi Arabia", application_url: `https://apply.sample.example/job/${id}` })) };
  const page = `<script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", title: "HSE Officer", datePosted: "2026-12-20", description: "NEBOSH IGC required" })}</script>`;
  const provider = () => new JsonFeedProvider("https://jobs.sample.example/data/jobs.json", "Sample");
  it("reads each new job's own page", async () => {
    mockFetch((u) => (u.endsWith("robots.txt") ? new Response("", { status: 404 }) : u.endsWith(".json") ? Response.json(feed) : new Response(page)));
    const r = await provider().searchJobs(Q, OPTS);
    expect(r.jobs.map((j) => j.description)).toEqual(Array(3).fill("NEBOSH IGC required"));
    expect(r.jobs[0].postedAt).toContain("2026-12-20");
    expect((r.state as { read_pages: string[] }).read_pages).toHaveLength(3);
  });
  it("stops at the first refusal, keeps the titles and says so", async () => {
    mockFetch((u) => (u.endsWith("robots.txt") ? new Response("", { status: 404 }) : u.endsWith(".json") ? Response.json(feed) : new Response("challenge", { status: 429 })));
    const r = await provider().searchJobs(Q, OPTS);
    expect(r.jobs).toHaveLength(3);
    expect(r.jobs.every((j) => j.description === "")).toBe(true);
    expect(calls.filter((u) => u.includes("/job/"))).toHaveLength(1);
    expect(r.notes.join(" ")).toMatch(/doesn't let apps open/);
  });
});

describe("Workable job search", () => {
  const id = "11111111-2222-3333-4444-555555555555";
  const other = "11111111-2222-3333-4444-666666666666";
  it("reads the results table and the advert", () => {
    const rows = parseWorkableTable(`| Title | Company | Location | Workplace | Type |\n|---|---|---|---|---|\n| HSE Officer | Sample \\| Co | Riyadh, Saudi Arabia | on_site | Full-time | [View](https://jobs.workable.com/jobs/${id}.md) |`);
    expect(rows[0]).toMatchObject({ id, title: "HSE Officer", company: "Sample | Co", location: "Riyadh, Saudi Arabia" });
    expect(workableAdvertText("# T\nmeta\n## Description\n**NEBOSH** needed\n- [a@b.example](mailto:a@b.example)")).toBe("Description\nNEBOSH needed\n• a@b.example");
  });
  it("keeps only jobs in the searched country", async () => {
    const t = `| Title | Company | Location | Workplace | Type | Link |\n|---|---|---|---|---|---|\n| HSE Officer | Sample | Riyadh, Saudi Arabia | on_site | Full-time | [View](https://jobs.workable.com/jobs/${id}.md) |\n| HSE Officer | Far | Austin, United States | remote | Full-time | [View](https://jobs.workable.com/jobs/${other}.md) |`;
    mockFetch((u) => new Response(u.includes("/jobs.md") ? t : "# HSE Officer\n## Description\nNEBOSH IGC required for site work."));
    const r = await new WorkableSearchProvider("sa").searchJobs(Q, OPTS);
    expect(r.jobs.map((j) => j.company)).toEqual(["Sample"]);
  });
});
