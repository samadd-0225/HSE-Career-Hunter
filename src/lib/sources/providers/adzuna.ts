/**
 * Adzuna job search API.
 * Docs (checked 2026-12-18): https://developer.adzuna.com/docs/search
 *   GET https://api.adzuna.com/v1/api/jobs/{country}/search/{page}?app_id&app_key&results_per_page&what&what_exclude&where
 *   Results: id, title, description (snippet), redirect_url, created, company.display_name,
 *            location.display_name/area, salary_min, salary_max, salary_is_predicted,
 *            contract_type, contract_time, category.label
 * Adzuna does not cover the Gulf or Pakistan; only the country codes below are accepted.
 * Keys come from env only: ADZUNA_APP_ID, ADZUNA_APP_KEY.
 */
import { baseUrl, fetchJson } from "../http";
import { cleanLine, countryNameFromCode, detectCountryAndCity, detectWorkArrangement, htmlToText, toIso, toNumber } from "../text";
import { emptyJob, safeUrl, type ProviderContext } from "../common";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

/** Country codes Adzuna lists for its job search API. */
export const ADZUNA_COUNTRIES: Record<string, string> = {
  gb: "United Kingdom", us: "United States", au: "Australia", ca: "Canada", de: "Germany", fr: "France", nl: "Netherlands",
  pl: "Poland", za: "South Africa", in: "India", it: "Italy", at: "Austria", br: "Brazil", mx: "Mexico", sg: "Singapore",
};
const CURRENCY: Record<string, string> = { gb: "GBP", us: "USD", au: "AUD", ca: "CAD", de: "EUR", fr: "EUR", nl: "EUR", pl: "PLN", za: "ZAR", in: "INR", it: "EUR", at: "EUR", br: "BRL", mx: "MXN", sg: "SGD" };

export const ADZUNA_DAILY_LIMIT = Number(process.env.ADZUNA_DAILY_LIMIT ?? 200);

export function adzunaConfigured(): boolean {
  return Boolean(process.env.ADZUNA_APP_ID?.trim() && process.env.ADZUNA_APP_KEY?.trim());
}

interface AdzunaJob {
  id?: string | number;
  title?: string;
  description?: string;
  redirect_url?: string;
  created?: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string | number;
  contract_type?: string;
  contract_time?: string;
  category?: { label?: string; tag?: string };
}

interface AdzunaResponse {
  results?: AdzunaJob[];
  count?: number;
  mean?: number;
}

export class AdzunaProvider implements JobSourceProvider {
  readonly providerName = "adzuna";
  readonly sourceKind = "api" as const;
  readonly displayName: string;
  private readonly country: string;

  constructor(
    country: string,
    private readonly ctx: ProviderContext,
  ) {
    this.country = country.toLowerCase();
    this.displayName = `Adzuna (${this.country.toUpperCase()})`;
  }

  isConfigured(): boolean {
    return adzunaConfigured() && this.country in ADZUNA_COUNTRIES;
  }

  getSourceUrl(): string {
    return "https://www.adzuna.com/";
  }

  private url(page: number, params: Record<string, string>): string {
    if (!adzunaConfigured()) throw new ProviderError("not_configured", "Adzuna: add ADZUNA_APP_ID and ADZUNA_APP_KEY.");
    if (!(this.country in ADZUNA_COUNTRIES)) throw new ProviderError("invalid_config", `Adzuna does not cover "${this.country}".`);
    const qs = new URLSearchParams({ app_id: process.env.ADZUNA_APP_ID!.trim(), app_key: process.env.ADZUNA_APP_KEY!.trim(), "content-type": "application/json", ...params });
    return `${baseUrl("ADZUNA_BASE_URL", "https://api.adzuna.com")}/v1/api/jobs/${this.country}/search/${page}?${qs}`;
  }

  private async request(page: number, params: Record<string, string>): Promise<AdzunaResponse> {
    const label = `Adzuna ${this.country.toUpperCase()}`;
    if (!(await this.ctx.reserve("adzuna"))) throw new ProviderError("quota_exhausted", `${label}: the app's daily cap of ${ADZUNA_DAILY_LIMIT} Adzuna requests is used up (resets at midnight UTC).`);
    const res = await fetchJson<AdzunaResponse>(this.url(page, params), { label, attempts: 2 });
    if (!Array.isArray(res.results)) throw new ProviderError("invalid_response", `${label}: answered without a results list.`);
    return res;
  }

