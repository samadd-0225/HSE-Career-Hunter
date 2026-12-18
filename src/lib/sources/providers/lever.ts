/**
 * Lever public Postings API (no key needed for GET).
 * Docs (checked 2026-12-18): https://github.com/lever/postings-api
 *   GET https://api.lever.co/v0/postings/{site}?mode=json&skip=N&limit=M   (EU: api.eu.lever.co)
 *   -> array of { id, text, categories:{location,commitment,team,department,allLocations}, country,
 *                 descriptionPlain, lists:[{text,content}], additionalPlain, hostedUrl, applyUrl,
 *                 workplaceType, salaryRange:{currency,interval,min,max}, createdAt? }
 * The site name is typed in by the user (from jobs.lever.co/{site}); never guessed.
 */
import { baseUrl, fetchJson } from "../http";
import { cleanLine, countryNameFromCode, detectCountryAndCity, htmlToText, toIso, toNumber } from "../text";
import { emptyJob, filterRelevant, safeUrl } from "../common";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

export const LEVER_SITE_RE = /^[a-z0-9][a-z0-9_.-]{0,99}$/i;
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

interface LeverPosting {
  id?: string;
  text?: string;
  categories?: { location?: string; commitment?: string; team?: string; department?: string; allLocations?: string[] };
  country?: string | null;
  descriptionPlain?: string;
  description?: string;
  lists?: { text?: string; content?: string }[];
  additionalPlain?: string;
  hostedUrl?: string;
  applyUrl?: string;
  workplaceType?: string;
  salaryRange?: { currency?: string; interval?: string; min?: number; max?: number };
  createdAt?: number;
}

export class LeverProvider implements JobSourceProvider {
  readonly providerName = "lever";
  readonly sourceKind = "ats" as const;
  readonly displayName: string;

  constructor(
    private readonly site: string,
    private readonly region: "global" | "eu",
    private readonly companyName: string | null,
  ) {
    this.displayName = `Lever: ${companyName || site}`;
  }

  isConfigured(): boolean {
    return LEVER_SITE_RE.test(this.site);
  }

  getSourceUrl(): string {
    return `https://jobs.${this.region === "eu" ? "eu." : ""}lever.co/${encodeURIComponent(this.site)}`;
  }

  private base(): string {
    return this.region === "eu" ? baseUrl("LEVER_EU_BASE_URL", "https://api.eu.lever.co") : baseUrl("LEVER_BASE_URL", "https://api.lever.co");
  }

  private async page(skip: number, limit: number): Promise<LeverPosting[]> {
    if (!this.isConfigured()) throw new ProviderError("invalid_config", "Lever: the site name is not valid.");
    const url = `${this.base()}/v0/postings/${encodeURIComponent(this.site)}?mode=json&skip=${skip}&limit=${limit}`;
    try {
      const res = await fetchJson<unknown>(url, { label: `Lever site "${this.site}"`, attempts: 3 });
      if (!Array.isArray(res)) throw new ProviderError("invalid_response", `Lever site "${this.site}": answered without a postings list.`);
      return res as LeverPosting[];
    } catch (e) {
      if (e instanceof ProviderError && e.kind === "not_found") throw new ProviderError("not_found", `Lever site "${this.site}" was not found${this.region === "global" ? " (if the company uses Lever's EU region, choose EU)" : ""}.`, 404);
      throw e;
    }
  }

  async healthCheck(): Promise<HealthResult> {
    const res = await this.page(0, 1);
    return { ok: true, message: res.length ? `Lever site "${this.site}" is public and has open postings.` : `Lever site "${this.site}" answered but has no open postings right now.` };
  }

  async searchJobs(queries: SearchQuery[], _options: SearchOptions): Promise<ProviderSearchResult> {
    void _options;
    const all: NormalisedJob[] = [];
    let pages = 0;
    for (let skip = 0; pages < MAX_PAGES; skip += PAGE_SIZE) {
      const batch = await this.page(skip, PAGE_SIZE);
      pages++;
      for (const p of batch) {
        const j = this.normaliseJob(p);
        if (j) all.push(j);
      }
      if (batch.length < PAGE_SIZE) break;
    }
    const jobs = filterRelevant(all, queries);
    return { jobs, totalReported: all.length, pagesFetched: pages, requestsMade: pages, notes: [`${all.length} postings, ${jobs.length} HSE-related.`] };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const raw = input as LeverPosting;
    const title = cleanLine(raw?.text);
    const link = safeUrl(raw?.hostedUrl);
    if (!title || !link || !raw.id) return null;
    const location = cleanLine(raw.categories?.allLocations?.length ? raw.categories.allLocations.join("; ") : raw.categories?.location);
    const detected = detectCountryAndCity(location);
    const lists = (raw.lists ?? []).map((l) => `${cleanLine(l.text) ?? ""}\n${htmlToText(l.content)}`).join("\n\n");
    const description = [raw.descriptionPlain ? htmlToText(raw.descriptionPlain) : htmlToText(raw.description), lists, htmlToText(raw.additionalPlain)].filter(Boolean).join("\n\n");
    const wt = raw.workplaceType;
    const salary = raw.salaryRange;
    const min = toNumber(salary?.min);
    const max = toNumber(salary?.max);
    return {
      ...emptyJob({ sourceName: "Lever", sourceKind: "ats", title }),
      sourceJobId: `${this.site}:${raw.id}`,
      company: this.companyName ?? this.site,
      description,
      location,
      country: detected.country ?? countryNameFromCode(raw.country ?? null),
      city: detected.city,
      jobUrl: link,
      postedAt: toIso(raw.createdAt),
      employmentType: cleanLine(raw.categories?.commitment),
      salaryMin: min,
      salaryMax: max !== null && min !== null && max < min ? null : max,
      salaryCurrency: cleanLine(salary?.currency),
      salaryText: salary?.interval ? String(salary.interval).replace(/-/g, " ") : null,
      workArrangement: wt === "remote" ? "remote" : wt === "hybrid" ? "hybrid" : wt === "on-site" ? "onsite" : null,
      raw: { provider: "lever", site: this.site, region: this.region, team: cleanLine(raw.categories?.team), apply_url: safeUrl(raw.applyUrl), country_code: raw.country ?? null },
    };
  }
}
