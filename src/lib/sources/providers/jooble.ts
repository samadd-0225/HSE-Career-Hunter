/**
 * Jooble REST API.
 * Docs (checked 2026-12-18): https://jooblehelpcenter.freshdesk.com/en/support/solutions/articles/60001448238-rest-api-documentation
 *   POST https://jooble.org/api/{key}, JSON body {keywords, location, radius, salary, page, ResultOnPage, ...}
 *   Response {totalCount, jobs:[{id,title,location,snippet,salary,source,type,link,company,updated}]}
 *   Free plan: 100 requests per day per key, reset at midnight UTC.
 *   Each Jooble country domain issues its own key; a jooble.org key covers the US only.
 *
 * Keys come from env only:
 *   JOOBLE_API_KEYS="ae=KEY1,sa=KEY2"  (one key per country domain)
 *   JOOBLE_API_KEY=KEY                 (single key; its country set by JOOBLE_API_KEY_REGION, default "us")
 * The host for a region is "{region}.jooble.org" ("jooble.org" for us), which
 * the help centre calls the regional endpoint but does not spell out, so it
 * can be overridden with JOOBLE_API_HOSTS="ae=ae.jooble.org".
 */
import { baseUrl, fetchJson } from "../http";
import { cleanLine, countryNameFromCode, detectCountryAndCity, detectWorkArrangement, htmlToText, toIso } from "../text";
import { emptyJob, safeUrl, type ProviderContext } from "../common";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

export const JOOBLE_DAILY_LIMIT = Number(process.env.JOOBLE_DAILY_LIMIT ?? 100);

function parsePairs(v: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (v ?? "").split(/[,;\n]/)) {
    const [k, ...rest] = part.split("=");
    const key = k?.trim().toLowerCase();
    const val = rest.join("=").trim();
    if (key && val) out[key] = val;
  }
  return out;
}

/** Regions that have a key configured (never returns the keys themselves). */
export function joobleRegions(): string[] {
  const regions = new Set(Object.keys(parsePairs(process.env.JOOBLE_API_KEYS)));
  if (process.env.JOOBLE_API_KEY?.trim()) regions.add((process.env.JOOBLE_API_KEY_REGION ?? "us").trim().toLowerCase());
  return [...regions].sort();
}

function keyFor(region: string): string | null {
  const keys = parsePairs(process.env.JOOBLE_API_KEYS);
  if (keys[region]) return keys[region];
  const single = process.env.JOOBLE_API_KEY?.trim();
  if (single && (process.env.JOOBLE_API_KEY_REGION ?? "us").trim().toLowerCase() === region) return single;
  return null;
}

function hostFor(region: string): string {
  const hosts = parsePairs(process.env.JOOBLE_API_HOSTS);
  return hosts[region] ?? (region === "us" ? "jooble.org" : `${region}.jooble.org`);
}

interface JoobleJob {
  id?: number | string;
  title?: string;
  location?: string;
  snippet?: string;
  salary?: string;
  source?: string;
  type?: string;
  link?: string;
  company?: string;
  updated?: string;
}

interface JoobleResponse {
  totalCount?: number;
  jobs?: JoobleJob[];
}

export class JoobleProvider implements JobSourceProvider {
  readonly providerName = "jooble";
  readonly sourceKind = "api" as const;
  readonly displayName: string;

  constructor(
    private readonly region: string,
    private readonly ctx: ProviderContext,
    private readonly place: string | null = null,
  ) {
    this.region = region.toLowerCase();
    this.displayName = place ? `Jooble (${this.region.toUpperCase()}) · ${place}` : `Jooble (${this.region.toUpperCase()})`;
  }

  isConfigured(): boolean {
    return /^[a-z]{2}$/.test(this.region) && keyFor(this.region) !== null;
  }

  getSourceUrl(): string {
    return `https://${hostFor(this.region)}/`;
  }

  private endpoint(): string {
    const key = keyFor(this.region);
    if (!key) throw new ProviderError("not_configured", `Jooble ${this.region.toUpperCase()}: no API key. Add it to JOOBLE_API_KEYS as ${this.region}=YOUR_KEY.`);
    const base = baseUrl("JOOBLE_BASE_URL", `https://${hostFor(this.region)}`);
    return `${base}/api/${encodeURIComponent(key)}`;
  }

