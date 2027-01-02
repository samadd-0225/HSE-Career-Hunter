/**
 * Source configuration (what is stored in job_sources.configuration) and
 * the mapping from a stored source to a provider instance.
 * Configuration never holds keys; keys live in environment variables.
 */
import { z } from "zod";
import { AdzunaProvider, ADZUNA_COUNTRIES } from "./providers/adzuna";
import { CareerPageProvider } from "./providers/career-page";
import { BOARD_TOKEN_RE, GreenhouseProvider } from "./providers/greenhouse";
import { JoobleProvider } from "./providers/jooble";
import { LEVER_SITE_RE, LeverProvider } from "./providers/lever";
import { RssProvider } from "./providers/rss";
import { WorkableSearchProvider } from "./providers/workable-search";
import { WORKABLE_ACCOUNT_RE, WorkableProvider } from "./providers/workable";
import { RECRUITEE_COMPANY_RE, RecruiteeProvider } from "./providers/recruitee";
import { LinkedInAlertsProvider } from "./providers/linkedin-alerts";
import { BoardAlertsProvider } from "./providers/board-alerts";
import { SMARTRECRUITERS_COMPANY_RE, SmartRecruitersProvider } from "./providers/smartrecruiters";
import { MANATAL_SLUG_RE, ManatalProvider } from "./providers/manatal";
import { SELECTMINDS_HOST_RE, SelectMindsProvider } from "./providers/selectminds";
import { JsonFeedProvider } from "./providers/json-feed";
import { CareerSiteProvider } from "./providers/career-site";
import { ORACLE_SITE_RE, OracleCxProvider } from "./providers/oracle-cx";
import { validatePublicUrl } from "./http";
import { countryNameFromCode } from "./text";
import type { ProviderContext } from "./common";
import type { JobSourceProvider } from "./types";

const company = z.string().trim().max(120).optional().transform((v) => v || undefined);
/** Limits a worldwide employer or agency to these countries. */
const countries = z.array(z.string().trim().min(1).max(60)).max(20).optional();
const publicUrl = z
  .string()
  .trim()
  .max(1000)
  .superRefine((v, ctx) => {
    const r = validatePublicUrl(v);
    if (!r.ok) ctx.addIssue({ code: "custom", message: r.error });
  });

export const sourceConfigSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("jooble"),
    region: z.string().trim().toLowerCase().regex(/^[a-z]{2}$/, "Use a two-letter country code such as ae."),
    /** Searches this place with that country's key (e.g. the UAE site for Qatar), when the place has no Jooble key of its own. */
    location: z.string().trim().min(1).max(60).optional(),
  }),
  z.object({ provider: z.literal("adzuna"), country: z.string().trim().toLowerCase().refine((c) => c in ADZUNA_COUNTRIES, "Adzuna does not cover that country.") }),
  z.object({ provider: z.literal("greenhouse"), board_token: z.string().trim().regex(BOARD_TOKEN_RE, "Board tokens are letters, numbers, - and _ (from boards.greenhouse.io/<token>)."), company }),
  z.object({ provider: z.literal("lever"), site: z.string().trim().regex(LEVER_SITE_RE, "Use the site name from jobs.lever.co/<site>."), region: z.enum(["global", "eu"]).default("global"), company }),
  z.object({ provider: z.literal("workable"), account: z.string().trim().regex(WORKABLE_ACCOUNT_RE, "Use the account name from apply.workable.com/<account>."), company }),
  z.object({ provider: z.literal("workable_search"), country: z.string().trim().toLowerCase().refine((c) => countryNameFromCode(c) !== null, "Use a two-letter country code such as sa.") }),
  z.object({ provider: z.literal("recruitee"), company_slug: z.string().trim().regex(RECRUITEE_COMPANY_RE, "Use the name from <company>.recruitee.com."), company }),
  z.object({ provider: z.literal("smartrecruiters"), company_id: z.string().trim().regex(SMARTRECRUITERS_COMPANY_RE, "Use the name from jobs.smartrecruiters.com/<company>."), company, countries }),
  z.object({ provider: z.literal("oracle_cx"), host: z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.oraclecloud\.com$/, "Use the address of an Oracle careers site (…oraclecloud.com)."), site: z.string().trim().regex(ORACLE_SITE_RE, "Use the site number from …/sites/<site>."), company }),
  z.object({ provider: z.literal("manatal"), slug: z.string().trim().toLowerCase().regex(MANATAL_SLUG_RE, "Use the name from careers-page.com/<name>."), company, countries }),
  z.object({ provider: z.literal("selectminds"), host: z.string().trim().toLowerCase().regex(SELECTMINDS_HOST_RE, "Use the address of a …selectminds.com job site."), company }),
  z.object({ provider: z.literal("json_feed"), url: publicUrl, company }),
  z.object({ provider: z.literal("career_site"), url: publicUrl, sitemap: publicUrl.optional(), company, countries, excerpt: z.boolean().optional() }),
  z.object({ provider: z.literal("linkedin_alerts") }),
  z.object({ provider: z.literal("board_alerts") }),
  z.object({ provider: z.literal("rss"), url: publicUrl, label: z.string().trim().max(120).optional() }),
  z.object({ provider: z.literal("career_page"), url: publicUrl, company }),
  z.object({ provider: z.literal("saved_search"), url: publicUrl, site: z.enum(["linkedin", "indeed", "other"]), label: z.string().trim().max(120).optional() }),
]);

export type SourceConfig = z.infer<typeof sourceConfigSchema>;