  async healthCheck(): Promise<HealthResult> {
    if (!this.isConfigured()) return { ok: false, message: adzunaConfigured() ? `Adzuna does not cover ${this.country.toUpperCase()}.` : "Adzuna keys are not set." };
    const res = await this.request(1, { what: "HSE", results_per_page: "1" });
    return { ok: true, message: `Adzuna ${this.country.toUpperCase()} answered (${res.count ?? res.results!.length} jobs for "HSE"). Used 1 request.` };
  }

  async searchJobs(queries: SearchQuery[], options: SearchOptions): Promise<ProviderSearchResult> {
    const out: ProviderSearchResult = { jobs: [], totalReported: 0, pagesFetched: 0, requestsMade: 0, notes: [] };
    for (const q of queries) {
      const params: Record<string, string> = { what: q.keyword, results_per_page: String(Math.min(50, options.resultsPerPage)) };
      if (q.location) params.where = q.location;
      // Newest first, and only recent adverts when a limit is set.
      if (options.maxDaysOld) {
        params.max_days_old = String(options.maxDaysOld);
        params.sort_by = "date";
      }
      if (q.excluded?.length) params.what_exclude = q.excluded.join(" ");
      for (let page = 1; page <= options.maxPages; page++) {
        let res: AdzunaResponse;
        try {
          res = await this.request(page, params);
        } catch (e) {
          if (e instanceof ProviderError && e.kind === "quota_exhausted" && out.requestsMade > 0) {
            out.notes.push(e.message);
            return out;
          }
          throw e;
        }
        out.requestsMade++;
        out.pagesFetched++;
        if (page === 1) out.totalReported = (out.totalReported ?? 0) + (Number(res.count) || 0);
        for (const raw of res.results!) {
          const job = this.normaliseJob(raw);
          if (job) out.jobs.push(job);
        }
        if (res.results!.length < Number(params.results_per_page)) break;
      }
    }
    return out;
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const raw = input as AdzunaJob;
    const title = cleanLine(raw?.title);
    const rawLink = safeUrl(raw?.redirect_url);
    if (!title || !rawLink) return null;
    // Adzuna adds utm_source=<app_id> to links; drop tracking parameters.
    const u = new URL(rawLink);
    [...u.searchParams.keys()].filter((k) => /^utm_/i.test(k)).forEach((k) => u.searchParams.delete(k));
    const link = u.toString();
    const location = cleanLine(raw.location?.display_name);
    const detected = detectCountryAndCity(location);
    const description = htmlToText(raw.description);
    const predicted = String(raw.salary_is_predicted ?? "0") === "1";
    const min = toNumber(raw.salary_min);
    const max = toNumber(raw.salary_max);
    const contract = [raw.contract_time, raw.contract_type].filter(Boolean).map((s) => String(s).replace(/_/g, " ")).join(", ");
    return {
      ...emptyJob({ sourceName: "Adzuna", sourceKind: "api", title }),
      sourceJobId: raw.id !== undefined && raw.id !== null ? String(raw.id) : null,
      company: cleanLine(raw.company?.display_name),
      description,
      location,
      // Each Adzuna search is for one country, so that country is authoritative.
      country: countryNameFromCode(this.country) ?? ADZUNA_COUNTRIES[this.country] ?? null,
      city: detected.country === (countryNameFromCode(this.country) ?? ADZUNA_COUNTRIES[this.country]) ? detected.city : null,
      jobUrl: link,
      postedAt: toIso(raw.created),
      employmentType: contract || null,
      // Adzuna estimates some salaries; only advertised figures are stored as numbers.
      salaryMin: predicted ? null : min,
      salaryMax: predicted ? null : max !== null && min !== null && max < min ? null : max,
      salaryCurrency: !predicted && (min || max) ? CURRENCY[this.country] ?? null : null,
      salaryText: predicted && (min || max) ? `Adzuna estimate: ${[min, max].filter(Boolean).join(" - ")} ${CURRENCY[this.country] ?? ""}`.trim() : null,
      workArrangement: detectWorkArrangement(title, location, description),
      raw: { provider: "adzuna", country: this.country, category: cleanLine(raw.category?.label), area: raw.location?.area?.slice(0, 5) ?? null, salary_is_predicted: predicted, snippet_only: true },
    };
  }
}
