/**
 * Workable's public job board (jobs.workable.com): one search across every
 * employer and recruitment agency that hires through Workable.
 * Docs (checked 2026-12-28): https://jobs.workable.com/llms.txt and
 *   GET https://jobs.workable.com/jobs.md?query=HSE&location=Saudi+Arabia&day_range=15
 *     -> a Markdown table: Title | Company | Location | Workplace | Type | Link (at most 30 rows)
 *   GET https://jobs.workable.com/jobs/{uuid}.md -> the full advert in Markdown
 * robots.txt allows these pages (Content-Signal: search=yes, ai-input=yes).
 */
import { assertOk, baseUrl, fetchText } from "../http";
import { cleanLine, countryNameFromCode, detectCountryAndCity } from "../text";
import { emptyJob, filterRelevant } from "../common";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

/** Broad words cover every HSE title; the results are then filtered by title. */
export const WORKABLE_SEARCH_WORDS = ["HSE", "Safety", "EHS", "Environmental", "Sustainability"];
export const WORKABLE_SEARCH_DETAILS_PER_RUN = 12;

interface Row {
  id: string;
  title: string;
  company: string | null;
  location: string | null;
  workplace: string | null;
  type: string | null;
}

export function parseWorkableTable(md: string): Row[] {
  const rows: Row[] = [];
  for (const line of md.split("\n")) {
    const id = /\/jobs\/([0-9a-f]{8}-[0-9a-f-]{27})\.md\)/i.exec(line)?.[1];
    if (!id || !line.startsWith("|")) continue;
    // "\|" inside a cell is a literal bar.
    const cells = line.split(/(?<!\\)\|/).slice(1, -1).map((c) => cleanLine(c.replace(/\\(.)/g, "$1")));
    if (!cells[0]) continue;
    rows.push({ id: id.toLowerCase(), title: cells[0], company: cells[1] ?? null, location: cells[2] ?? null, workplace: cells[3] ?? null, type: cells[4] ?? null });
  }
  return rows;
}

/** The advert's text, without Markdown marks. */
export function workableAdvertText(md: string): string {
  const at = md.search(/^##\s/m);
  return (at >= 0 ? md.slice(at) : "")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/\*\*|__/g, "")
    .replace(/\[([^\]]*)\]\(([^)]*)\)/g, (_, t: string, u: string) => (/^mailto:/i.test(u) ? u.slice(7) : t))
    .replace(/\\([\\`*_{}[\]()#+.!|-])/g, "$1")
    .replace(/^[-*]\s+/gm, "• ")
    .replace(/[ \t\u00A0]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 20_000);
}

export class WorkableSearchProvider implements JobSourceProvider {
  readonly providerName = "workable_search";
  readonly sourceKind = "ats" as const;
  readonly displayName: string;
  private readonly country: string;

  constructor(
    countryCode: string,
    /** Jobs already read in earlier runs. */
    private readonly known: Set<string> = new Set(),
  ) {
    this.country = countryNameFromCode(countryCode) ?? "";
    this.displayName = `Workable Jobs: ${this.country}`;
  }

  isConfigured(): boolean {
    return this.country !== "";
  }

  private base(): string {
    return baseUrl("WORKABLE_JOBS_BASE_URL", "https://jobs.workable.com");
  }

  getSourceUrl(): string {
    return "https://jobs.workable.com/";
  }

  private async search(word: string, days: number | undefined): Promise<Row[]> {
    const qs = new URLSearchParams({ query: word, location: this.country, ...(days ? { day_range: String(days) } : {}) });
    const { status, text } = await fetchText(`${this.base()}/jobs.md?${qs}`, { label: "Workable Jobs", attempts: 2 });
    assertOk(status, "Workable Jobs");
    if (!/^\|\s*Title\s*\|/m.test(text)) throw new ProviderError("invalid_response", "Workable Jobs: the results page has changed and can't be read any more.");
    return parseWorkableTable(text);
  }

  async healthCheck(): Promise<HealthResult> {
    const rows = await this.search("HSE", 30);
    return { ok: true, message: `Workable Jobs answered: ${rows.length} results for HSE in ${this.country} this month.` };
  }

  async searchJobs(queries: SearchQuery[], options: SearchOptions): Promise<ProviderSearchResult> {
    const rows = new Map<string, Row>();
    let requests = 0;
    for (const word of WORKABLE_SEARCH_WORDS) {
      requests++;
      for (const r of await this.search(word, options.maxDaysOld)) rows.set(r.id, r);
    }
    // Remote jobs from anywhere are listed for every country: keep the ones that name this country.
    const here = [...rows.values()].map((r) => this.normaliseJob(r)).filter((j): j is NormalisedJob => j !== null && j.country === this.country);
    const relevant = filterRelevant(here, queries);
    const fresh = relevant.filter((j) => !this.known.has(j.sourceJobId!)).slice(0, WORKABLE_SEARCH_DETAILS_PER_RUN);
    const jobs: NormalisedJob[] = [];
    for (const j of fresh) {
      requests++;
      try {
        const { status, text } = await fetchText(`${this.base()}/jobs/${j.sourceJobId}.md`, { label: "Workable job", attempts: 2 });
        assertOk(status, "Workable job");
        jobs.push({ ...j, description: workableAdvertText(text) });
      } catch {
        // Not saved without its text; it is tried again on the next run.
      }
    }
    return {
      jobs,
      totalReported: rows.size,
      pagesFetched: requests,
      requestsMade: requests,
      notes: [`${relevant.length} HSE jobs in ${this.country} on Workable, ${jobs.length} new.`],
      state: { read_pages: [...jobs.map((j) => j.sourceJobId!), ...this.known].slice(0, 1500) },
    };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const r = input as Row;
    if (!r?.id || !r.title) return null;
    const place = detectCountryAndCity(r.location);
    const w = r.workplace?.toLowerCase();
    return {
      ...emptyJob({ sourceName: "Workable Jobs", sourceKind: "ats", title: r.title }),
      sourceJobId: r.id,
      company: r.company,
      location: r.location,
      country: place.country,
      city: place.city,
      jobUrl: `https://jobs.workable.com/view/${r.id}`,
      employmentType: r.type,
      workArrangement: w === "remote" ? "remote" : w === "hybrid" ? "hybrid" : w === "on site" ? "onsite" : null,
      raw: { provider: "workable_search" },
    };
  }
}
