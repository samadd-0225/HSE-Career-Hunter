/**
 * Oracle Taleo "SelectMinds" job sites (<company>.referrals.selectminds.com),
 * used by Petrofac and other contractors. Their sitemap lists only landing
 * pages and the search runs in the browser, so the app reads the public
 * "latest jobs" and "hot jobs" lists, then opens the job pages that look
 * HSE-related (robots.txt allows this on these sites; it is checked every time).
 * Job pages: https://<host>/jobs/<title-slug>-<number>
 *   <h1 class="title">, <h4 class="primary_location">, <dd class="job_post_date"> ("6 days ago"), <div class="job_description">
 */
import { fetchText, validatePublicUrl } from "../http";
import { robotsAllows } from "../robots";
import { cleanLine, decodeEntities, detectCountryAndCity, detectWorkArrangement, htmlToText, toIso } from "../text";
import { emptyJob, filterRelevant } from "../common";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

export const SELECTMINDS_HOST_RE = /^[a-z0-9-]+(?:\.referrals)?\.selectminds\.com$/i;
export const SELECTMINDS_PAGES_PER_RUN = 15;
const LIST_PATHS = ["/", "/latest-jobs", "/hot-jobs"];
const DAY = 86_400_000;

/** Job page links on a SelectMinds list page. */
export function selectMindsJobLinks(html: string, host: string): string[] {
  const esc = host.replace(/\./g, "\\.");
  const re = new RegExp(`https://${esc}/jobs/([a-z0-9]+(?:-[a-z0-9]+)*-\\d{2,9})(?=["'?#])`, "gi");
  const out = new Set<string>();
  for (const m of html.matchAll(re)) out.add(`https://${host}/jobs/${m[1].toLowerCase()}`);
  return [...out];
}

/** "6 days ago", "today", "2 weeks ago", "Nov 26, 2026" -> ISO date. */
export function relativeDate(text: string | null | undefined, now = Date.now()): string | null {
  const t = (text ?? "").toLowerCase().trim();
  if (!t) return null;
  if (/^(?:today|just now|\d+\s+(?:minutes?|hours?)\s+ago)$/.test(t)) return new Date(now).toISOString();
  if (t === "yesterday") return new Date(now - DAY).toISOString();
  const m = /^(\d{1,3})\s+(day|week|month)s?\s+ago$/.exec(t);
  if (!m) return /\b\d{4}\b/.test(t) ? toIso(text) : null;
  const n = Number(m[1]) * (m[2] === "day" ? 1 : m[2] === "week" ? 7 : 30);
  return new Date(now - n * DAY).toISOString();
}

function titleFromSlug(link: string): string {
  const slug = link.split("/jobs/")[1] ?? "";
  return slug.replace(/-\d+$/, "").replace(/-/g, " ");
}

export class SelectMindsProvider implements JobSourceProvider {
  readonly providerName = "selectminds";
  readonly sourceKind = "career_page" as const;
  readonly displayName: string;

  constructor(
    private readonly host: string,
    private readonly companyName: string | null,
    private readonly known: Set<string> = new Set(),
  ) {
    this.displayName = `Career site: ${companyName || host}`;
  }

  isConfigured(): boolean {
    return SELECTMINDS_HOST_RE.test(this.host) && validatePublicUrl(`https://${this.host}/`).ok;
  }

  getSourceUrl(): string {
    return `https://${this.host}/`;
  }

  private async listLinks(): Promise<{ links: string[]; requests: number; read: number }> {
    if (!this.isConfigured()) throw new ProviderError("invalid_config", "SelectMinds: the site address is not valid.");
    const links = new Set<string>();
    let requests = 0;
    let read = 0;
    for (const path of LIST_PATHS) {
      const url = new URL(path, `https://${this.host}/`);
      if (!(await robotsAllows(url))) continue;
      requests++;
      try {
        const res = await fetchText(url.toString(), { label: this.host, attempts: 2, headers: { Accept: "text/html" } });
        if (res.status !== 200) continue;
        read++;
        for (const l of selectMindsJobLinks(res.text, this.host)) links.add(l);
      } catch {
        // Another list page may still answer.
      }
    }
    return { links: [...links], requests, read };
  }

