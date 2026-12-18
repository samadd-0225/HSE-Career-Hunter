/**
 * Greenhouse public Job Board API (no key needed for GET).
 * Docs (checked 2026-12-18): https://docs.greenhouse.io/job-board.html
 *   GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true
 *   -> { jobs: [{ id, internal_job_id, title, updated_at, requisition_id, location:{name},
 *                absolute_url, metadata, content (HTML, entity-encoded), departments, offices }],
 *        meta: { total } }
 * Board tokens are typed in by the user (from the company's boards.greenhouse.io URL); never guessed.
 */
import { baseUrl, fetchJson } from "../http";
import { cleanLine, detectCountryAndCity, detectWorkArrangement, htmlToText, toIso } from "../text";
import { emptyJob, filterRelevant, safeUrl } from "../common";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

export const BOARD_TOKEN_RE = /^[a-z0-9][a-z0-9_-]{0,99}$/i;

interface GhJob {
  id?: number;
  internal_job_id?: number;
  title?: string;
  updated_at?: string;
  first_published?: string;
  application_deadline?: string | null;
  location?: { name?: string };
  absolute_url?: string;
  content?: string;
  company_name?: string;
  departments?: { name?: string }[];
  offices?: { name?: string; location?: string }[];
}

interface GhResponse {
  jobs?: GhJob[];
  meta?: { total?: number };
}

export class GreenhouseProvider implements JobSourceProvider {
  readonly providerName = "greenhouse";
  readonly sourceKind = "ats" as const;
  readonly displayName: string;

  constructor(
    private readonly boardToken: string,
    private readonly companyName: string | null,
  ) {
    this.displayName = `Greenhouse: ${companyName || boardToken}`;
  }

  isConfigured(): boolean {
    return BOARD_TOKEN_RE.test(this.boardToken);
  }

  getSourceUrl(): string {
    return `https://job-boards.greenhouse.io/${encodeURIComponent(this.boardToken)}`;
  }

  private async fetchBoard(): Promise<GhResponse> {
    if (!this.isConfigured()) throw new ProviderError("invalid_config", "Greenhouse: the board token is not valid.");
    const url = `${baseUrl("GREENHOUSE_BASE_URL", "https://boards-api.greenhouse.io")}/v1/boards/${encodeURIComponent(this.boardToken)}/jobs?content=true`;
    try {
      const res = await fetchJson<GhResponse>(url, { label: `Greenhouse board "${this.boardToken}"`, attempts: 3, maxBytes: 15 * 1024 * 1024 });
      if (!Array.isArray(res.jobs)) throw new ProviderError("invalid_response", `Greenhouse board "${this.boardToken}": answered without a jobs list.`);
      return res;
    } catch (e) {
      if (e instanceof ProviderError && e.kind === "not_found") throw new ProviderError("not_found", `Greenhouse board "${this.boardToken}" does not exist or is not public.`, 404);
      throw e;
    }
  }

  async healthCheck(): Promise<HealthResult> {
    const res = await this.fetchBoard();
    return { ok: true, message: `Board "${this.boardToken}" is public with ${res.meta?.total ?? res.jobs!.length} open jobs.` };
  }

  async searchJobs(queries: SearchQuery[], _options: SearchOptions): Promise<ProviderSearchResult> {
    void _options; // A board is returned in one response; there is no paging.
    const res = await this.fetchBoard();
    const all = res.jobs!.map((j) => this.normaliseJob(j)).filter((j): j is NormalisedJob => j !== null);
    const jobs = filterRelevant(all, queries);
    return { jobs, totalReported: res.meta?.total ?? all.length, pagesFetched: 1, requestsMade: 1, notes: [`${all.length} jobs on the board, ${jobs.length} HSE-related.`] };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const raw = input as GhJob;
    const title = cleanLine(raw?.title);
    const link = safeUrl(raw?.absolute_url);
    if (!title || !link || raw.id === undefined) return null;
    const location = cleanLine(raw.location?.name);
    const { country, city } = detectCountryAndCity([location, ...(raw.offices ?? []).map((o) => o.location ?? o.name)].filter(Boolean).join(" | "));
    const description = htmlToText(raw.content);
    return {
      ...emptyJob({ sourceName: "Greenhouse", sourceKind: "ats", title }),
      sourceJobId: `${this.boardToken}:${raw.id}`,
      company: cleanLine(raw.company_name) ?? this.companyName ?? this.boardToken,
      description,
      location,
      country,
      city,
      jobUrl: link,
      postedAt: toIso(raw.first_published),
      sourceUpdatedAt: toIso(raw.updated_at),
      deadlineAt: toIso(raw.application_deadline),
      workArrangement: detectWorkArrangement(title, location),
      raw: { provider: "greenhouse", board_token: this.boardToken, departments: (raw.departments ?? []).map((d) => d.name).filter(Boolean).slice(0, 5) },
    };
  }
}
