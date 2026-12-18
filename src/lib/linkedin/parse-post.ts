/**
 * Parses a vacancy that someone typed as an ordinary LinkedIn feed post
 * ("We're hiring! HSE Officer for a wind project in Riyadh, send CV to…").
 *
 * The app never fetches or scrapes LinkedIn: LinkedIn's terms forbid it.
 * The user pastes the post text (and optionally the post URL, kept only as a
 * reference link) and this parser turns it into a structured job.
 *
 * Everything here is treated as untrusted text. Nothing in the post is
 * executed or followed; unknown fields stay null.
 */
import { TITLE_FAMILIES } from "../matching/taxonomy";
import { detectCity, detectCountries } from "../matching/requirements";
import { containsAny, normaliseText, uniq } from "../matching/text";

export interface ParsedPostRole {
  title: string;
  hseRelevant: boolean;
}

export interface ParsedLinkedInPost {
  isLikelyJobPost: boolean;
  hiringSignals: string[];
  roles: ParsedPostRole[];
  company: string | null;
  location: string | null;
  city: string | null;
  country: string | null;
  countriesMentioned: string[];
  emails: string[];
  phones: string[];
  links: string[];
  experienceText: string | null;
  salaryText: string | null;
  salaryCurrency: string | null;
  workArrangement: "remote" | "hybrid" | "onsite" | null;
  accommodation: string | null;
  rotation: string | null;
  visaSponsorship: string | null;
  relocation: string | null;
  employmentType: string | null;
  deadlineText: string | null;
  applicationMethod: string | null;
  postUrl: string | null;
  isLinkedInUrl: boolean;
  cleanedText: string;
}

const HIRING_SIGNALS = [
  "we are hiring", "we're hiring", "#hiring", "hiring", "now hiring", "urgent hiring", "urgently hiring", "urgent requirement",
  "urgently required", "job opening", "job opportunity", "vacancy", "vacancies", "open position", "open positions", "looking for",
  "seeking", "join our team", "apply now", "send your cv", "send cv", "share your cv", "share cv", "send resume", "share your resume",
  "drop your cv", "interested candidates", "position available", "positions available", "required for", "we need", "recruiting",
];

const TITLE_NOUNS = [
  "engineer", "officer", "specialist", "advisor", "adviser", "supervisor", "coordinator", "co-ordinator", "manager", "inspector",
  "consultant", "auditor", "lead", "head", "steward", "technician", "analyst", "executive", "representative", "practitioner", "trainer",
];

const TITLE_PREFIXES = [
  "hse", "ehs", "hsse", "qhse", "sheq", "hseq", "safety", "environmental", "environment", "sustainability", "esg", "ims", "iso",
  "occupational health and safety", "occupational health & safety", "occupational safety", "health and safety", "health & safety",
  "fire safety", "compliance", "environmental compliance", "hse compliance", "site safety", "construction safety", "process safety",
];

