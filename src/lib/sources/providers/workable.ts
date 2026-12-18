/**
 * Workable public job widget (no key needed). Many Gulf employers and
 * recruiters post on Workable.
 * Endpoint (checked 2026-12-18, response read directly):
 *   GET https://apply.workable.com/api/v1/widget/accounts/{account}?details=true
 *   -> { name, description, jobs: [{ title, shortcode, employment_type, telecommuting, department,
 *        url, shortlink, application_url, published_on, created_at, country, city, state,
 *        education, experience, industry, locations: [{ country, countryCode, city, region }],
 *        description (HTML, with details=true) }] }
 * Account names come from the company's apply.workable.com/<account> address; never guessed.
 */
import { baseUrl, fetchJson } from "../http";
import { cleanLine, detectCountryAndCity, detectWorkArrangement, htmlToText, toIso } from "../text";
import { emptyJob, filterRelevant, safeUrl } from "../common";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

export const WORKABLE_ACCOUNT_RE = /^[a-z0-9][a-z0-9-]{0,99}$/i;

interface WkLocation {
  country?: string;
  countryCode?: string;
  city?: string;
  region?: string;
}

interface WkJob {
  title?: string;
  shortcode?: string;
  employment_type?: string;
  telecommuting?: boolean;
  department?: string;
  url?: string;
  shortlink?: string;
  published_on?: string;
  created_at?: string;
  country?: string;
  city?: string;
  state?: string;
  experience?: string;
  industry?: string;
  locations?: WkLocation[];
  description?: string;
}

interface WkResponse {
  name?: string;
  jobs?: WkJob[];
}

export class WorkableProvider implements JobSourceProvider {
  readonly providerName = "workable";
  readonly sourceKind = "ats" as const;
  readonly displayName: string;

  constructor(
    private readonly account: string,
    private readonly companyName: string | null,
  ) {
    this.displayName = `Workable: ${companyName || account}`;
  }

  isConfigured(): boolean {
    return WORKABLE_ACCOUNT_RE.test(this.account);
  }

  getSourceUrl(): string {
    return `https://apply.workable.com/${encodeURIComponent(this.account)}/`;
  }

  private async fetchAccount(): Promise<WkResponse> {
    if (!this.isConfigured()) throw new ProviderError("invalid_config", "Workable: the account name is not valid.");
    const url = `${baseUrl("WORKABLE_BASE_URL", "https://apply.workable.com")}/api/v1/widget/accounts/${encodeURIComponent(this.account)}?details=true`;
    try {
      const res = await fetchJson<WkResponse>(url, { label: `Workable account "${this.account}"`, attempts: 3, maxBytes: 20 * 1024 * 1024 });
      if (!Array.isArray(res.jobs)) throw new ProviderError("invalid_response", `Workable account "${this.account}": answered without a jobs list.`);
      return res;
    } catch (e) {
      if (e instanceof ProviderError && e.kind === "not_found") throw new ProviderError("not_found", `Workable account "${this.account}" does not exist or is not public.`, 404);
      throw e;
    }
  }

  async healthCheck(): Promise<HealthResult> {
    const res = await this.fetchAccount();
    return { ok: true, message: `Workable account "${this.account}" is public with ${res.jobs!.length} open jobs.` };
  }

  async searchJobs(queries: SearchQuery[], _options: SearchOptions): Promise<ProviderSearchResult> {
    void _options; // One response holds every job; there is no paging.
    const res = await this.fetchAccount();
    const company = cleanLine(res.name) ?? null;
    const all = res.jobs!.map((j) => this.normaliseJob(j, company)).filter((j): j is NormalisedJob => j !== null);
    const jobs = filterRelevant(all, queries);
    return { jobs, totalReported: all.length, pagesFetched: 1, requestsMade: 1, notes: [`${all.length} jobs on the account, ${jobs.length} HSE-related.`] };
  }

  normaliseJob(input: unknown, accountName: string | null = null): NormalisedJob | null {
    const raw = input as WkJob;
    const title = cleanLine(raw?.title);
    const link = safeUrl(raw?.url ?? raw?.shortlink);
    if (!title || !link || !raw.shortcode) return null;
    const places = (raw.locations?.length ? raw.locations : [{ city: raw.city, region: raw.state, country: raw.country }])
      .map((l) => [l.city, l.region, l.country].filter(Boolean).join(", "))
      .filter(Boolean);
    const location = cleanLine(places.join(" | ")) ?? null;
    const detected = detectCountryAndCity(location ?? "");
    const employment = cleanLine(raw.employment_type);
    return {
      ...emptyJob({ sourceName: "Workable", sourceKind: "ats", title }),
      sourceJobId: `${this.account}:${raw.shortcode}`,
      company: this.companyName ?? accountName ?? this.account,
      description: htmlToText(raw.description),
      location,
      country: detected.country ?? cleanLine(raw.country) ?? null,
      city: detected.city ?? cleanLine(raw.city) ?? null,
      jobUrl: link,
      postedAt: toIso(raw.published_on ?? raw.created_at),
      employmentType: employment ?? null,
      workArrangement: raw.telecommuting ? "remote" : detectWorkArrangement(title, location),
      raw: { provider: "workable", account: this.account, department: cleanLine(raw.department), industry: cleanLine(raw.industry), experience: cleanLine(raw.experience) },
    };
  }
}
