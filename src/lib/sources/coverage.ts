/**
 * Which enabled sources search each of the owner's target countries, so a
 * country with no real search (e.g. Pakistan without a Jooble key) is visible.
 */
import { CURATED_BOARDS, CURATED_SITES } from "@/lib/autopilot/plan";
import { countryCodeFromName } from "./text";
import { STARTER_COMPANIES } from "./starter-companies";

export interface StoredSourceLite {
  provider_name: string;
  display_name: string;
  enabled: boolean;
  configuration: Record<string, unknown> | null;
}

export interface CountryCoverage {
  country: string;
  /** Searches the whole country (Jooble, Adzuna). */
  searches: string[];
  /** Single employers or agencies with jobs there. */
  boards: string[];
  level: "good" | "limited" | "none";
  /** The Jooble site that would add a country-wide search, when there is none. */
  joobleSite: string | null;
}

const JOOBLE_SITES = new Set(["ae", "sa", "qa", "om", "kw", "bh", "pk", "in", "gb", "au", "ca", "nz", "za", "eg", "sg"]);

export function countryCoverage(countries: string[], sources: StoredSourceLite[]): CountryCoverage[] {
  const enabled = sources.filter((s) => s.enabled);
  return countries.map((country) => {
    const code = countryCodeFromName(country)?.toLowerCase() ?? null;
    const searches: string[] = [];
    const boards: string[] = [];
    for (const s of enabled) {
      const cfg = s.configuration ?? {};
      if (s.provider_name === "jooble" && code) {
        const place = typeof cfg.location === "string" ? cfg.location : null;
        if (place ? place.toLowerCase() === country.toLowerCase() : String(cfg.region ?? "").toLowerCase() === code) searches.push(s.display_name);
      }
      if (s.provider_name === "workable_search" && code && cfg.country === code) searches.push(s.display_name);
      if (s.provider_name === "adzuna" && code && String(cfg.country ?? "").toLowerCase() === code) searches.push(s.display_name);
      const curated = CURATED_BOARDS.find((b) => {
        const c = b.config as Record<string, unknown>;
        return c.provider === s.provider_name && (c.account ?? c.company_slug) === (cfg.account ?? cfg.company_slug);
      });
      if (curated?.countries.includes(country)) boards.push(s.display_name.replace(/^(Workable|Recruitee): /, ""));
      const starter = typeof cfg.company === "string" ? STARTER_COMPANIES.find((c) => c.name === cfg.company) : undefined;
      const site = typeof cfg.company === "string" ? CURATED_SITES.find((c) => "company" in c.config && c.config.company === cfg.company) : undefined;
      if (site ? site.countries.includes(country) : starter?.countries.includes(country)) boards.push(cfg.company as string);
    }
    const level = searches.length ? "good" : boards.length ? "limited" : "none";
    return { country, searches, boards, level, joobleSite: !searches.length && code && JOOBLE_SITES.has(code) ? `${code}.jooble.org` : null };
  });
}