function titleCase(s: string): string {
  const keepUpper = new Set(["hse", "ehs", "hsse", "qhse", "sheq", "hseq", "esg", "ims", "iso", "ohs", "osh", "epc", "pv", "bess", "uae", "ksa"]);
  return s
    .split(/\s+/)
    .map((w) => {
      const bare = w.toLowerCase().replace(/[^a-z&/-]/g, "");
      if (keepUpper.has(bare)) return w.toUpperCase();
      if (/^(and|of|for|the|&)$/i.test(w)) return w.toLowerCase();
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(" ")
    .replace(/^./, (c) => c.toUpperCase());
}

function isHseTitle(title: string): boolean {
  const t = normaliseText(title);
  return TITLE_FAMILIES.some((f) => containsAny(t, f.terms));
}

function cleanTitle(raw: string): string | null {
  let t = raw
    .replace(/[#*_~`>|[\]{}()"“”]/g, " ")
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  t = t.replace(/^(an?|the|experienced|qualified|dedicated|motivated|skilled|senior-level|immediate)\s+/i, "");
  t = t.replace(/\s+(for|in|at|to|with|who|based|-|–|:|,|\.).*$/i, "");
  t = t.replace(/[.,:;!-]+$/, "").trim();
  if (t.length < 3 || t.length > 70) return null;
  const words = t.split(" ");
  if (words.length > 7) return null;
  const n = normaliseText(t);
  if (!TITLE_NOUNS.some((noun) => n.includes(noun))) return null;
  return titleCase(t);
}

/** Finds job titles in the post. Several roles in one post are common. */
export function extractRoles(text: string): ParsedPostRole[] {
  const found: string[] = [];
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);

  // 1. Labelled fields: "Position: HSE Officer", "Job Title - Safety Engineer", "Role: …"
  for (const line of lines) {
    const m = line.match(/^(?:[-*•▪◦➤👉✅🔹🔸\d.)\s]*)?(?:position|positions|job title|title|role|roles|designation|vacancy|post|opening)s?\s*[:\-–]\s*(.+)$/i);
    if (m) {
      for (const part of m[1].split(/,|\/(?!\s*[a-z]{2,4}\b)|\s+&\s+|\s+and\s+|;/i)) {
        const t = cleanTitle(part);
        if (t) found.push(t);
      }
    }
  }

  // 2. Phrases: "hiring an HSE Officer", "looking for a Safety Engineer", "urgently required: HSE Supervisor"
  const phraseRe = /(?:hiring|looking for|seeking|need|needs|require|requires|required|requirement for|recruiting|vacancy for|opening for|position of|post of|role of)\s*(?:now|urgently|immediately|actively)?\s*[:\-–!]?\s*(?:an?|the|experienced|qualified|\d+\s*(?:x|nos?\.?|numbers?)?)?\s*[:\-–]?\s*([A-Za-z&/ ]{3,70})/gi;
  for (const m of text.matchAll(phraseRe)) {
    const t = cleanTitle(m[1]);
    if (t) found.push(t);
  }

  // 3. Bulleted lists and bare lines that look like titles ("✅ HSE Engineer – 2 Nos")
  for (const line of lines) {
    const stripped = line.replace(/^[\s\-*•▪◦➤👉✅🔹🔸\d.)]+/u, "").replace(/\s*[-–(]\s*\d+\s*(?:nos?\.?|x|positions?|openings?)\)?\s*$/i, "");
    if (stripped.length > 60) continue;
    const n = normaliseText(stripped);
    if (TITLE_PREFIXES.some((p) => n.startsWith(p + " ")) && TITLE_NOUNS.some((noun) => n.includes(noun))) {
      const t = cleanTitle(stripped);
      if (t) found.push(t);
    }
  }

  // De-duplicate case-insensitively, keep order
  const seen = new Set<string>();
  const roles: ParsedPostRole[] = [];
  for (const title of found) {
    const key = normaliseText(title);
    if (seen.has(key)) continue;
    // Drop a title that is a substring of a longer title we already have
    if (Array.from(seen).some((s) => s.includes(key) && s !== key)) continue;
    seen.add(key);
    roles.push({ title, hseRelevant: isHseTitle(title) });
  }
  // Drop shorter titles contained in longer ones found later
  return roles.filter((r) => !roles.some((o) => o !== r && normaliseText(o.title).includes(normaliseText(r.title)) && o.title.length > r.title.length));
}

function tidyName(raw: string): string {
  const t = raw.trim().replace(/[,;:]+$/, "");
  // Keep the full stop of "Co." / "Ltd." / "Inc."; drop a sentence-ending one.
  return /\b(co|ltd|inc|corp|llc)\.$/i.test(t) ? t : t.replace(/\.+$/, "");
}

function extractCompany(text: string): string | null {
  const labelled = text.match(/(?:^|\n)\s*(?:company|client|employer|organisation|organization)\s*[:\-–]\s*([^\n]{2,80})/i);
  if (labelled) return tidyName(labelled[1]);
  const at = text.match(/\b(?:at|with|join(?: the team at)?|joining)\s+((?:[A-Z][\w&.-]*\s?){1,5}(?:Ltd|LLC|Limited|Inc|Group|Company|Co\.|Corporation|Consultancy|Consultants|Engineering|Energy|Power|Contracting|Construction|Services)?)\b/);
  if (at) {
    const name = at[1].trim();
    const generic = /^(Our|The|A|An|We|This|Your|Us|Site|Project|Riyadh|Dubai|Doha|Karachi|Lahore|Jeddah|Abu Dhabi)$/i;
    if (name.length > 2 && !generic.test(name.split(" ")[0])) return tidyName(name);
  }
  return null;
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+|00)\d{1,3}[\s-]?\(?\d{1,4}\)?(?:[\s-]?\d{2,4}){2,4}|\b0\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}\b/g;
const URL_RE = /https?:\/\/[^\s<>"')]+/gi;

function firstMatch(text: string, re: RegExp): string | null {
  const m = text.match(re);
  return m ? m[0].trim().replace(/[.,;]+$/, "") : null;
}

export function parseLinkedInPost(rawText: string, postUrl?: string | null): ParsedLinkedInPost {
  const text = rawText.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").trim();
  const n = normaliseText(text);

  const hiringSignals = HIRING_SIGNALS.filter((s) => n.includes(s));
  const roles = extractRoles(text);
  const emails = uniq((text.match(EMAIL_RE) ?? []).map((e) => e.toLowerCase().replace(/\.+$/, "")));
  const phones = uniq((text.match(PHONE_RE) ?? []).map((p) => p.trim()).filter((p) => p.replace(/\D/g, "").length >= 9 && p.replace(/\D/g, "").length <= 15));
  const links = uniq((text.match(URL_RE) ?? []).map((u) => u.replace(/[.,;]+$/, "")));

  const city = detectCity(text);
  const countriesMentioned = detectCountries(text);
  const country = city?.country ?? countriesMentioned[0] ?? null;
  const locationLabel = text.match(/(?:^|\n)\s*(?:location|job location|work location|based in|place of work)\s*[:\-–]\s*([^\n]{2,80})/i);
  const location = locationLabel ? locationLabel[1].trim() : city ? `${city.city}, ${city.country}` : country;

  const workArrangement = /\bremote\b|work from home|wfh/.test(n) ? (/\bhybrid\b/.test(n) ? "hybrid" : "remote") : /\bhybrid\b/.test(n) ? "hybrid" : /\bon[- ]?site\b|site[- ]based/.test(n) ? "onsite" : null;

  const salaryText =
    firstMatch(text, /(?:SAR|AED|QAR|OMR|BHD|KWD|PKR|Rs\.?|USD|GBP|EUR|AUD|\$|£|€)\s?\d[\d,.]*\s*(?:k|K)?(?:\s*(?:-|to)\s*(?:SAR|AED|QAR|OMR|BHD|KWD|PKR|USD|GBP|EUR|AUD)?\s?\d[\d,.]*\s*(?:k|K)?)?(?:\s*(?:per|\/)\s*(?:month|annum|year|day|hour))?/i) ??
    firstMatch(text, /(?:salary|package|compensation)\s*[:\-–]?\s*[^\n.;]{2,60}/i);
  const currencyMatch = salaryText?.match(/SAR|AED|QAR|OMR|BHD|KWD|PKR|USD|GBP|EUR|AUD|Rs|\$|£|€/i)?.[0] ?? null;
  const currencyMap: Record<string, string> = { $: "USD", "£": "GBP", "€": "EUR", rs: "PKR" };
  const salaryCurrency = currencyMatch ? (currencyMap[currencyMatch.toLowerCase()] ?? currencyMatch.toUpperCase()) : null;

  const accommodation = firstMatch(text, /[^\n.]*(?:accommodation|housing|lodging)[^\n.]*/i);
  const rotation = firstMatch(text, /[^\n.]*(?:\b\d{1,2}\s*\/\s*\d{1,2}\b(?=[^\n]*(?:rotation|days|weeks|schedule))|rotation|rotational|\d+\s*weeks? on|\d+\s*days? on)[^\n.]*/i);
  const visaSponsorship = firstMatch(text, /[^\n.]*(?:visa|iqama|sponsorship|work permit)[^\n.]*/i);
  const relocation = firstMatch(text, /[^\n.]*(?:relocation|relocate)[^\n.]*/i);
  const employmentType = /\bcontract\b|fixed[- ]term/.test(n) ? "contract" : /\bpart[- ]time\b/.test(n) ? "part_time" : /\bfull[- ]time\b|permanent/.test(n) ? "full_time" : /\btemporary\b/.test(n) ? "temporary" : null;
  const experienceText = firstMatch(text, /[^\n.]*\d{1,2}\s*\+?\s*(?:-|to)?\s*\d{0,2}\s*\+?\s*(?:years?|yrs?)[^\n.]*/i);
  const deadlineText = firstMatch(text, /[^\n.]*(?:deadline|last date|closing date|apply by|apply before)[^\n.]*/i);

  let applicationMethod: string | null = null;
  if (emails.length) applicationMethod = `Email CV to ${emails[0]}`;
  else if (/whatsapp/.test(n) && phones.length) applicationMethod = `WhatsApp ${phones[0]}`;
  else if (/\bdm\b|direct message|inbox me|message me|comment|interested/.test(n)) applicationMethod = "Message the poster on LinkedIn";
  else if (links.length) applicationMethod = `Apply via ${links[0]}`;

  let isLinkedInUrl = false;
  let cleanUrl: string | null = null;
  if (postUrl) {
    try {
      const u = new URL(postUrl.trim());
      if (u.protocol === "https:" || u.protocol === "http:") {
        isLinkedInUrl = /(^|\.)linkedin\.com$/i.test(u.hostname) || /^lnkd\.in$/i.test(u.hostname);
        u.hash = "";
        // Drop tracking parameters but keep the path that identifies the post
        u.search = "";
        cleanUrl = u.toString();
      }
    } catch {
      cleanUrl = null;
    }
  }

  const isLikelyJobPost = (hiringSignals.length > 0 && roles.length > 0) || (roles.length > 0 && (emails.length > 0 || /\bcv\b|resume|apply/.test(n)));

  return {
    isLikelyJobPost,
    hiringSignals,
    roles,
    company: extractCompany(text),
    location,
    city: city?.city ?? null,
    country,
    countriesMentioned,
    emails,
    phones,
    links,
    experienceText,
    salaryText,
    salaryCurrency,
    workArrangement,
    accommodation,
    rotation,
    visaSponsorship,
    relocation,
    employmentType,
    deadlineText,
    applicationMethod,
    postUrl: cleanUrl,
    isLinkedInUrl,
    cleanedText: text,
  };
}
