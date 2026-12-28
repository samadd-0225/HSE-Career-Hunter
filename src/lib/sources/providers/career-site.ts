/**
 * A company's own career site (Workday, SAP SuccessFactors, Oracle, Taleo,
 * iCIMS, Zoho and home-made sites alike), read the way search engines read it:
 *
 *   1. robots.txt: its "Sitemap:" lines (or /sitemap.xml), and its rules for every page.
 *   2. The sitemap: job page addresses and their last-changed dates.
 *   3. Each new job page: the schema.org JobPosting data the company publishes
 *      for Google for Jobs.
 *
 * Nothing else is read: no page layouts, no forms, no log-ins, no CAPTCHAs.
 * Only pages whose address looks like a job and that changed within the age
 * limit are opened, at most CAREER_SITE_PAGES_PER_RUN per run, and pages
 * whose address names a non-HSE job are skipped without being opened.
 */
import { fetchText, validatePublicUrl } from "../http";
import { robotsAllows, robotsCrawlDelay, robotsSitemaps } from "../robots";
import { decodeEntities } from "../text";
import { inCountries } from "../common";
import { filterRelevant, HSE_TITLE_TERMS } from "../common";
import { CareerPageProvider, extractJobPostings } from "./career-page";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

export const CAREER_SITE_PAGES_PER_RUN = 20;
/** A slow site stops after this long and continues on the next run. */
export const CAREER_SITE_TIME_MS = 20_000;
/** Sites whose owner allows quoting only short passages keep this much of the advert, with the link. */
export const EXCERPT_CHARS = 500;
const MAX_SITEMAPS = 6;
const MAX_URLS = 5000;

export interface SitemapEntry {
  loc: string;
  lastmod: string | null;
}

/** Reads <url> and <sitemap> entries from a sitemap or sitemap index. */
export function parseSitemap(xml: string): { urls: SitemapEntry[]; sitemaps: string[] } {
  const urls: SitemapEntry[] = [];
  const sitemaps: string[] = [];
  const block = (tag: string) => new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "gi");
  const field = (body: string, name: string) => {
    const m = new RegExp(`<(?:[a-z]+:)?${name}\\b[^>]*>\\s*(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?\\s*</(?:[a-z]+:)?${name}>`, "i").exec(body);
    return m ? decodeEntities(m[1].trim()) : null;
  };
  for (const m of xml.matchAll(block("sitemap"))) {
    const loc = field(m[1], "loc");
    if (loc) sitemaps.push(loc);
  }
  for (const m of xml.matchAll(block("url"))) {
    const loc = field(m[1], "loc");
    if (loc) urls.push({ loc, lastmod: field(m[1], "lastmod") });
    if (urls.length >= MAX_URLS) break;
  }
  return { urls, sitemaps };
}

/** Addresses of single job pages on the common career-site systems and on home-made sites. */
const JOB_PATH = /\/(?:job|jobs|job-detail|jobdetail|jobdetails|vacancy|vacancies|opening|openings|position|positions|requisition|requisitions|careers?\/job|career\/jobs?|en\/sites\/[^/]+\/job)\/|[?&](?:jobid|job_id|jobreqid|reqid|requisitionid)=|\/JobDetail|\/jobdetail\.ftl|\/career\/(?=[a-z0-9-]*[a-z]-[a-z])[a-z0-9-]{6,}\/?$/i;
/** Index pages that aren't a single job. */
const LISTING_PATH = /\/(?:jobs|job|vacancies|careers?)\/?(?:$|\?)|\/search\/?(?:$|\?)|\/go\/|\/category\/|\/jobs\/(?:countries|sectors|companies|locations|categories)\/|\/jobs\/[a-z-]+-jobs\/?$/i;

export function isJobPageUrl(u: string): boolean {
  return JOB_PATH.test(u) && !LISTING_PATH.test(u);
}

/** Words in the job page address (most career sites put the title there). */
function slugWords(u: string): string {
  try {
    const path = decodeURIComponent(new URL(u).pathname);
    return path.replace(/[-_/+.]+/g, " ").replace(/\b\d+\b/g, " ").replace(/\s+/g, " ").toLowerCase().trim();
  } catch {
    return "";
  }
}

