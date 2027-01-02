/**
 * Turns untrusted HTML from job sources into plain text. The app renders
 * job descriptions as text only, so no markup from a source ever reaches
 * the page.
 */
import { COUNTRY_PRIORITY } from "@/lib/matching/taxonomy";

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", bull: "•", middot: "·", euro: "€", pound: "£", copy: "©", reg: "®", trade: "™",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

/** HTML (possibly entity-encoded, as Greenhouse returns it) to readable plain text. */
export function htmlToText(input: string | null | undefined, maxLength = 20_000): string {
  if (!input) return "";
  let s = String(input);
  // Greenhouse sends HTML with its tags entity-encoded ("&lt;p&gt;").
  if (/&lt;\/?[a-z]/i.test(s) && !/<\/?[a-z]/i.test(s)) s = decodeEntities(s);
  s = s
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|iframe|svg|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "\n• ")
    .replace(/<\/\s*(p|div|li|ul|ol|h[1-6]|tr|section|article|header|footer|table)\s*>/gi, "\n")
    .replace(/<\/?(b|strong|em|i|u|span|a|small|mark|sup|sub)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ");
  s = decodeEntities(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ \t\u00A0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return s.length > maxLength ? `${s.slice(0, maxLength)}…` : s;
}

/** One-line clean string (titles, company and location names). */
export function cleanLine(input: unknown, maxLength = 300): string | null {
  if (typeof input !== "string" && typeof input !== "number") return null;
  const s = htmlToText(String(input)).replace(/\s+/g, " ").trim();
  if (!s) return null;
  return s.length > maxLength ? s.slice(0, maxLength) : s;
}

export function toIso(input: unknown): string | null {
  if (input === null || input === undefined || input === "") return null;
  const d = typeof input === "number" ? new Date(input) : new Date(String(input));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function toNumber(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  if (typeof input === "string" && input.trim()) {
    const n = Number(input.replace(/[, ]/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** ISO 3166-1 alpha-2 codes for the countries the matching engine knows. */
export const COUNTRY_CODES: Record<string, string> = {
  "Saudi Arabia": "sa", "United Arab Emirates": "ae", Qatar: "qa", Oman: "om", Bahrain: "bh", Kuwait: "kw", Pakistan: "pk",
  "United Kingdom": "gb", Australia: "au", "New Zealand": "nz", Ireland: "ie", Germany: "de", Netherlands: "nl", Poland: "pl",
  Spain: "es", Egypt: "eg", Morocco: "ma", "South Africa": "za", Kenya: "ke", Nigeria: "ng", Iraq: "iq", Jordan: "jo",
  Malaysia: "my", Singapore: "sg", Indonesia: "id", Canada: "ca", "United States": "us",
};
const CODE_TO_COUNTRY = Object.fromEntries(Object.entries(COUNTRY_CODES).map(([k, v]) => [v, k]));
CODE_TO_COUNTRY.uk = "United Kingdom";

export function countryNameFromCode(code: string | null | undefined): string | null {
  if (!code) return null;
  return CODE_TO_COUNTRY[code.toLowerCase()] ?? null;
}

export function countryCodeFromName(name: string | null | undefined): string | null {
  if (!name) return null;
  return COUNTRY_CODES[name] ?? null;
}

/** Finds a known country (and city) mentioned in a free-text location. */
export function detectCountryAndCity(location: string | null | undefined): { country: string | null; city: string | null } {
  if (!location) return { country: null, city: null };
  // "New South Wales" is in Australia, not in Wales.
  const l = ` ${location.toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\bnew\s+south\s+wales\b/g, "australia")} `;
  for (const c of COUNTRY_PRIORITY) {
    const city = c.cities.find((x) => l.includes(` ${x} `));
    if (city) return { country: c.country, city: city.replace(/\b\w/g, (m) => m.toUpperCase()) };
    if (c.aliases.some((a) => l.includes(` ${a} `))) return { country: c.country, city: null };
  }
  return { country: null, city: null };
}

export function detectWorkArrangement(...texts: (string | null | undefined)[]): "remote" | "hybrid" | "onsite" | null {
  const t = texts.filter(Boolean).join(" ").toLowerCase();
  if (/\bhybrid\b/.test(t)) return "hybrid";
  if (/\b(fully remote|remote[- ]first|100% remote|work from home|remote)\b/.test(t)) return "remote";
  if (/\b(on[- ]?site|onsite|in[- ]office)\b/.test(t)) return "onsite";
  return null;
}

/** Keyword filter used for sources that return every job a company has (ATS, RSS, career pages). */
export function matchesKeywords(title: string, description: string, keywords: string[], excluded: string[] = []): boolean {
  const hay = `${title}\n${description}`.toLowerCase();
  // Excluded words are whole words in the title ("intern" must not drop "International").
  if (excluded.some((x) => x.trim() && wordRegex(x.trim()).test(title))) return false;
  if (keywords.length === 0) return true;
  return keywords.some((k) => {
    const kw = k.trim().toLowerCase();
    if (!kw) return false;
    // Short acronyms (HSE, EHS, QHSE) must be whole words to avoid false hits.
    if (kw.length <= 5) return wordRegex(kw).test(hay);
    return hay.includes(kw);
  });
}

function wordRegex(word: string): RegExp {
  return new RegExp(`(^|[^a-z0-9])${word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`, "i");
}
