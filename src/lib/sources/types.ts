/**
 * Shared types for job source providers (Phase 2).
 *
 * Every provider turns one external source into NormalisedJob records.
 * Providers never write to the database; the ingest pipeline does that, so
 * a provider failing can never corrupt data from another provider.
 */

export type SourceKind = "api" | "ats" | "rss" | "career_page" | "manual_link" | "manual_post";

export interface SearchQuery {
  /** One search phrase, e.g. "HSE Engineer". */
  keyword: string;
  /** Free-text location for APIs that take one (e.g. "Dubai"). */
  location?: string | null;
  /** ISO 3166-1 alpha-2, lower case (e.g. "ae"). */
  country?: string | null;
  /** Words that must not appear in the title or description. */
  excluded?: string[];
}

export interface SearchOptions {
  /** Max pages to fetch per query (APIs only). */
  maxPages: number;
  resultsPerPage: number;
  /** Ask APIs that support it for jobs posted within this many days only. */
  maxDaysOld?: number;
}

export interface NormalisedJob {
  sourceName: string;
  sourceKind: SourceKind;
  sourceJobId: string | null;
  title: string;
  company: string | null;
  /** Plain text. HTML is always stripped before it gets here. */
  description: string;
  location: string | null;
  country: string | null;
  city: string | null;
  jobUrl: string | null;
  postedAt: string | null;
  sourceUpdatedAt: string | null;
  employmentType: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryText: string | null;
  workArrangement: "remote" | "hybrid" | "onsite" | "unknown" | null;
  deadlineAt: string | null;
  /** Small, provider-specific extras kept for provenance (never secrets). */
  raw: Record<string, unknown>;
}

export interface ProviderSearchResult {
  jobs: NormalisedJob[];
  /** Total the source reports, when it reports one. */
  totalReported: number | null;
  pagesFetched: number;
  requestsMade: number;
  /** Non-fatal notes, e.g. "stopped at page 2: daily limit reached". */
  notes: string[];
  /** Small memory kept for the next run of the same source (e.g. pages already read). */
  state?: Record<string, unknown>;
}

export interface HealthResult {
  ok: boolean;
  message: string;
}

export interface JobSourceProvider {
  /** Stable provider id, e.g. "greenhouse". */
  readonly providerName: string;
  /** Label shown to the user and stored as jobs.source_name. */
  readonly displayName: string;
  readonly sourceKind: SourceKind;
  /** Whether everything this provider needs (keys, tokens, URLs) is present. */
  isConfigured(): boolean;
  /** Makes the smallest real request that proves the source answers. */
  healthCheck(): Promise<HealthResult>;
  searchJobs(queries: SearchQuery[], options: SearchOptions): Promise<ProviderSearchResult>;
  normaliseJob(raw: unknown): NormalisedJob | null;
  /** Public page a person can open to see this source (never contains keys). */
  getSourceUrl(): string | null;
}

export type ProviderErrorKind =
  | "not_configured"
  | "invalid_config"
  | "auth"
  | "rate_limited"
  | "quota_exhausted"
  | "not_found"
  | "blocked_by_robots"
  | "network"
  | "timeout"
  | "invalid_response"
  | "http";

export class ProviderError extends Error {
  constructor(
    public readonly kind: ProviderErrorKind,
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}