/**
 * Leaves out translated copies of a page (/de/job/...), and, on sites whose
 * job addresses end in a job number, the listing pages that have none
 * (e.g. /jobs/australia/perth/ next to /jobs/safety-officer-52580669/).
 */
export function singleJobPages(entries: SitemapEntry[]): SitemapEntry[] {
  const path = (e: SitemapEntry) => new URL(e.loc).pathname;
  const valid = entries.filter((e) => URL.canParse(e.loc));
  const main = valid.filter((e) => !/^\/(?:de|fr|es|it|pt|nl|pl|ar|zh|ja|ru|tr|no|sv|da)(?:-[a-z]{2})?\//i.test(path(e)));
  const list = main.length ? main : valid;
  const numbered = list.filter((e) => /-\d{6,}\/?$/.test(path(e)));
  return numbered.length >= 10 ? numbered : list;
}

const OTHER_ROLE = /\b(?:accountant|accounting|finance|sales|marketing|cashier|driver|chef|cook|nurse|doctor|teacher|developer|software|designer|receptionist|secretary|buyer|procurement|legal|lawyer|hr|recruiter|talent|it|data|electrician|plumber|welder|mechanic|technician|operator|storekeeper|warehouse|logistics|customer service|barista|waiter|housekeeping)\b/;

/**
 * Ranks sitemap job pages: HSE words in the address first, unknown addresses
 * (only an id) next, and addresses that clearly name another job are dropped.
 */
/** Places the owner targets: job pages naming them are opened first. */
export const TARGET_PLACES = ["saudi", "ksa", "riyadh", "jeddah", "dammam", "khobar", "jubail", "yanbu", "neom", "tabuk", "uae", "emirates", "dubai", "abu dhabi", "sharjah", "ruwais", "qatar", "doha", "oman", "muscat", "sohar", "kuwait", "bahrain", "manama", "pakistan", "karachi", "lahore", "islamabad", "rawalpindi", "daharki", "multan", "faisalabad", "australia", "perth", "brisbane", "sydney", "melbourne", "adelaide", "darwin", "queensland"];
/** Hosts that serve many companies: only the company's own path is read there. */
const SHARED_HOSTS = /(?:^|\.)careers-page\.com$|(?:^|\.)selectminds\.com$/i;

export function rankJobPages(entries: SitemapEntry[], keywords: string[], maxDaysOld: number | undefined, now = Date.now(), places: string[] = TARGET_PLACES): SitemapEntry[] {
  const terms = [...HSE_TITLE_TERMS, ...keywords.map((k) => k.toLowerCase())].map((t) => t.replace(/&/g, " ").trim()).filter(Boolean);
  const scored: { e: SitemapEntry; score: number; t: number }[] = [];
  for (const e of singleJobPages(entries.filter((x) => isJobPageUrl(x.loc)))) {
    const t = e.lastmod ? Date.parse(e.lastmod) : NaN;
    if (maxDaysOld && Number.isFinite(t) && now - t > maxDaysOld * 86_400_000) continue;
    const words = ` ${slugWords(e.loc)} `;
    const hse = terms.some((x) => words.includes(` ${x} `) || (x.length > 4 && words.includes(x)));
    const hasWords = /[a-z]{3,}.*[a-z]{3,}.*[a-z]{3,}/.test(words.replace(/\b(?:job|jobs|en|us|careers?|detail|details|requisitions?|sites?)\b/g, ""));
    if (!hse && hasWords && OTHER_ROLE.test(words)) continue;
    const near = places.some((pl) => words.includes(` ${pl} `) || words.includes(pl.replace(" ", "")));
    scored.push({ e, score: (hse ? 2 : hasWords ? 0 : 1) + (near ? 1.5 : 0), t: Number.isFinite(t) ? t : 0 });
  }
  return scored.sort((a, b) => b.score - a.score || b.t - a.t).map((s) => s.e);
}

/** A short quote of the advert: its requirements when it has them, otherwise its start. */
export function excerpt(text: string): string {
  if (text.length <= EXCERPT_CHARS) return text;
  const at = text.search(/\b(?:requirements?|qualifications?|what you(?:'ll| will)? need|about you)\b/i);
  const start = at > 0 && at < text.length - 120 ? at : 0;
  const quote = `${start ? "…" : ""}${text.slice(start, start + EXCERPT_CHARS).trim()}…`;
  // Who may apply matters most: a "Saudi nationals only" line is never cut off.
  const who = /[^.\n•]{0,80}\b(?:nationals?|nationality|locals only|citizens?)\b[^.\n•]{0,80}/i.exec(text)?.[0].trim();
  return who && !quote.includes(who) ? `${quote}\n${who}.` : quote;
}

export class CareerSiteProvider implements JobSourceProvider {
  readonly providerName = "career_site";
  readonly sourceKind = "career_page" as const;
  readonly displayName: string;

  constructor(
    private readonly siteUrl: string,
    private readonly companyName: string | null,
    private readonly sitemapUrl: string | null = null,
    /** Job pages already saved (skipped so each run reaches new ones). */
    private readonly known: Set<string> = new Set(),
    /** Agencies that hire worldwide: only these countries are kept. */
    private readonly countries: string[] = [],
    private readonly excerptOnly = false,
  ) {
    this.displayName = `Career site: ${companyName || siteUrl}`;
  }

  isConfigured(): boolean {
    return validatePublicUrl(this.siteUrl).ok && (!this.sitemapUrl || validatePublicUrl(this.sitemapUrl).ok);
  }

  getSourceUrl(): string {
    return this.siteUrl;
  }

  /** All job-page entries from the site's sitemaps. */
  async sitemapEntries(): Promise<{ entries: SitemapEntry[]; requests: number; sitemapsRead: number }> {
    const v = validatePublicUrl(this.siteUrl);
    if (!v.ok) throw new ProviderError("invalid_config", v.error);
    const origin = v.url.origin;
    const start = this.sitemapUrl ? [this.sitemapUrl] : await robotsSitemaps(origin);
    const queue = start.length ? [...start] : [`${origin}/sitemap.xml`];
    const seen = new Set<string>();
    const entries: SitemapEntry[] = [];
    let requests = 0;
    let sitemapsRead = 0;
    while (queue.length && seen.size < MAX_SITEMAPS) {
      const next = queue.shift()!;
      if (seen.has(next)) continue;
      seen.add(next);
      const sv = validatePublicUrl(next);
      if (!sv.ok || !(await robotsAllows(sv.url))) continue;
      requests++;
      let xml: string;
      try {
        const res = await fetchText(sv.url.toString(), { label: "Sitemap", attempts: 2, maxBytes: 15 * 1024 * 1024, headers: { Accept: "application/xml,text/xml" } });
        if (res.status !== 200) continue;
        xml = res.text;
      } catch {
        continue;
      }
      sitemapsRead++;
      const parsed = parseSitemap(xml);
      entries.push(...parsed.urls);
      // Job sitemaps first when a sitemap index lists several.
      queue.push(...parsed.sitemaps.sort((a, b) => Number(/job|career|vacanc|requisition|posting/i.test(b)) - Number(/job|career|vacanc|requisition|posting/i.test(a))));
    }
    return { entries: this.withinSite(v.url, entries), requests, sitemapsRead };
  }

  /** On a multi-brand or shared host, only pages under the address's own path. */
  private withinSite(site: URL, entries: SitemapEntry[]): SitemapEntry[] {
    const prefix = site.pathname.replace(/[^/]*$/, "");
    const onHost = entries.filter((e) => {
      try {
        return new URL(e.loc).hostname === site.hostname;
      } catch {
        return false;
      }
    });
    if (prefix === "/" || prefix === "") return onHost;
    const under = onHost.filter((e) => new URL(e.loc).pathname.startsWith(prefix));
    return under.some((e) => isJobPageUrl(e.loc)) || SHARED_HOSTS.test(site.hostname) ? under : onHost;
  }

  async healthCheck(): Promise<HealthResult> {
    const { entries, sitemapsRead } = await this.sitemapEntries();
    if (!sitemapsRead) return { ok: false, message: "The site has no sitemap the app may read, so its jobs can't be found automatically. Open the site yourself, or set job alerts on it." };
    // An empty job sitemap (e.g. SuccessFactors with no openings today) still works once jobs are posted.
    if (!entries.length) return { ok: true, message: "The site's job sitemap is empty today (no open jobs). The app checks it again on every run." };
    const jobs = entries.filter((e) => isJobPageUrl(e.loc)).length;
    return jobs
      ? { ok: true, message: `The sitemap lists ${jobs} job pages.` }
      : { ok: false, message: "The sitemap lists no job pages right now. The site may have no openings, or it shows jobs in a way the app can't read. Try again later, or set a job alert." };
  }

  async searchJobs(queries: SearchQuery[], options: SearchOptions): Promise<ProviderSearchResult> {
    const { entries, requests: sitemapRequests, sitemapsRead } = await this.sitemapEntries();
    if (!sitemapsRead) throw new ProviderError("not_found", "No readable sitemap on this career site (or robots.txt doesn't allow it), so its jobs can't be found automatically.");
    const keywords = [...new Set(queries.map((q) => q.keyword))];
    const ranked = rankJobPages(entries, keywords, options.maxDaysOld).filter((e) => !this.known.has(e.loc));
    const pages = ranked.slice(0, CAREER_SITE_PAGES_PER_RUN);
    let requests = sitemapRequests;
    let blocked = 0;
    let noData = 0;
    const all: NormalisedJob[] = [];
    const opened: string[] = [];
    const delay = await robotsCrawlDelay(new URL(this.siteUrl).origin);
    const stopAt = Date.now() + CAREER_SITE_TIME_MS;
    for (const p of pages) {
      if (Date.now() > stopAt) break;
      if (delay && opened.length) await new Promise((r) => setTimeout(r, delay));
      opened.push(p.loc);
      const pv = validatePublicUrl(p.loc);
      if (!pv.ok) continue;
      if (!(await robotsAllows(pv.url))) {
        blocked++;
        continue;
      }
      requests++;
      try {
        const res = await fetchText(pv.url.toString(), { label: "Job page", attempts: 2, headers: { Accept: "text/html,application/xhtml+xml" } });
        if (res.status !== 200) continue;
        const postings = extractJobPostings(res.text);
        if (!postings.length) noData++;
        const page = new CareerPageProvider(p.loc, this.companyName);
        for (const n of postings.slice(0, 3)) {
          const j = page.normaliseJob(n);
          if (j && this.excerptOnly) j.description = excerpt(j.description);
          if (j) all.push({ ...j, sourceName: "Company career site", jobUrl: j.jobUrl ?? p.loc, sourceUpdatedAt: p.lastmod, raw: { provider: "career_site", site: this.siteUrl, page: p.loc } });
        }
      } catch {
        // One page failing doesn't stop the others.
      }
    }
    const relevant = filterRelevant(all, queries);
    const jobs = relevant.filter((j) => inCountries(j, this.countries));
    const notes = [`${ranked.length} new job pages in the sitemap (${options.maxDaysOld ?? "any"} days), ${opened.length} opened, ${jobs.length} HSE jobs.`];
    if (relevant.length > jobs.length) notes.push(`${relevant.length - jobs.length} HSE jobs in other countries skipped.`);
    if (ranked.length > opened.length) notes.push(`${ranked.length - opened.length} more pages are opened in the next runs.`);
    if (blocked) notes.push(`${blocked} pages skipped because robots.txt doesn't allow them.`);
    if (noData) notes.push(`${noData} pages had no structured job data.`);
    // Pages read are remembered (newest 3000) so the next runs open pages not read yet.
    const readPages = [...opened, ...this.known].slice(0, 1500);
    return { jobs, totalReported: ranked.length, pagesFetched: opened.length, requestsMade: requests, notes, state: { read_pages: readPages } };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    return new CareerPageProvider(this.siteUrl, this.companyName).normaliseJob(input);
  }
}
