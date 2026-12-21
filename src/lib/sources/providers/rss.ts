/**
 * RSS 2.0 and Atom 1.0 job feeds added by the user.
 * Feed items are treated as untrusted: HTML is stripped, links must be http(s).
 */
import { XMLParser } from "fast-xml-parser";
import { assertOk, fetchText, validatePublicUrl } from "../http";
import { robotsAllows } from "../robots";
import { cleanLine, detectCountryAndCity, detectWorkArrangement, htmlToText, toIso } from "../text";
import { emptyJob, filterRelevant, safeUrl } from "../common";
import { contentFingerprint } from "@/lib/jobs/fingerprint";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  processEntities: true,
  htmlEntities: true,
  // Never expand DOCTYPE entities from a remote feed.
  ignoreDeclaration: true,
  ignorePiTags: true,
  isArray: (name) => ["item", "entry", "link", "category"].includes(name),
});

type Node = Record<string, unknown>;

function text(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === "object") return text((v as Node)["#text"]);
  return null;
}

function atomLink(links: unknown): string | null {
  if (!Array.isArray(links)) return safeUrl(text(links));
  const alt = links.find((l) => typeof l === "object" && l && (!(l as Node)["@_rel"] || (l as Node)["@_rel"] === "alternate")) ?? links[0];
  if (typeof alt === "string") return safeUrl(alt);
  return safeUrl((alt as Node)?.["@_href"]) ?? safeUrl(text(alt));
}

export interface FeedEntry {
  kind: "rss" | "atom";
  node: Node;
}

/** Parses an RSS or Atom document into raw entries. Throws on anything else. */
export function parseFeed(xml: string): { title: string | null; entries: FeedEntry[] } {
  let doc: Node;
  try {
    doc = parser.parse(xml) as Node;
  } catch {
    throw new ProviderError("invalid_response", "The feed is not valid XML.");
  }
  const rss = doc.rss as Node | undefined;
  if (rss?.channel) {
    const channel = (Array.isArray(rss.channel) ? rss.channel[0] : rss.channel) as Node;
    return { title: cleanLine(text(channel.title)), entries: ((channel.item as Node[]) ?? []).map((node) => ({ kind: "rss" as const, node })) };
  }
  const feed = doc.feed as Node | undefined;
  if (feed) return { title: cleanLine(text(feed.title)), entries: ((feed.entry as Node[]) ?? []).map((node) => ({ kind: "atom" as const, node })) };
  const rdf = doc["rdf:RDF"] as Node | undefined;
  if (rdf?.item) return { title: null, entries: (rdf.item as Node[]).map((node) => ({ kind: "rss" as const, node })) };
  throw new ProviderError("invalid_response", "This address did not return an RSS or Atom feed.");
}

export class RssProvider implements JobSourceProvider {
  readonly providerName = "rss";
  readonly sourceKind = "rss" as const;
  readonly displayName: string;

  constructor(
    private readonly feedUrl: string,
    private readonly label: string | null,
  ) {
    this.displayName = `Feed: ${label || feedUrl}`;
  }

  isConfigured(): boolean {
    return validatePublicUrl(this.feedUrl).ok;
  }

  getSourceUrl(): string {
    return this.feedUrl;
  }

  private async load() {
    const v = validatePublicUrl(this.feedUrl);
    if (!v.ok) throw new ProviderError("invalid_config", v.error);
    if (!(await robotsAllows(v.url))) throw new ProviderError("blocked_by_robots", `The site's robots.txt does not allow automated access to ${v.url.pathname}.`);
    const { status, text: body } = await fetchText(v.url.toString(), { label: "Feed", headers: { Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8" }, attempts: 3 });
    assertOk(status, "Feed", "");
    return parseFeed(body);
  }

  async healthCheck(): Promise<HealthResult> {
    const feed = await this.load();
    return { ok: true, message: `Feed${feed.title ? ` "${feed.title}"` : ""} has ${feed.entries.length} entries.` };
  }

  async searchJobs(queries: SearchQuery[], _options: SearchOptions): Promise<ProviderSearchResult> {
    void _options;
    const feed = await this.load();
    const all = feed.entries.map((e) => this.normaliseJob(e)).filter((j): j is NormalisedJob => j !== null);
    const jobs = filterRelevant(all, queries);
    return { jobs, totalReported: all.length, pagesFetched: 1, requestsMade: 1, notes: [`${all.length} entries, ${jobs.length} HSE-related.`] };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const { kind, node } = input as FeedEntry;
    if (!node) return null;
    let title = cleanLine(text(node.title));
    const link = kind === "atom" ? atomLink(node.link) : safeUrl(text(node.link)) ?? safeUrl(text(node.guid));
    if (!title || !link) return null;
    const description = htmlToText(text(node["content:encoded"]) ?? text(node.content) ?? text(node.description) ?? text(node.summary));
    let company = cleanLine(text(node["job:company"]) ?? text(node.company) ?? text(node["dc:creator"]) ?? text((node.author as Node)?.name));
    // Job-board feeds often write "HSE Officer at Company" and "City, Country · Full-time".
    const at = !company ? /^(.{3,120}?)\s+at\s+([^|]{2,80})$/.exec(title) : null;
    if (at) {
      title = cleanLine(at[1])!;
      company = cleanLine(at[2]);
    }
    const shortPlace = description.length < 120 && description.includes("·") ? cleanLine(description.split("·")[0]) : null;
    const location = cleanLine(text(node["job:location"]) ?? text(node.location)) ?? shortPlace;
    const { country, city } = detectCountryAndCity(location ?? `${title} ${description.slice(0, 500)}`);
    const guid = text(node.guid) ?? text(node.id);
    return {
      ...emptyJob({ sourceName: this.label ?? "RSS feed", sourceKind: "rss", title }),
      sourceJobId: guid ? contentFingerprint([this.feedUrl, guid]).slice(0, 32) : null,
      company,
      description,
      location,
      country,
      city,
      jobUrl: link,
      postedAt: toIso(text(node.pubDate) ?? text(node.published) ?? text(node["dc:date"])),
      sourceUpdatedAt: toIso(text(node.updated)),
      workArrangement: detectWorkArrangement(title, location),
      raw: { provider: "rss", feed: this.feedUrl },
    };
  }
}
