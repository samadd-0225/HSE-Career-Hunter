/**
 * SmartRecruiters public Posting API (no key needed for public postings).
 * Docs (checked 2026-12-21): https://developers.smartrecruiters.com/reference/v1listpostings
 *   GET https://api.smartrecruiters.com/v1/companies/{companyIdentifier}/postings?limit=100&offset=0&releasedAfter=ISO
 *     -> { totalFound, limit, offset, content: [{ id, uuid, name, refNumber, ref, company: { identifier, name },
 *          releasedDate, location: { city, region, country, remote, hybrid }, typeOfEmployment, ... }] }
 *   GET https://api.smartrecruiters.com/v1/companies/{companyIdentifier}/postings/{postingId}
 *     -> PostingDetails: { ..., applyUrl, jobAd: { sections: { companyDescription, jobDescription,
 *          qualifications, additionalInformation: { title, text (HTML) } } } }
 * The company identifier comes from the company's jobs.smartrecruiters.com/<identifier> address.
 */
import { baseUrl, fetchJson } from "../http";
import { cleanLine, countryCodeFromName, countryNameFromCode, detectCountryAndCity, detectWorkArrangement, htmlToText, toIso } from "../text";
import { emptyJob, filterRelevant, safeUrl } from "../common";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

export const SMARTRECRUITERS_COMPANY_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
/** Detail requests per run (only for postings whose title already looks relevant). */
export const SMARTRECRUITERS_DETAILS_PER_RUN = 25;

interface SrLocation {
  city?: string;
  region?: string;
  country?: string;
  remote?: boolean;
  hybrid?: boolean;
}

interface SrPosting {
  id?: string;
  name?: string;
  refNumber?: string;
  company?: { identifier?: string; name?: string };
  releasedDate?: string;
  location?: SrLocation;
  typeOfEmployment?: { label?: string } | string;
}

interface SrDetails extends SrPosting {
  applyUrl?: string;
  jobAd?: { sections?: Record<string, { title?: string; text?: string } | undefined> };
}

interface SrList {
  totalFound?: number;
  content?: SrPosting[];
}

export class SmartRecruitersProvider implements JobSourceProvider {
  readonly providerName = "smartrecruiters";
  readonly sourceKind = "ats" as const;
  readonly displayName: string;

  constructor(
    private readonly companyId: string,
    private readonly companyName: string | null,
    /** Worldwide employers: only these countries are searched. */
    private readonly countries: string[] = [],
  ) {
    this.displayName = `SmartRecruiters: ${companyName || companyId}`;
  }

  isConfigured(): boolean {
    return SMARTRECRUITERS_COMPANY_RE.test(this.companyId);
  }

  getSourceUrl(): string {
    return `https://jobs.smartrecruiters.com/${encodeURIComponent(this.companyId)}`;
  }

  private base(): string {
    return `${baseUrl("SMARTRECRUITERS_BASE_URL", "https://api.smartrecruiters.com")}/v1/companies/${encodeURIComponent(this.companyId)}/postings`;
  }

  private async list(maxDaysOld?: number, country?: string): Promise<SrList> {
    if (!this.isConfigured()) throw new ProviderError("invalid_config", "SmartRecruiters: the company identifier is not valid.");
    const params = new URLSearchParams({ limit: "100", offset: "0" });
    if (maxDaysOld) params.set("releasedAfter", new Date(Date.now() - maxDaysOld * 86_400_000).toISOString());
    if (country) params.set("country", country);
    try {
      const res = await fetchJson<SrList>(`${this.base()}?${params}`, { label: `SmartRecruiters "${this.companyId}"`, attempts: 3 });
      if (!Array.isArray(res.content)) throw new ProviderError("invalid_response", `SmartRecruiters "${this.companyId}": answered without a postings list.`);
      return res;
    } catch (e) {
      if (e instanceof ProviderError && e.kind === "not_found") throw new ProviderError("not_found", `SmartRecruiters company "${this.companyId}" does not exist or has no public postings.`, 404);
      throw e;
    }
  }

