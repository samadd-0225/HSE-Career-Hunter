/**
 * Finds contact details that a job advert or an employer's recruitment page
 * states publicly. Nothing is guessed: no email patterns are built from
 * names, and a name is only taken when the text labels it as a contact.
 * Text is untrusted data; it is only searched, never followed.
 */

export interface FoundContact {
  name: string | null;
  designation: string | null;
  email: string | null;
  phone: string | null;
  profileUrl: string | null;
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;
const INTL_PHONE_RE = /(?:\+|00)\d{1,3}[\s-]?\(?\d{1,4}\)?(?:[\s-]?\d{2,4}){2,4}/g;
const LOCAL_PHONE_RE = /\b0\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}\b/g;
const PHONE_CONTEXT = /(?:tel|phone|call|mobile|mob|whats\s?app|contact|cell)[^\n]{0,25}$/i;
const PROFILE_RE = /\bhttps?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9\-_%]{2,100}\/?/gi;
const IGNORED_EMAIL = /^(?:no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|privacy|gdpr|dpo|abuse|unsubscribe|example|test|user|name|email|your(?:name|email)?)@|@(?:example\.(?:com|org|net|test)|sentry\.io|domain\.com|email\.com)$|\.(?:png|jpe?g|gif|svg|webp)$/i;
const LABEL_RE = /\b(contact(?: person)?|recruiter|hiring manager|hr manager|hr|talent acquisition(?: partner| specialist| lead)?|recruitment (?:officer|specialist|consultant|lead|manager))\s*[:\-–]\s*((?:Mr\.?|Ms\.?|Mrs\.?|Dr\.?)?\s*[A-Za-z][a-zA-Z'’-]+(?:\s[A-Za-z][a-zA-Z'’-]+){1,2})/gi;

/** "Sara Ahmed" from "Sara Ahmed https…": capitalised words only, at least two. */
function personName(raw: string): string | null {
  const words: string[] = [];
  for (const w of raw.trim().split(/\s+/)) {
    if (/^(?:Mr|Ms|Mrs|Dr)\.?$/.test(w) || /^[A-Z][a-zA-Z'’-]+$/.test(w)) words.push(w);
    else break;
  }
  const real = words.filter((w) => !/^(?:Mr|Ms|Mrs|Dr)\.?$/.test(w));
  return real.length >= 2 ? words.join(" ") : null;
}
/** Role addresses an employer publishes for hiring. Personal addresses on a page are not collected. */
const RECRUITMENT_LOCAL = /^(?:careers?|jobs?|hr|recruit(?:ment|ing|er)?s?|talent(?:acquisition)?|hiring|cv|resumes?|people|vacanc(?:y|ies)|apply|applications?|hse\.jobs)(?:[._-][a-z0-9]+)?$/i;

const uniq = <T,>(xs: T[]) => [...new Set(xs)];
const digits = (p: string) => p.replace(/\D/g, "");

export function findEmails(text: string): string[] {
  return uniq((text.match(EMAIL_RE) ?? []).map((e) => e.toLowerCase().replace(/\.+$/, ""))).filter((e) => !IGNORED_EMAIL.test(e));
}

export function findPhones(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(INTL_PHONE_RE)) out.push(m[0].trim());
  // Local-format numbers only when the text says it is a phone number (job ids look similar).
  for (const m of text.matchAll(LOCAL_PHONE_RE)) {
    if (PHONE_CONTEXT.test(text.slice(Math.max(0, (m.index ?? 0) - 40), m.index))) out.push(m[0].trim());
  }
  const seen = new Set<string>();
  return out.filter((p) => {
    const d = digits(p);
    if (d.length < 9 || d.length > 15 || seen.has(d)) return false;
    seen.add(d);
    return true;
  });
}

/**
 * Contacts stated in a job advert. Emails each make a contact (with the
 * labelled name, if the advert gives one); otherwise one contact holds the
 * name, phone and profile link that were stated.
 */
export function contactsFromAdvert(text: string | null | undefined): FoundContact[] {
  if (!text) return [];
  const emails = findEmails(text).slice(0, 3);
  const phones = findPhones(text).slice(0, 2);
  const profiles = uniq((text.match(PROFILE_RE) ?? []).map((u) => u.replace(/\/$/, ""))).slice(0, 2);
  const labelled = [...text.matchAll(LABEL_RE)]
    .map((m) => ({ designation: m[1].toLowerCase().replace(/^\w/, (c) => c.toUpperCase()).replace(/^Hr\b/, "HR"), name: personName(m[2]) }))
    .filter((l): l is { designation: string; name: string } => l.name !== null);
  const first = labelled[0] ?? null;
  const out: FoundContact[] = emails.map((email, i) => ({
    name: first?.name ?? null,
    designation: first?.designation ?? null,
    email,
    phone: i === 0 ? (phones[0] ?? null) : null,
    profileUrl: i === 0 ? (profiles[0] ?? null) : null,
  }));
  if (out.length === 0 && (phones.length || profiles.length || first)) {
    out.push({ name: first?.name ?? null, designation: first?.designation ?? null, email: null, phone: phones[0] ?? null, profileUrl: profiles[0] ?? null });
  }
  return out;
}

/** "careers.acme.co.uk" -> "acme.co.uk" (good enough for matching an employer's own addresses). */
export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const sld = parts[parts.length - 2];
  const secondLevel = ["co", "com", "org", "net", "gov", "ac", "edu"].includes(sld) && parts[parts.length - 1].length === 2;
  return parts.slice(secondLevel ? -3 : -2).join(".");
}

/** Recruitment addresses on an employer's own page that belong to the employer's own domain. */
export function recruitmentEmailsOnPage(html: string, pageUrl: string): string[] {
  const domain = registrableDomain(new URL(pageUrl).hostname);
  const text = html.replace(/mailto:/gi, " ");
  return findEmails(text).filter((e) => {
    const [local, host] = e.split("@");
    return registrableDomain(host) === domain && RECRUITMENT_LOCAL.test(local);
  }).slice(0, 3);
}