export const SOURCE_TYPE_FOR: Record<SourceConfig["provider"], string> = {
  jooble: "api",
  adzuna: "api",
  greenhouse: "ats",
  lever: "ats",
  workable: "ats",
  workable_search: "ats",
  recruitee: "ats",
  smartrecruiters: "ats",
  career_site: "career_page",
  oracle_cx: "ats",
  manatal: "ats",
  selectminds: "career_page",
  json_feed: "career_page",
  linkedin_alerts: "api",
  board_alerts: "api",
  rss: "rss",
  career_page: "career_page",
  saved_search: "saved_search",
};

export function displayNameFor(c: SourceConfig): string {
  switch (c.provider) {
    case "jooble":
      return c.location ? `Jooble (${c.region.toUpperCase()}) · ${c.location}` : `Jooble (${c.region.toUpperCase()})`;
    case "adzuna":
      return `Adzuna (${c.country.toUpperCase()})`;
    case "greenhouse":
      return `Greenhouse: ${c.company ?? c.board_token}`;
    case "lever":
      return `Lever: ${c.company ?? c.site}${c.region === "eu" ? " (EU)" : ""}`;
    case "workable":
      return `Workable: ${c.company ?? c.account}`;
    case "workable_search":
      return `Workable Jobs: ${countryNameFromCode(c.country) ?? c.country}`;
    case "recruitee":
      return `Recruitee: ${c.company ?? c.company_slug}`;
    case "smartrecruiters":
      return `SmartRecruiters: ${c.company ?? c.company_id}`;
    case "oracle_cx":
      return `Oracle careers: ${c.company ?? c.host}`.slice(0, 120);
    case "manatal":
      return `Manatal careers: ${c.company ?? c.slug}`.slice(0, 120);
    case "selectminds":
      return `Career site: ${c.company ?? c.host}`.slice(0, 120);
    case "json_feed":
      return `Career site: ${c.company ?? new URL(c.url).hostname}`.slice(0, 120);
    case "career_site":
      return `Career site: ${c.company ?? new URL(c.url).hostname}`.slice(0, 120);
    case "linkedin_alerts":
      return "LinkedIn (job alerts in Gmail)";
    case "board_alerts":
      return "Job-site alerts in Gmail (Indeed, GulfTalent, Bayt, NaukriGulf, Rozee)";
    case "rss":
      return `Feed: ${c.label || new URL(c.url).hostname}`.slice(0, 120);
    case "career_page":
      return `Career page: ${c.company ?? new URL(c.url).hostname}`.slice(0, 120);
    case "saved_search":
      return `${c.site === "linkedin" ? "LinkedIn" : c.site === "indeed" ? "Indeed" : "Saved"} search: ${c.label || new URL(c.url).hostname}`.slice(0, 120);
  }
}

export interface StoredSource {
  id: string;
  provider_name: string;
  display_name: string;
  source_type: string;
  enabled: boolean;
  configuration: Record<string, unknown>;
  last_result?: Record<string, unknown> | null;
  last_checked_at?: string | Date | null;
  last_error?: string | null;
}

/** Reads a stored source's configuration. Returns null for sources that are not fetched (pasted posts, saved searches). */
export function parseStoredConfig(s: StoredSource): { ok: true; config: SourceConfig } | { ok: false; error: string } {
  const parsed = sourceConfigSchema.safeParse({ ...s.configuration, provider: s.provider_name });
  return parsed.success ? { ok: true, config: parsed.data } : { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid configuration." };
}

/** Job pages read in earlier runs of this source. */
function readPages(ctx: ProviderContext): Set<string> {
  const pages = ctx.sourceState?.read_pages;
  return new Set(Array.isArray(pages) ? pages.filter((x): x is string => typeof x === "string") : []);
}

/** Builds the provider for a source, or null when the source is a link only. */
export function providerFor(config: SourceConfig, ctx: ProviderContext): JobSourceProvider | null {
  switch (config.provider) {
    case "jooble":
      return new JoobleProvider(config.region, ctx, config.location ?? null);
    case "adzuna":
      return new AdzunaProvider(config.country, ctx);
    case "greenhouse":
      return new GreenhouseProvider(config.board_token, config.company ?? null);
    case "lever":
      return new LeverProvider(config.site, config.region, config.company ?? null);
    case "workable":
      return new WorkableProvider(config.account, config.company ?? null);
    case "workable_search":
      return new WorkableSearchProvider(config.country, readPages(ctx));
    case "recruitee":
      return new RecruiteeProvider(config.company_slug, config.company ?? null);
    case "smartrecruiters":
      return new SmartRecruitersProvider(config.company_id, config.company ?? null, config.countries);
    case "oracle_cx":
      return new OracleCxProvider(config.host, config.site, config.company ?? null);
    case "manatal":
      return new ManatalProvider(config.slug, config.company ?? null, config.countries);
    case "selectminds":
      return new SelectMindsProvider(config.host, config.company ?? null, readPages(ctx));
    case "json_feed":
      return new JsonFeedProvider(config.url, config.company ?? null, readPages(ctx));
    case "career_site":
      return new CareerSiteProvider(config.url, config.company ?? null, config.sitemap ?? null, readPages(ctx), config.countries, config.excerpt);
    case "linkedin_alerts":
      return new LinkedInAlertsProvider(ctx);
    case "board_alerts":
      return new BoardAlertsProvider(ctx);
    case "rss":
      return new RssProvider(config.url, config.label ?? null);
    case "career_page":
      return new CareerPageProvider(config.url, config.company ?? null);
    case "saved_search":
      return null;
  }
}
