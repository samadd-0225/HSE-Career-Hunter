import { matchesKeywords } from "./text";
import type { NormalisedJob, SearchQuery } from "./types";

/**
 * Titles that are HSE roles even when they don't contain one of the user's
 * keywords exactly (e.g. "Health & Safety Advisor" vs "HSE Advisor").
 */
export const HSE_TITLE_TERMS = [
  "hse", "ehs", "she", "qhse", "hsse", "hseq", "health and safety", "health & safety", "safety", "environmental",
  "environment", "sustainability", "esg", "occupational health", "loss prevention", "fire and safety", "process safety",
];

/** Reserves one request against a daily quota; false means the limit is reached. */
export type ReserveRequest = (bucket: string) => Promise<boolean>;

/** Read-only access to the user's Gmail, for job-alert emails. */
export interface GmailAlertReader {
  list(q: string, max: number): Promise<string[]>;
  get(id: string): Promise<{ html: string | null; text: string | null; date: string | null; from?: string | null }>;
}

export interface ProviderContext {
  reserve: ReserveRequest;
  /** Throws ProviderError("not_configured") when Gmail isn't connected with read permission. */
  gmailAlerts?: () => Promise<GmailAlertReader>;
  /** What this source's previous run kept in `state`. */
  sourceState?: Record<string, unknown> | null;
}

/** No accounting (used by health checks and tests). */
export const NO_QUOTA: ProviderContext = { reserve: async () => true };

/**
 * For sources that return every vacancy a company has (ATS boards, feeds,
 * career pages): keep jobs that match a keyword or have an HSE title, and
 * drop excluded words.
 */
export function filterRelevant(jobs: NormalisedJob[], queries: SearchQuery[]): NormalisedJob[] {
  const keywords = [...new Set(queries.map((q) => q.keyword).filter(Boolean))];
  const excluded = [...new Set(queries.flatMap((q) => q.excluded ?? []))];
  return jobs.filter((j) => {
    if (matchesKeywords(j.title, "", HSE_TITLE_TERMS, excluded)) return true;
    return matchesKeywords(j.title, j.description, keywords, excluded) && keywords.length > 0;
  });
}

export function emptyJob(partial: Pick<NormalisedJob, "sourceName" | "sourceKind" | "title">): NormalisedJob {
  return {
    sourceJobId: null,
    company: null,
    description: "",
    location: null,
    country: null,
    city: null,
    jobUrl: null,
    postedAt: null,
    sourceUpdatedAt: null,
    employmentType: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryText: null,
    workArrangement: null,
    deadlineAt: null,
    raw: {},
    ...partial,
  };
}

/** True when there is no country list, or the job is in one of them. */
export function inCountries(job: { country: string | null }, countries: string[] | undefined): boolean {
  return !countries?.length || (!!job.country && countries.includes(job.country));
}

/** Only http(s) links are kept from external data. */
export function safeUrl(input: unknown): string | null {
  if (typeof input !== "string") return null;
  try {
    const u = new URL(input.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}
