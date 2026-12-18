/**
 * Recruitee Careers Site API (public, no key needed). Used by recruitment
 * agencies that fill Gulf HSE and construction roles.
 * Endpoint (documented at docs.recruitee.com/reference/offers; response read
 * directly 2026-12-18):
 *   GET https://{company}.recruitee.com/api/offers/
 *   -> { offers: [{ id, slug, title, company_name, description (HTML), requirements (HTML),
 *        location, city, country, country_code, careers_url, created_at, published_at,
 *        close_at, remote, hybrid, on_site, employment_type_code, status, ... }] }
 * Company names come from the employer's <company>.recruitee.com address; never guessed.
 */
import { baseUrl, fetchJson } from "../http";
import { cleanLine, detectCountryAndCity, htmlToText, toIso } from "../text";
import { emptyJob, filterRelevant, safeUrl } from "../common";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

export const RECRUITEE_COMPANY_RE = /^[a-z0-9][a-z0-9-]{0,62}$/i;

interface RcOffer {
  id?: number;
  slug?: string;
  title?: string;
  company_name?: string;
  description?: string;
  requirements?: string;
  location?: string;
  city?: string;
  country?: string;
  careers_url?: string;
  created_at?: string;
  published_at?: string;
  close_at?: string | null;
  remote?: boolean;
  hybrid?: boolean;
  status?: string;
  employment_type_code?: string;
}

/** Recruitee writes dates as "2026-12-15 11:09:47 UTC". */
function rcDate(v: string | null | undefined): string | null {
  if (!v) return null;
  return toIso(v.replace(" UTC", "Z").replace(" ", "T"));
}

export class RecruiteeProvider implements JobSourceProvider {
  readonly providerName = "recruitee";
  readonly sourceKind = "ats" as const;
  readonly displayName: string;

  constructor(
    private readonly companySlug: string,
    private readonly companyName: string | null,
  ) {
    this.displayName = `Recruitee: ${companyName || companySlug}`;
  }

  isConfigured(): boolean {
    return RECRUITEE_COMPANY_RE.test(this.companySlug);
  }

  getSourceUrl(): string {
    return `https://${this.companySlug}.recruitee.com/`;
  }

  private async fetchOffers(): Promise<RcOffer[]> {
    if (!this.isConfigured()) throw new ProviderError("invalid_config", "Recruitee: the company name is not valid.");
    const override = baseUrl("RECRUITEE_BASE_URL", "");
    const url = override ? `${override}/${encodeURIComponent(this.companySlug)}/api/offers/` : `https://${this.companySlug}.recruitee.com/api/offers/`;
    try {
      const res = await fetchJson<{ offers?: RcOffer[] }>(url, { label: `Recruitee "${this.companySlug}"`, attempts: 3, maxBytes: 20 * 1024 * 1024 });
      if (!Array.isArray(res.offers)) throw new ProviderError("invalid_response", `Recruitee "${this.companySlug}": answered without an offers list.`);
      return res.offers;
    } catch (e) {
      if (e instanceof ProviderError && e.kind === "not_found") throw new ProviderError("not_found", `Recruitee company "${this.companySlug}" does not exist or is not public.`, 404);
      throw e;
    }
  }

  async healthCheck(): Promise<HealthResult> {
    const offers = await this.fetchOffers();
    return { ok: true, message: `Recruitee "${this.companySlug}" is public with ${offers.length} open jobs.` };
  }

  async searchJobs(queries: SearchQuery[], _options: SearchOptions): Promise<ProviderSearchResult> {
    void _options; // One response holds every offer.
    const offers = await this.fetchOffers();
    const all = offers.map((o) => this.normaliseJob(o)).filter((j): j is NormalisedJob => j !== null);
    const jobs = filterRelevant(all, queries);
    return { jobs, totalReported: all.length, pagesFetched: 1, requestsMade: 1, notes: [`${all.length} jobs listed, ${jobs.length} HSE-related.`] };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const raw = input as RcOffer;
    const title = cleanLine(raw?.title);
    const link = safeUrl(raw?.careers_url);
    if (!title || !link || raw.id === undefined || (raw.status && raw.status !== "published")) return null;
    const location = cleanLine(raw.location) ?? cleanLine([raw.city, raw.country].filter(Boolean).join(", ")) ?? null;
    const detected = detectCountryAndCity(`${title} ${location ?? ""}`);
    const description = [htmlToText(raw.description), htmlToText(raw.requirements)].filter(Boolean).join("\n\n");
    return {
      ...emptyJob({ sourceName: "Recruitee", sourceKind: "ats", title }),
      sourceJobId: `${this.companySlug}:${raw.id}`,
      company: this.companyName ?? cleanLine(raw.company_name) ?? this.companySlug,
      description,
      location,
      country: cleanLine(raw.country) ?? detected.country ?? null,
      city: cleanLine(raw.city) ?? detected.city ?? null,
      jobUrl: link,
      postedAt: rcDate(raw.published_at) ?? rcDate(raw.created_at),
      deadlineAt: rcDate(raw.close_at ?? null),
      employmentType: cleanLine(raw.employment_type_code) ?? null,
      workArrangement: raw.remote ? "remote" : raw.hybrid ? "hybrid" : "onsite",
      raw: { provider: "recruitee", company: this.companySlug },
    };
  }
}