  private async request(body: Record<string, unknown>): Promise<JoobleResponse> {
    const label = `Jooble ${this.region.toUpperCase()}`;
    if (!(await this.ctx.reserve(`jooble:${this.region}`))) {
      throw new ProviderError("quota_exhausted", `${label}: today's limit of ${JOOBLE_DAILY_LIMIT} requests is used up. It resets at midnight UTC (5 AM in Pakistan).`);
    }
    try {
      return await fetchJson<JoobleResponse>(this.endpoint(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        label,
        attempts: 2,
      });
    } catch (e) {
      if (e instanceof ProviderError && e.status === 403) throw new ProviderError("auth", `${label}: key refused (HTTP 403). Check it was issued on ${hostFor(this.region)}.`, 403);
      if (e instanceof ProviderError && e.status === 429) throw new ProviderError("rate_limited", `${label}: Jooble says the request limit is exceeded (HTTP 429).`, 429);
      throw e;
    }
  }

  async healthCheck(): Promise<HealthResult> {
    if (!this.isConfigured()) return { ok: false, message: `No Jooble key for ${this.region.toUpperCase()}.` };
    const res = await this.request({ keywords: "HSE", location: this.defaultLocation(), page: 1, ResultOnPage: 1 });
    if (!Array.isArray(res.jobs)) throw new ProviderError("invalid_response", "Jooble answered without a jobs list.");
    return { ok: true, message: `Jooble ${this.region.toUpperCase()} answered (${res.totalCount ?? res.jobs.length} jobs for "HSE"). Used 1 of today's requests.` };
  }

  private defaultLocation(): string {
    return this.place ?? countryNameFromCode(this.region) ?? "";
  }

  async searchJobs(queries: SearchQuery[], options: SearchOptions): Promise<ProviderSearchResult> {
    const out: ProviderSearchResult = { jobs: [], totalReported: 0, pagesFetched: 0, requestsMade: 0, notes: [] };
    for (const q of queries) {
      for (let page = 1; page <= options.maxPages; page++) {
        let res: JoobleResponse;
        try {
          res = await this.request({ keywords: q.keyword, location: this.place ?? q.location ?? this.defaultLocation(), page, ResultOnPage: options.resultsPerPage });
        } catch (e) {
          // Partial results are kept; quota exhaustion mid-run is a note, not a failure.
          if (e instanceof ProviderError && e.kind === "quota_exhausted" && out.requestsMade > 0) {
            out.notes.push(e.message);
            return out;
          }
          throw e;
        }
        out.requestsMade++;
        out.pagesFetched++;
        if (!Array.isArray(res.jobs)) throw new ProviderError("invalid_response", "Jooble answered without a jobs list.");
        if (page === 1) out.totalReported = (out.totalReported ?? 0) + (Number(res.totalCount) || 0);
        for (const raw of res.jobs) {
          const job = this.normaliseJob(raw);
          if (job) out.jobs.push(job);
        }
        if (res.jobs.length < options.resultsPerPage) break;
      }
    }
    return out;
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const raw = input as JoobleJob;
    const title = cleanLine(raw?.title);
    const rawLink = safeUrl(raw?.link);
    if (!title || !rawLink) return null;
    // Jooble ids are larger than JavaScript numbers can hold exactly, so the
    // id is read from the link (/desc/<id>) and search-specific query
    // parameters are dropped, giving one stable URL per vacancy.
    const idFromLink = /\/desc\/(\d+)/.exec(new URL(rawLink).pathname)?.[1] ?? null;
    const link = idFromLink ? `${new URL(rawLink).origin}/desc/${idFromLink}` : rawLink;
    const location = cleanLine(raw.location);
    const { country, city } = detectCountryAndCity(location);
    const description = htmlToText(raw.snippet);
    return {
      ...emptyJob({ sourceName: "Jooble", sourceKind: "api", title }),
      sourceJobId: idFromLink ?? (typeof raw.id === "string" ? raw.id : null),
      company: cleanLine(raw.company),
      description,
      location,
      country: country ?? this.place ?? countryNameFromCode(this.region),
      city,
      jobUrl: link,
      sourceUpdatedAt: toIso(raw.updated ? `${raw.updated}`.replace(/(\.\d{3})\d+$/, "$1") + (/[zZ]|[+-]\d\d:?\d\d$/.test(raw.updated) ? "" : "Z") : null),
      employmentType: cleanLine(raw.type),
      salaryText: cleanLine(raw.salary),
      workArrangement: detectWorkArrangement(title, location, description),
      raw: { provider: "jooble", region: this.region, original_source: cleanLine(raw.source), snippet_only: true },
    };
  }
}
