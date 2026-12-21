/**
 * Career sites that publish their whole job list as one public JSON file,
 * which their own jobs page loads (e.g. jobs.kbr.com loads data/kbr-jobs.json,
 * checked 2026-12-21: { generated_at, total_jobs, jobs: [{ id, title, location,
 * department, employment_type, is_remote, application_url }] }).
 * The app finds the file only from the jobs page's own code, never by guessing.
 */
import { fetchJson, validatePublicUrl } from "../http";
import { robotsAllows } from "../robots";
import { cleanLine, detectCountryAndCity, detectWorkArrangement, htmlToText, toIso } from "../text";
import { emptyJob, filterRelevant, safeUrl } from "../common";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

interface FeedJob {
  id?: string | number;
  title?: string;
  location?: string;
  department?: string;
  employment_type?: string;
  is_remote?: string | boolean;
  application_url?: string;
  url?: string;
  apply_url?: string;
  description?: string;
  posted_at?: string;
  date_posted?: string;
}

/** JSON files with "job" in the name that a jobs page's code loads, resolved against the page. */
export function jobFeedLinksInHtml(html: string, pageUrl: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/["']((?:https?:\/\/[^"'\s]+\/|\/)?[\w./-]*jobs?[\w-]*\.json)["']/gi)) {
    try {
      const u = new URL(m[1], pageUrl);
      if (u.hostname === new URL(pageUrl).hostname) out.add(u.toString());
    } catch {
      // Not a usable address.
    }
  }
  return [...out].slice(0, 3);
}

export function feedJobs(data: unknown): FeedJob[] | null {
  const list = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { jobs?: unknown }).jobs) ? (data as { jobs: unknown[] }).jobs : null;
  if (!list) return null;
  const jobs = list.filter((j): j is FeedJob => !!j && typeof j === "object" && typeof (j as FeedJob).title === "string");
  return jobs.some((j) => safeUrl(j.application_url ?? j.apply_url ?? j.url)) ? jobs : null;
}

export class JsonFeedProvider implements JobSourceProvider {
  readonly providerName = "json_feed";
  readonly sourceKind = "career_page" as const;
  readonly displayName: string;

  constructor(
    private readonly url: string,
    private readonly companyName: string | null,
  ) {
    this.displayName = `Career site: ${companyName || safeHost(url)}`;
  }

  isConfigured(): boolean {
    return validatePublicUrl(this.url).ok;
  }

  getSourceUrl(): string {
    const v = validatePublicUrl(this.url);
    return v.ok ? `${v.url.origin}/` : this.url;
  }

  private async load(): Promise<FeedJob[]> {
    const v = validatePublicUrl(this.url);
    if (!v.ok) throw new ProviderError("invalid_config", v.error);
    if (!(await robotsAllows(v.url))) throw new ProviderError("auth", `${v.url.hostname} doesn't allow automated reading (robots.txt).`);
    const data = await fetchJson<unknown>(v.url.toString(), { label: `${this.companyName ?? v.url.hostname} jobs list`, attempts: 2, maxBytes: 10 * 1024 * 1024 });
    const jobs = feedJobs(data);
    if (!jobs) throw new ProviderError("invalid_response", `${v.url.hostname}: the jobs list has changed and can't be read any more.`);
    return jobs;
  }

  async healthCheck(): Promise<HealthResult> {
    const jobs = await this.load();
    return { ok: true, message: `The site's jobs list has ${jobs.length} open jobs.` };
  }

  async searchJobs(queries: SearchQuery[], options: SearchOptions): Promise<ProviderSearchResult> {
    void options; // The list has no dates; new jobs count from when the app first finds them.
    const raw = await this.load();
    const all = raw.map((j) => this.normaliseJob(j)).filter((j): j is NormalisedJob => j !== null);
    const jobs = filterRelevant(all, queries);
    return { jobs, totalReported: all.length, pagesFetched: 1, requestsMade: 1, notes: [`${all.length} open jobs in the list, ${jobs.length} HSE-related.`] };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const r = input as FeedJob;
    const title = cleanLine(r?.title);
    const link = safeUrl(r?.application_url ?? r?.apply_url ?? r?.url);
    if (!title || !link) return null;
    const location = cleanLine(r.location) ?? null;
    const detected = detectCountryAndCity(location ?? "");
    const remote = r.is_remote === true || /^yes$/i.test(String(r.is_remote ?? ""));
    return {
      ...emptyJob({ sourceName: "Company career site", sourceKind: "career_page", title }),
      sourceJobId: `${safeHost(this.url)}:${cleanLine(String(r.id ?? "")) ?? link}`,
      company: this.companyName,
      description: htmlToText(r.description),
      location,
      country: detected.country,
      city: detected.city,
      jobUrl: link,
      postedAt: toIso(r.posted_at ?? r.date_posted),
      employmentType: cleanLine(r.employment_type) ?? null,
      workArrangement: remote ? "remote" : detectWorkArrangement(title, location),
      raw: { provider: "json_feed", feed: this.url, department: cleanLine(r.department) },
    };
  }
}

function safeHost(u: string): string {
  try {
    return new URL(u).hostname;
  } catch {
    return u;
  }
}
