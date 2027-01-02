/**
 * Manatal career pages (www.careers-page.com/<slug>), used by many Gulf and
 * Pakistani recruitment agencies. The pages themselves only render in a
 * browser, so the app reads Manatal's public Career Page API instead.
 * Docs (checked 2026-12-21): https://developers.manatal.com/llms.txt
 *   Current career pages:
 *     GET https://api.careers-page.com/open/v1/career-pages/{slug}/job-posts?page=1&size=250&created_at__gte=dd-MM-yyyy
 *       -> { items: [{ id, status, location: { country, city }, translations: [{ name, description }] }], total, pages }
 *     GET https://api.careers-page.com/open/v1/job-posts/{id} -> { ..., published_at, created_at }
 *   Legacy career pages (answer CAREER_PAGE_NOT_FOUND above):
 *     GET https://api.manatal.com/open/v3/career-page/{slug}/jobs/?page=1&page_size=100&created_at__gte=yyyy-MM-dd
 *       -> { count, results: [{ id, hash, position_name, description, city, country, location_display, contract_details }] }
 * Job pages: current https://{slug}.careers-page.com/jobs/{id} (e.g. hrsi.careers-page.com/jobs/f73a0c04-…),
 * legacy https://www.careers-page.com/{slug}/job/{hash}.
 */
import { baseUrl, fetchJson } from "../http";
import { cleanLine, detectCountryAndCity, detectWorkArrangement, htmlToText, toIso } from "../text";
import { emptyJob, filterRelevant, inCountries } from "../common";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

export const MANATAL_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,79}$/;
/** Detail requests per run (only for posts whose title already looks relevant). */
export const MANATAL_DETAILS_PER_RUN = 20;
const MAX_PAGES = 4;
const DAY = 86_400_000;

interface CurrentPost {
  id?: string;
  status?: string;
  location?: { country?: string; city?: string; state?: string };
  translations?: { language_code?: string; name?: string; description?: string }[];
  translation?: { name?: string; description?: string };
  published_at?: string;
  created_at?: string;
  contract_details?: string;
  work_type?: string;
}

interface LegacyJob {
  id?: number;
  hash?: string;
  position_name?: string;
  description?: string;
  city?: string;
  country?: string;
  location_display?: string;
  contract_details?: string;
  is_remote?: boolean | null;
}

/** Slug from a careers-page.com address. */
export function manatalSlugFromUrl(input: string): string | null {
  try {
    const u = new URL(input);
    if (!/^(?:www\.)?careers-page\.com$/i.test(u.hostname)) return null;
    const first = u.pathname.split("/").filter(Boolean)[0]?.toLowerCase();
    return first && MANATAL_SLUG_RE.test(first) ? first : null;
  } catch {
    return null;
  }
}

function ddmmyyyy(d: Date): string {
  return `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${d.getUTCFullYear()}`;
}

export class ManatalProvider implements JobSourceProvider {
  readonly providerName = "manatal";
  readonly sourceKind = "ats" as const;
  readonly displayName: string;

  constructor(
    private readonly slug: string,
    private readonly companyName: string | null,
    /** Agencies that hire in many countries: jobs that name another country are left out. */
    private readonly countries: string[] = [],
  ) {
    this.displayName = `Manatal careers: ${companyName || slug}`;
  }

  isConfigured(): boolean {
    return MANATAL_SLUG_RE.test(this.slug);
  }

  getSourceUrl(): string {
    return `https://www.careers-page.com/${encodeURIComponent(this.slug)}`;
  }

  private label(): string {
    return `careers-page.com "${this.slug}"`;
  }

  private async currentPage(page: number, since: Date | null): Promise<{ items: CurrentPost[]; total: number; pages: number } | null> {
    const qs = new URLSearchParams({ page: String(page), size: "250" });
    if (since) qs.set("created_at__gte", ddmmyyyy(since));
    const base = baseUrl("MANATAL_CAREERS_BASE_URL", "https://api.careers-page.com");
    try {
      const r = await fetchJson<{ items?: CurrentPost[]; total?: number; pages?: number }>(`${base}/open/v1/career-pages/${encodeURIComponent(this.slug)}/job-posts?${qs}`, { label: this.label(), attempts: 2 });
      if (!Array.isArray(r.items)) throw new ProviderError("invalid_response", `${this.label()}: answered without a job list.`);
      return { items: r.items, total: r.total ?? r.items.length, pages: r.pages ?? 1 };
    } catch (e) {
      if (e instanceof ProviderError && e.kind === "not_found") return null; // Not a current career page: try the legacy one.
      throw e;
    }
  }

  private async legacyPage(page: number, since: Date | null): Promise<{ results: LegacyJob[]; count: number }> {
    const qs = new URLSearchParams({ page: String(page), page_size: "100" });
    if (since) qs.set("created_at__gte", since.toISOString().slice(0, 10));
    const base = baseUrl("MANATAL_LEGACY_BASE_URL", "https://api.manatal.com");
    try {
      const r = await fetchJson<{ results?: LegacyJob[]; count?: number }>(`${base}/open/v3/career-page/${encodeURIComponent(this.slug)}/jobs/?${qs}`, { label: this.label(), attempts: 2 });
      if (!Array.isArray(r.results)) throw new ProviderError("invalid_response", `${this.label()}: answered without a job list.`);
      return { results: r.results, count: r.count ?? r.results.length };
    } catch (e) {
      if (e instanceof ProviderError && e.kind === "not_found") throw new ProviderError("not_found", `There is no careers-page.com page called "${this.slug}". Check the address.`, 404);
      throw e;
    }
  }

