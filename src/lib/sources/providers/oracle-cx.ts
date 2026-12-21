/**
 * Oracle Recruiting Cloud career sites ("Candidate Experience"), used by
 * many Gulf employers (e.g. NMDC Energy). Their public job search runs on a
 * documented REST resource; the app calls it the same way the career site does.
 * Docs (checked 2026-12-21):
 *   https://docs.oracle.com/en/cloud/saas/human-resources/farws/op-recruitingcejobrequisitions-get.html
 *   GET {host}/hcmRestApi/resources/11.13.18.05/recruitingCEJobRequisitions
 *       ?onlyData=true&expand=requisitionList&finder=findReqs;siteNumber={site},keyword={kw},limit=25,offset=0
 *   -> { items: [{ TotalJobsCount, requisitionList: [{ Id, Title, PostedDate, PrimaryLocation, ... }] }] }
 * The host and site number come from the career site's address:
 *   https://{host}/hcmUI/CandidateExperience/{lang}/sites/{site}
 */
import { baseUrl, fetchJson, validatePublicUrl } from "../http";
import { cleanLine, detectCountryAndCity, detectWorkArrangement, htmlToText, toIso } from "../text";
import { emptyJob, filterRelevant } from "../common";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

export const ORACLE_SITE_RE = /^[A-Za-z0-9_]{1,40}$/;
/** Searches per run: broad HSE words cover every HSE title. */
export const ORACLE_KEYWORDS = ["HSE", "Safety", "EHS", "Environmental"];

/** Reads host and site number from a Candidate Experience address. */
export function oracleSiteFromUrl(input: string): { host: string; site: string } | null {
  try {
    const u = new URL(input);
    const m = /\/hcmUI\/CandidateExperience\/[a-z]{2}(?:-[A-Z]{2})?\/sites\/([A-Za-z0-9_]+)/.exec(u.pathname);
    if (!m || !/\.oraclecloud\.com$/i.test(u.hostname)) return null;
    return { host: u.hostname.toLowerCase(), site: m[1] };
  } catch {
    return null;
  }
}

interface OrReq {
  Id?: string | number;
  Title?: string;
  PostedDate?: string;
  PrimaryLocation?: string;
  PrimaryLocationCountry?: string;
  ShortDescriptionStr?: string;
  JobFamily?: string;
  WorkplaceType?: string;
}

interface OrResponse {
  items?: { TotalJobsCount?: number; requisitionList?: OrReq[] }[];
}

export class OracleCxProvider implements JobSourceProvider {
  readonly providerName = "oracle_cx";
  readonly sourceKind = "ats" as const;
  readonly displayName: string;

  constructor(
    private readonly host: string,
    private readonly site: string,
    private readonly companyName: string | null,
  ) {
    this.displayName = `Oracle careers: ${companyName || host}`;
  }

  isConfigured(): boolean {
    return /\.oraclecloud\.com$/i.test(this.host) && ORACLE_SITE_RE.test(this.site) && validatePublicUrl(`https://${this.host}/`).ok;
  }

  getSourceUrl(): string {
    return `https://${this.host}/hcmUI/CandidateExperience/en/sites/${this.site}`;
  }

  private async search(keyword: string): Promise<OrResponse> {
    if (!this.isConfigured()) throw new ProviderError("invalid_config", "Oracle careers: the site address is not valid.");
    const finder = `findReqs;siteNumber=${this.site},keyword=${keyword.replace(/[,;"]/g, " ")},limit=25,offset=0`;
    const qs = `onlyData=true&expand=requisitionList&finder=${encodeURIComponent(finder)}`;
    const base = baseUrl("ORACLE_CX_BASE_URL", `https://${this.host}`);
    try {
      return await fetchJson<OrResponse>(`${base}/hcmRestApi/resources/11.13.18.05/recruitingCEJobRequisitions?${qs}`, { label: `Oracle careers (${this.companyName ?? this.host})`, attempts: 2 });
    } catch (e) {
      if (e instanceof ProviderError && e.kind === "not_found") throw new ProviderError("not_found", `Oracle careers site ${this.site} was not found on ${this.host}.`, 404);
      throw e;
    }
  }

  async healthCheck(): Promise<HealthResult> {
    const res = await this.search("HSE");
    if (!Array.isArray(res.items)) throw new ProviderError("invalid_response", "Oracle careers answered without a job list.");
    const n = res.items[0]?.TotalJobsCount ?? res.items[0]?.requisitionList?.length ?? 0;
    return { ok: true, message: `Oracle careers site answered: ${n} open job${n === 1 ? "" : "s"} for "HSE".` };
  }

  async searchJobs(queries: SearchQuery[], _options: SearchOptions): Promise<ProviderSearchResult> {
    void _options; // Age is filtered by the posted date after the search.
    const byId = new Map<string, NormalisedJob>();
    let requests = 0;
    for (const kw of ORACLE_KEYWORDS) {
      requests++;
      const res = await this.search(kw);
      for (const r of res.items?.[0]?.requisitionList ?? []) {
        const j = this.normaliseJob(r);
        if (j && !byId.has(j.sourceJobId!)) byId.set(j.sourceJobId!, j);
      }
    }
    const all = [...byId.values()];
    const jobs = filterRelevant(all, queries);
    return { jobs, totalReported: all.length, pagesFetched: requests, requestsMade: requests, notes: [`${all.length} jobs found for HSE words, ${jobs.length} HSE-related.`] };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const r = input as OrReq;
    const title = cleanLine(r?.Title);
    if (!title || r.Id === undefined || r.Id === null) return null;
    const id = String(r.Id);
    const location = cleanLine(r.PrimaryLocation) ?? null;
    const detected = detectCountryAndCity(location ?? "");
    return {
      ...emptyJob({ sourceName: "Company career site", sourceKind: "ats", title }),
      sourceJobId: `${this.host}:${this.site}:${id}`,
      company: this.companyName,
      description: htmlToText(r.ShortDescriptionStr),
      location,
      country: detected.country ?? cleanLine(r.PrimaryLocationCountry) ?? null,
      city: detected.city,
      jobUrl: `${this.getSourceUrl()}/job/${encodeURIComponent(id)}`,
      postedAt: toIso(r.PostedDate),
      workArrangement: /remote/i.test(r.WorkplaceType ?? "") ? "remote" : detectWorkArrangement(title, location),
      raw: { provider: "oracle_cx", host: this.host, site: this.site, job_family: cleanLine(r.JobFamily) },
    };
  }
}