  async healthCheck(): Promise<HealthResult> {
    const res = await this.list();
    return { ok: true, message: `SmartRecruiters company "${this.companyId}" is public with ${res.totalFound ?? res.content!.length} open jobs.` };
  }

  async searchJobs(queries: SearchQuery[], options: SearchOptions): Promise<ProviderSearchResult> {
    const codes = this.countries.map((c) => countryCodeFromName(c)).filter((c): c is string => !!c);
    const pages = [];
    for (const c of codes.length ? codes : [undefined]) pages.push(await this.list(options.maxDaysOld, c));
    const res: SrList = { totalFound: pages.reduce((n, p) => n + (p.totalFound ?? 0), 0), content: pages.flatMap((p) => p.content!) };
    const listed = res.content!.map((p) => this.normaliseJob(p)).filter((j): j is NormalisedJob => j !== null);
    // Titles first (the list has no description), then full details for the relevant ones.
    const relevant = filterRelevant(listed, queries).slice(0, SMARTRECRUITERS_DETAILS_PER_RUN);
    let requests = pages.length;
    const jobs: NormalisedJob[] = [];
    for (const j of relevant) {
      const id = String(j.raw.posting_id);
      try {
        requests++;
        const d = await fetchJson<SrDetails>(`${this.base()}/${encodeURIComponent(id)}`, { label: `SmartRecruiters posting ${id}`, attempts: 2 });
        jobs.push(this.normaliseJob(d) ?? j);
      } catch {
        jobs.push(j); // The listing alone is still a real, linked job.
      }
    }
    const notes = [`${res.totalFound ?? listed.length} postings, ${relevant.length} HSE-related.`];
    return { jobs, totalReported: res.totalFound ?? listed.length, pagesFetched: pages.length, requestsMade: requests, notes };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const raw = input as SrDetails;
    const title = cleanLine(raw?.name);
    if (!title || !raw.id) return null;
    const loc = raw.location ?? {};
    const country = loc.country && /^[a-z]{2}$/i.test(loc.country) ? countryNameFromCode(loc.country.toLowerCase()) : cleanLine(loc.country);
    const location = cleanLine([loc.city, loc.region?.toLowerCase() === loc.country?.toLowerCase() ? null : loc.region, country].filter(Boolean).join(", ")) ?? null;
    const detected = detectCountryAndCity(location ?? "");
    const sections = raw.jobAd?.sections ?? {};
    const description = ["jobDescription", "qualifications", "additionalInformation", "companyDescription"]
      .map((k) => sections[k])
      .filter((s): s is { title?: string; text?: string } => !!s?.text)
      .map((s) => `${s.title ? `${s.title}\n` : ""}${htmlToText(s.text)}`)
      .join("\n\n");
    const link = safeUrl(raw.applyUrl) ?? `https://jobs.smartrecruiters.com/${encodeURIComponent(this.companyId)}/${encodeURIComponent(raw.id)}`;
    const employment = typeof raw.typeOfEmployment === "string" ? raw.typeOfEmployment : raw.typeOfEmployment?.label;
    return {
      ...emptyJob({ sourceName: "SmartRecruiters", sourceKind: "ats", title }),
      sourceJobId: `${this.companyId}:${raw.id}`,
      company: this.companyName ?? cleanLine(raw.company?.name) ?? this.companyId,
      description,
      location,
      country: detected.country ?? country ?? null,
      city: detected.city ?? cleanLine(loc.city) ?? null,
      jobUrl: link,
      postedAt: toIso(raw.releasedDate),
      employmentType: cleanLine(employment) ?? null,
      workArrangement: loc.remote ? "remote" : loc.hybrid ? "hybrid" : detectWorkArrangement(title, location),
      raw: { provider: "smartrecruiters", company: this.companyId, posting_id: raw.id, ref_number: cleanLine(raw.refNumber), details: !!raw.jobAd },
    };
  }
}