  async healthCheck(): Promise<HealthResult> {
    if (!this.isConfigured()) throw new ProviderError("invalid_config", "careers-page.com: the page name is not valid.");
    const cur = await this.currentPage(1, null);
    if (cur) return { ok: true, message: `careers-page.com jobs feed answered: ${cur.total} open job${cur.total === 1 ? "" : "s"}.` };
    const leg = await this.legacyPage(1, null);
    return { ok: true, message: `careers-page.com jobs feed answered: ${leg.count} open job${leg.count === 1 ? "" : "s"}.` };
  }

  async searchJobs(queries: SearchQuery[], options: SearchOptions): Promise<ProviderSearchResult> {
    if (!this.isConfigured()) throw new ProviderError("invalid_config", "careers-page.com: the page name is not valid.");
    const since = options.maxDaysOld ? new Date(Date.now() - options.maxDaysOld * DAY) : null;
    let requests = 0;
    const listed: NormalisedJob[] = [];
    let total = 0;
    let legacy = false;
    const first = await this.currentPage(1, since);
    requests++;
    if (first) {
      total = first.total;
      listed.push(...first.items.map((p) => this.normaliseJob(p)).filter((j): j is NormalisedJob => j !== null));
      for (let p = 2; p <= Math.min(first.pages, MAX_PAGES); p++) {
        requests++;
        const next = await this.currentPage(p, since);
        listed.push(...(next?.items ?? []).map((x) => this.normaliseJob(x)).filter((j): j is NormalisedJob => j !== null));
      }
    } else {
      legacy = true;
      for (let p = 1; p <= MAX_PAGES; p++) {
        requests++;
        const page = await this.legacyPage(p, since);
        total = page.count;
        listed.push(...page.results.map((x) => this.normaliseJob(x)).filter((j): j is NormalisedJob => j !== null));
        if (p * 100 >= page.count || !page.results.length) break;
      }
    }
    let jobs = filterRelevant(listed, queries).filter((j) => !j.country || inCountries(j, this.countries));
    if (!legacy) {
      // The list has no dates: read the posting date of the relevant ones.
      const out: NormalisedJob[] = [];
      for (const [i, j] of jobs.entries()) {
        if (i >= MANATAL_DETAILS_PER_RUN) {
          out.push(j);
          continue;
        }
        try {
          requests++;
          const base = baseUrl("MANATAL_CAREERS_BASE_URL", "https://api.careers-page.com");
          const d = await fetchJson<CurrentPost>(`${base}/open/v1/job-posts/${encodeURIComponent(String(j.raw.post_id))}`, { label: `${this.label()} job`, attempts: 2 });
          out.push({ ...j, postedAt: toIso(d.published_at ?? d.created_at) ?? j.postedAt });
        } catch {
          out.push(j); // The listing alone is still a real job.
        }
      }
      jobs = out;
    }
    return { jobs, totalReported: total, pagesFetched: requests, requestsMade: requests, notes: [`${listed.length} jobs posted in the last ${options.maxDaysOld ?? "any number of"} days, ${jobs.length} HSE-related.`] };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const raw = input as CurrentPost & LegacyJob;
    if (typeof raw?.hash === "string" || typeof raw?.position_name === "string") return this.normaliseLegacy(raw);
    const tr = raw?.translation ?? raw?.translations?.find((t) => t.language_code === "en") ?? raw?.translations?.[0];
    const title = cleanLine(tr?.name);
    if (!title || !raw.id) return null;
    const country = cleanLine(raw.location?.country);
    const city = cleanLine(raw.location?.city);
    const location = cleanLine([city, country].filter(Boolean).join(", ")) ?? null;
    return {
      ...emptyJob({ sourceName: "Company career site", sourceKind: "ats", title }),
      sourceJobId: `manatal:${this.slug}:${raw.id}`,
      company: this.companyName,
      description: htmlToText(tr?.description),
      location,
      country: country ?? detectCountryAndCity(location ?? "").country,
      city,
      jobUrl: `https://${this.slug}.careers-page.com/jobs/${encodeURIComponent(raw.id)}`,
      postedAt: toIso(raw.published_at ?? raw.created_at),
      workArrangement: raw.work_type === "remote" ? "remote" : raw.work_type === "hybrid" ? "hybrid" : detectWorkArrangement(title, location),
      raw: { provider: "manatal", slug: this.slug, post_id: raw.id },
    };
  }

  private normaliseLegacy(raw: LegacyJob): NormalisedJob | null {
    const title = cleanLine(raw.position_name);
    if (!title || raw.id === undefined || !raw.hash || !/^[A-Za-z0-9]{4,20}$/.test(raw.hash)) return null;
    const location = cleanLine(raw.location_display) ?? cleanLine([raw.city, raw.country].filter(Boolean).join(", ")) ?? null;
    const detected = detectCountryAndCity(location ?? "");
    return {
      ...emptyJob({ sourceName: "Company career site", sourceKind: "ats", title }),
      sourceJobId: `manatal:${this.slug}:${raw.id}`,
      company: this.companyName,
      description: htmlToText(raw.description),
      location,
      country: detected.country ?? cleanLine(raw.country) ?? null,
      city: detected.city ?? cleanLine(raw.city) ?? null,
      jobUrl: `${this.getSourceUrl()}/job/${encodeURIComponent(raw.hash)}`,
      employmentType: cleanLine(raw.contract_details)?.replace(/_/g, " ") ?? null,
      workArrangement: raw.is_remote ? "remote" : detectWorkArrangement(title, location),
      raw: { provider: "manatal", slug: this.slug, job_id: raw.id, legacy: true },
    };
  }
}
