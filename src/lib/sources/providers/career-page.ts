/**
 * Company career pages added by the user.
 *
 * Only reads structured data the company publishes for search engines
 * (schema.org JobPosting in JSON-LD). It does not scrape page layouts,
 * follow links, log in or solve CAPTCHAs, and it checks robots.txt first.
 * Pages without JobPosting data are reported as such, so the user can add
 * the company's ATS board or feed instead.
 */
import { assertOk, fetchText, validatePublicUrl } from "../http";
import { robotsAllows } from "../robots";
import { cleanLine, countryNameFromCode, detectCountryAndCity, detectWorkArrangement, htmlToText, toIso, toNumber } from "../text";
import { emptyJob, filterRelevant, safeUrl } from "../common";
import { extractMicrodataPosting } from "../microdata";
import { contentFingerprint } from "@/lib/jobs/fingerprint";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

type Node = Record<string, unknown>;

function isJobPosting(n: Node): boolean {
  const t = n["@type"];
  return t === "JobPosting" || (Array.isArray(t) && t.includes("JobPosting"));
}

/** Collects JobPosting objects from every JSON-LD block on the page, or from its microdata when it has no JSON-LD. */
export function extractJobPostings(html: string): Node[] {
  const found: Node[] = [];
  const re = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const visit = (v: unknown, depth: number) => {
    if (depth > 6 || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) return v.forEach((x) => visit(x, depth + 1));
    const n = v as Node;
    if (isJobPosting(n)) found.push(n);
    for (const key of ["@graph", "itemListElement", "item", "mainEntity"]) if (key in n) visit(n[key], depth + 1);
  };
  for (const m of html.matchAll(re)) {
    try {
      visit(JSON.parse(m[1].trim()), 0);
    } catch {
      // A broken JSON-LD block is skipped; others on the page still count.
    }
    if (found.length >= 500) break;
  }
  if (!found.length) {
    const micro = extractMicrodataPosting(html);
    if (micro) found.push(micro);
  }
  return found;
}

function str(v: unknown): string | null {
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return str(v[0]);
  if (v && typeof v === "object") return str((v as Node).name ?? (v as Node)["@value"]);
  return null;
}

function placeText(loc: unknown): { text: string | null; countryCode: string | null } {
  const places = Array.isArray(loc) ? loc : loc ? [loc] : [];
  const parts: string[] = [];
  let countryCode: string | null = null;
  for (const p of places.slice(0, 5)) {
    const addr = (p as Node)?.address as Node | string | undefined;
    if (typeof addr === "string") parts.push(addr);
    else if (addr) {
      const c = str(addr.addressCountry);
      if (c && /^[a-z]{2}$/i.test(c)) countryCode ??= c.toLowerCase();
      parts.push([str(addr.addressLocality), str(addr.addressRegion), c && c.length > 2 ? c : countryNameFromCode(c)].filter(Boolean).join(", "));
    }
  }
  return { text: cleanLine(parts.filter(Boolean).join("; ")), countryCode };
}

export class CareerPageProvider implements JobSourceProvider {
  readonly providerName = "career_page";
  readonly sourceKind = "career_page" as const;
  readonly displayName: string;

  constructor(
    private readonly pageUrl: string,
    private readonly companyName: string | null,
  ) {
    this.displayName = `Career page: ${companyName || pageUrl}`;
  }

  isConfigured(): boolean {
    return validatePublicUrl(this.pageUrl).ok;
  }

  getSourceUrl(): string {
    return this.pageUrl;
  }

  private async load(): Promise<Node[]> {
    const v = validatePublicUrl(this.pageUrl);
    if (!v.ok) throw new ProviderError("invalid_config", v.error);
    if (!(await robotsAllows(v.url))) throw new ProviderError("blocked_by_robots", `The site's robots.txt does not allow automated access to ${v.url.pathname}, so this page is not read.`);
    const { status, text } = await fetchText(v.url.toString(), { label: "Career page", headers: { Accept: "text/html,application/xhtml+xml" }, attempts: 2 });
    assertOk(status, "Career page", "");
    return extractJobPostings(text);
  }

  async healthCheck(): Promise<HealthResult> {
    const postings = await this.load();
    if (postings.length === 0) return { ok: false, message: "The page loaded, but it publishes no structured job data (schema.org JobPosting). Add the company's Greenhouse/Lever board or job feed instead." };
    return { ok: true, message: `Found ${postings.length} structured job posting${postings.length === 1 ? "" : "s"} on the page.` };
  }

  async searchJobs(queries: SearchQuery[], _options: SearchOptions): Promise<ProviderSearchResult> {
    void _options;
    const postings = await this.load();
    const all = postings.map((p) => this.normaliseJob(p)).filter((j): j is NormalisedJob => j !== null);
    const jobs = filterRelevant(all, queries);
    const notes = postings.length === 0 ? ["No structured job data (schema.org JobPosting) on this page."] : [`${all.length} postings, ${jobs.length} HSE-related.`];
    return { jobs, totalReported: all.length, pagesFetched: 1, requestsMade: 1, notes };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const n = input as Node;
    const title = cleanLine(str(n?.title) ?? str(n?.name));
    const link = safeUrl(str(n.url)) ?? safeUrl(this.pageUrl);
    if (!title || !link) return null;
    const place = placeText(n.jobLocation);
    const remote = str(n.jobLocationType) === "TELECOMMUTE";
    const detected = detectCountryAndCity(place.text);
    const salary = n.baseSalary as Node | undefined;
    const value = salary?.value as Node | number | undefined;
    const min = typeof value === "object" ? toNumber(value?.minValue ?? value?.value) : toNumber(value);
    const max = typeof value === "object" ? toNumber(value?.maxValue) : null;
    const identifier = str((n.identifier as Node)?.value ?? n.identifier);
    const org = n.hiringOrganization as Node | string | undefined;
    const description = htmlToText(str(n.description));
    const empType = Array.isArray(n.employmentType) ? n.employmentType.map(String).join(", ") : str(n.employmentType);
    return {
      ...emptyJob({ sourceName: "Career page", sourceKind: "career_page", title }),
      sourceJobId: contentFingerprint([this.pageUrl, identifier ?? link, title]).slice(0, 32),
      company: cleanLine((typeof org === "string" ? org : str(org?.name))?.replace(/\s+careers$/i, "")) ?? this.companyName,
      description,
      location: place.text,
      country: detected.country ?? countryNameFromCode(place.countryCode),
      city: detected.city,
      jobUrl: link,
      postedAt: toIso(str(n.datePosted)),
      deadlineAt: toIso(str(n.validThrough)),
      employmentType: cleanLine(empType?.replace(/_/g, " ").toLowerCase()),
      salaryMin: min,
      salaryMax: max !== null && min !== null && max < min ? null : max,
      salaryCurrency: cleanLine(str(salary?.currency)),
      workArrangement: remote ? "remote" : detectWorkArrangement(title, place.text),
      raw: { provider: "career_page", page: this.pageUrl },
    };
  }
}