  async healthCheck(): Promise<HealthResult> {
    const { links, read } = await this.listLinks();
    if (!read) return { ok: false, message: `${this.host} could not be read, or robots.txt doesn't allow it.` };
    return links.length ? { ok: true, message: `The site's latest-jobs lists show ${links.length} jobs.` } : { ok: false, message: "The site's job lists show no jobs." };
  }

  async searchJobs(queries: SearchQuery[], options: SearchOptions): Promise<ProviderSearchResult> {
    void options; // Age is checked from each page's post date.
    const { links, requests: listRequests, read } = await this.listLinks();
    if (!read) throw new ProviderError("not_found", `${this.host} could not be read, or robots.txt doesn't allow it.`);
    // Titles are in the links, so only HSE-looking pages are opened.
    const stubs = links.filter((l) => !this.known.has(l)).map((l) => ({ ...emptyJob({ sourceName: "Company career site", sourceKind: "career_page", title: titleFromSlug(l) }), jobUrl: l }));
    const wanted = filterRelevant(stubs, queries).slice(0, SELECTMINDS_PAGES_PER_RUN);
    let requests = listRequests;
    const jobs: NormalisedJob[] = [];
    for (const s of wanted) {
      const url = new URL(s.jobUrl!);
      if (!(await robotsAllows(url))) continue;
      requests++;
      try {
        const res = await fetchText(url.toString(), { label: "Job page", attempts: 2, headers: { Accept: "text/html" } });
        if (res.status !== 200) continue;
        const j = this.normaliseJob({ url: url.toString(), html: res.text });
        if (j) jobs.push(j);
      } catch {
        // One page failing doesn't stop the others.
      }
    }
    const relevant = filterRelevant(jobs, queries);
    const readPages = [...wanted.map((w) => w.jobUrl!), ...this.known].slice(0, 1000);
    return {
      jobs: relevant,
      totalReported: links.length,
      pagesFetched: requests,
      requestsMade: requests,
      notes: [`${links.length} jobs in the latest-jobs lists, ${stubs.length} not read before, ${wanted.length} HSE-related opened.`],
      state: { read_pages: readPages },
    };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const { url, html } = (input ?? {}) as { url?: string; html?: string };
    if (!url || !html) return null;
    const pick = (re: RegExp) => {
      const m = re.exec(html);
      return m ? cleanLine(decodeEntities(m[1].replace(/<[^>]+>/g, " "))) : null;
    };
    const title = pick(/<h1[^>]*class="title"[^>]*>([\s\S]*?)<\/h1>/i);
    if (!title) return null;
    const location = pick(/class="primary_location"[^>]*>([\s\S]*?)<\/h4>/i)?.replace(/^\W+/, "").trim() || null;
    const posted = pick(/<dd class="job_post_date">\s*<span class="field_value">([\s\S]*?)<\/span>/i);
    const ref = pick(/<dd class="job_external_id">\s*<span class="field_value">([\s\S]*?)<\/span>/i);
    const descMatch = /class="job_description"[^>]*>([\s\S]*?)(?:<div[^>]*class="job_inside_info"|<\/article>|$)/i.exec(html);
    const description = htmlToText(descMatch?.[1] ?? "");
    const detected = detectCountryAndCity(location ?? "");
    const id = /-(\d+)$/.exec(url)?.[1] ?? url;
    return {
      ...emptyJob({ sourceName: "Company career site", sourceKind: "career_page", title }),
      sourceJobId: `${this.host}:${id}`,
      company: this.companyName,
      description,
      location,
      country: detected.country,
      city: detected.city,
      jobUrl: url,
      postedAt: relativeDate(posted),
      workArrangement: detectWorkArrangement(title, location),
      raw: { provider: "selectminds", host: this.host, requisition: ref },
    };
  }
}
