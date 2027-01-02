/**
 * Two job filters the owner asked for:
 * - "email to apply": the advert (or a contact saved from it) states an email address;
 * - "open to me": the advert does not limit the job to other nationalities, to
 *   local residents of another country, or name the owner's nationality as excluded.
 * Only what the advert states is used; nothing is guessed.
 */
import { findEmails } from "@/lib/recruiters/extract";
import { extractJobRequirements, matchCountry } from "@/lib/matching/requirements";

const GCC = ["Saudi Arabia", "United Arab Emirates", "Qatar", "Oman", "Bahrain", "Kuwait"];

/** Nationality words used in adverts, by country. */
const DEMONYMS: Record<string, string[]> = {
  Pakistan: ["pakistani", "pakistanis", "pakistan"],
  India: ["indian", "indians", "india"],
  Bangladesh: ["bangladeshi", "bangladeshis", "bangladesh"],
  Nepal: ["nepali", "nepalese", "nepal"],
  "Sri Lanka": ["sri lankan", "sri lankans", "sri lanka"],
  Philippines: ["filipino", "filipinos", "philippines"],
  Egypt: ["egyptian", "egyptians", "egypt"],
};

export interface Applicant {
  /** Nationality from the profile; falls back to the country the owner lives in. */
  nationality: string | null;
  country: string | null;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();

/** "Pakistani" or "pakistan" -> "Pakistan". */
export function nationalityCountry(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  const v = norm(value);
  for (const [country, words] of Object.entries(DEMONYMS)) if (words.includes(v)) return country;
  return matchCountry(value) ?? value.trim();
}

/** Label for the filter, e.g. "Pakistani". */
export function nationalityLabel(country: string | null): string {
  if (!country) return "your nationality";
  const w = DEMONYMS[country]?.[0];
  return w ? w[0].toUpperCase() + w.slice(1) : country;
}

const same = (a: string | null, b: string | null) => !!a && !!b && norm(a) === norm(b);

/**
 * Why the job is not open to this applicant, or null when nothing in the advert says so.
 */
export function regionBlock(job: { title: string; description: string | null; country: string | null }, who: Applicant): string | null {
  const nat = nationalityCountry(who.nationality) ?? nationalityCountry(who.country);
  if (!nat) return null;
  const text = job.description ?? "";
  const words = DEMONYMS[nat] ?? [norm(nat)];
  const t = norm(`${job.title} ${text}`);
  // Explicit exclusion, e.g. "Pakistani nationals not accepted", "no Pakistanis", "except Pakistan".
  for (const w of words) {
    const re = new RegExp(`\\b(?:no|excluding|except|exclude|not (?:open to|accepting|considering|eligible for)|cannot accept|do not accept)\\s+(?:candidates from |applicants from |the )?${w}\\b|\\b${w}(?: nationals| candidates| applicants| passport holders)? (?:are )?(?:not (?:accepted|eligible|considered|allowed)|need not apply)\\b`);
    if (re.test(t)) return `The advert says ${nationalityLabel(nat)} candidates are not accepted.`;
  }
  const req = extractJobRequirements(job.title, text);
  for (const r of req.restrictions) {
    if (r.kind === "nationality") {
      if (r.targets.length === 0) {
        if (job.country && !same(job.country, nat)) return `Local (${job.country}) nationals only.`;
        continue;
      }
      const ok = r.targets.some((x) => (x === "GCC" ? GCC.some((g) => same(g, nat)) : same(x, nat)));
      if (!ok) return `${r.description}.`;
    } else if (r.kind === "work_authorisation" && /already/.test(r.description)) {
      const where = r.targets[0] ?? job.country;
      if (where && !same(where, who.country ?? nat)) return `Only for candidates already in ${where}.`;
    }
  }
  return null;
}

/** The email address to apply to, from the advert or a saved contact. */
export function applyEmail(job: { description: string | null; application_email?: string | null }, contactEmails: string[] = []): string | null {
  return job.application_email?.trim() || contactEmails[0] || findEmails(job.description ?? "")[0] || null;
}

/** Places that belong to an excluded country but are often written on their own. */
const PLACE_ALIASES: Record<string, RegExp> = {
  "United Kingdom": /\b(?:united kingdom|uk|great britain|england|scotland|wales|northern ireland|london|manchester|birmingham|aberdeen|leeds|glasgow|edinburgh|bristol|liverpool)\b/,
};

/** True when the job is in one of the owner's excluded countries. */
export function inExcludedCountry(job: { country: string | null; location: string | null; city?: string | null }, excluded: string[]): boolean {
  if (!excluded.length) return false;
  if (job.country && excluded.some((c) => same(c, job.country))) return true;
  const place = norm(`${job.location ?? ""} ${job.city ?? ""}`).replace(/\bnew south wales\b/g, "australia");
  if (!place) return false;
  return excluded.some((c) => {
    const alias = PLACE_ALIASES[matchCountry(c) ?? c];
    return alias ? alias.test(place) : new RegExp(`\\b${norm(c)}\\b`).test(place);
  });
}

/**
 * True when the title contains one of the owner's excluded phrases (case and "&"/"and" insensitive).
 * "HSE Manager" doesn't exclude an assistant manager ("Assistant HSE Manager", "Assistant Manager - HSE"):
 * the owner wants those jobs (2027-01-02). A phrase that itself says "assistant" still does.
 */
export function hasExcludedTitle(title: string, terms: string[]): boolean {
  const t = ` ${norm(title.replace(/&/g, " and "))} `;
  const assistantManager = /\b(?:assistant|asst)\b.*\bmanager\b/.test(t);
  return terms.some((x) => {
    const n = norm(x.replace(/&/g, " and "));
    if (assistantManager && /\bmanager\b/.test(n) && !/\b(?:assistant|asst)\b/.test(n)) return false;
    return !!n && t.includes(` ${n} `);
  });
}
