/**
 * Reads the job list out of job-alert emails that job sites sent to the
 * user's own Gmail (LinkedIn, Indeed, GulfTalent, Bayt, NaukriGulf, Rozee).
 * The sites themselves are never fetched, scraped or logged in to: the app
 * only reads emails they sent to the user, with the user's permission.
 *
 * Alert emails list jobs as cards: the job title linked to the job page,
 * then company and location (separate lines or "Company · Location").
 * The parser reads the HTML part when there is one and the plain-text part
 * otherwise, and keeps only what is stated: title, company, location, link.
 * Links wrapped by click tracking are unwrapped when the job address is
 * inside them (URL-encoded).
 */
import { cleanLine, decodeEntities, htmlToText } from "../sources/text";

export interface AlertSite {
  id: string;
  /** Shown as the job's source. */
  name: string;
  /** Gmail sender filter, e.g. "indeed.com" (matches any address at that domain). */
  senders: string[];
  /** Finds the job in a link: its id on the site and a clean job URL. */
  match(url: string): { id: string; url: string; slugTitle?: string } | null;
}

export interface AlertJob {
  site: string;
  siteJobId: string;
  title: string;
  company: string | null;
  location: string | null;
  url: string;
}

const ACRONYMS = new Set(["hse", "ehs", "hsse", "qhse", "hseq", "she", "esg", "iso", "nebosh", "osha", "sr", "jr", "ii", "iii", "uae", "ksa"]);
/** "hse-administrator" -> "HSE Administrator" (the title the site put in its own job address). */
function titleFromSlug(slug: string): string {
  return slug.split("-").filter(Boolean).map((w) => (ACRONYMS.has(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(" ");
}

export const LINKEDIN: AlertSite = {
  id: "linkedin",
  name: "LinkedIn",
  senders: ["jobalerts-noreply@linkedin.com", "jobs-noreply@linkedin.com"],
  match(url) {
    const m = /https?:\/\/(?:[a-z]{2,3}\.)?(?:www\.)?linkedin\.com\/(?:comm\/)?jobs\/view\/(\d{6,})/i.exec(url);
    return m ? { id: m[1], url: `https://www.linkedin.com/jobs/view/${m[1]}/` } : null;
  },
};

export const INDEED: AlertSite = {
  id: "indeed",
  name: "Indeed",
  senders: ["indeed.com"],
  match(url) {
    const m = /https?:\/\/((?:[a-z]{2}\.|www\.)?indeed\.com)\/[^\s"'<>]*?[?&](?:jk|vjk)=([0-9a-f]{16})\b/i.exec(url);
    return m ? { id: m[2].toLowerCase(), url: `https://${m[1].toLowerCase()}/viewjob?jk=${m[2].toLowerCase()}` } : null;
  },
};

export const GULFTALENT: AlertSite = {
  id: "gulftalent",
  name: "GulfTalent",
  senders: ["gulftalent.com"],
  match(url) {
    // e.g. gulftalent.com/saudi-arabia/jobs/hse-administrator-507417
    const m = /https?:\/\/(?:www\.)?gulftalent\.com\/([a-z-]+)\/jobs\/([a-z0-9-]+?)-(\d{4,})\b/i.exec(url);
    return m ? { id: m[3], url: `https://www.gulftalent.com/${m[1].toLowerCase()}/jobs/${m[2].toLowerCase()}-${m[3]}`, slugTitle: titleFromSlug(m[2].toLowerCase()) } : null;
  },
};

export const BAYT: AlertSite = {
  id: "bayt",
  name: "Bayt",
  senders: ["bayt.com"],
  match(url) {
    // e.g. bayt.com/en/pakistan/jobs/hseq-officer-75514357/
    const m = /https?:\/\/(?:www\.)?bayt\.com\/(?:en|ar)\/([a-z-]+)\/jobs\/([a-z0-9-]+?)-(\d{5,})\b/i.exec(url);
    return m ? { id: m[3], url: `https://www.bayt.com/en/${m[1].toLowerCase()}/jobs/${m[2].toLowerCase()}-${m[3]}/`, slugTitle: titleFromSlug(m[2].toLowerCase()) } : null;
  },
};

export const NAUKRIGULF: AlertSite = {
  id: "naukrigulf",
  name: "NaukriGulf",
  senders: ["naukrigulf.com"],
  match(url) {
    // e.g. naukrigulf.com/hse-officer-jobs-in-dubai-uae-in-confidential-3-to-5-years-n-jid-291026000200
    const m = /https?:\/\/(?:www\.|m\.)?naukrigulf\.com\/(([a-z0-9-]+?)-jobs-in-[a-z0-9-]+?-jid-(\d{6,}))\b/i.exec(url);
    return m ? { id: m[3], url: `https://www.naukrigulf.com/${m[1].toLowerCase()}`, slugTitle: titleFromSlug(m[2].toLowerCase()) } : null;
  },
};

export const ROZEE: AlertSite = {
  id: "rozee",
  name: "Rozee.pk",
  senders: ["rozee.pk"],
  match(url) {
    // e.g. rozee.pk/manager-hse-karachi-jobs-1873154
    const m = /https?:\/\/(?:www\.)?rozee\.pk\/(([a-z0-9-]+?)-jobs-(\d{5,}))\b/i.exec(url);
    return m ? { id: m[3], url: `https://www.rozee.pk/${m[1].toLowerCase()}` } : null;
  },
};

export const RIGJOBSDIRECT: AlertSite = {
  id: "rigjobsdirect",
  name: "RigJobsDirect",
  senders: ["rigjobsdirect.com"],
  match(url) {
    // e.g. rigjobsdirect.com/jobs/nmdc-energy-hse-officer-tm0yp7w
    const m = /https?:\/\/(?:www\.)?rigjobsdirect\.com\/jobs\/([a-z0-9-]+?)-([a-z0-9]{6,8})(?=[/?#"'\s]|$)/i.exec(url);
    return m ? { id: m[2].toLowerCase(), url: `https://rigjobsdirect.com/jobs/${m[1].toLowerCase()}-${m[2].toLowerCase()}` } : null;
  },
};

/** Job sites (besides LinkedIn) whose alert emails the app reads. */
export const BOARD_SITES: AlertSite[] = [INDEED, GULFTALENT, BAYT, NAUKRIGULF, ROZEE, RIGJOBSDIRECT];

export function gmailQueryFor(sites: AlertSite[], days: number): string {
  return `from:(${sites.flatMap((s) => s.senders).join(" OR ")}) newer_than:${Math.max(1, Math.round(days))}d`;
}

/** Finds a job link in a URL, also when it is URL-encoded inside a tracking link. */
export function findJobLink(href: string, sites: AlertSite[]): { site: AlertSite; id: string; url: string; slugTitle?: string } | null {
  let u = decodeEntities(href);
  for (let i = 0; i < 3; i++) {
    for (const site of sites) {
      const m = site.match(u);
      if (m) return { site, ...m };
    }
    let next: string;
    try {
      next = decodeURIComponent(u);
    } catch {
      break;
    }
    if (next === u) break;
    u = next;
  }
  return null;
}

const MARK = "\u27E6JOB:";
const SEP = "\u27E7";

/** Lines that are badges or buttons, not the title, company or location. */
const NOISE = /^(?:view job|view (?:all )?jobs|see all jobs|see more jobs|apply(?: now)?|easy apply|quick apply|promoted|sponsored|urgently hiring|new|actively recruiting|be an early applicant|\d+ (?:connections?|applicants?|school alumni|company alumni)|top applicant|.*\bago|just posted|posted (?:today|yesterday)|your job alert.*|jobs? you may be interested in|recommended jobs?.*|unsubscribe.*|manage (?:job )?alerts.*|https?:\/\/\S+|\W*)$/i;

function splitCompanyLocation(lines: string[]): { company: string | null; location: string | null } {
  const [a, b] = lines;
  if (a && /\s[·•|-]\s/.test(a)) {
    const [company, ...rest] = a.split(/\s[·•|-]\s/);
    return { company: cleanLine(company) ?? null, location: cleanLine(rest.join(", ")) ?? null };
  }
  return { company: cleanLine(a) ?? null, location: cleanLine(b) ?? null };
}

function meaningful(line: string): boolean {
  const t = line.trim();
  return t.length > 1 && t.length < 200 && !NOISE.test(t);
}

/** HTML part: anchors pointing at a job page mark each card. */
export function parseAlertHtml(html: string, sites: AlertSite[]): AlertJob[] {
  const found = new Map<string, { site: AlertSite; id: string; url: string; slugTitle?: string }>();
  const marked = html.replace(/<a\b[^>]*href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi, (whole, _q, href: string, inner: string) => {
    const link = findJobLink(href, sites);
    if (!link) return whole;
    const key = `${link.site.id}:${link.id}`;
    if (!found.has(key)) found.set(key, link);
    const text = htmlToText(inner).replace(/\s+/g, " ").trim();
    return `\n${MARK}${key}${SEP}${text}\n`;
  });
  const lines = htmlToText(marked, 400_000).split("\n").map((l) => l.trim()).filter(Boolean);
  const byKey = new Map<string, AlertJob>();
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith(MARK)) continue;
    const [key, text] = lines[i].slice(MARK.length).split(SEP);
    const link = found.get(key);
    if (!link || byKey.has(key)) continue;
    let anchorTitle = text && meaningful(text) ? text : null;
    // A logo or button link may come first; the job's own linked title then follows it.
    if (!anchorTitle) {
      for (let j = i + 1; j < lines.length && lines[j].startsWith(MARK); j++) {
        const [k, t] = lines[j].slice(MARK.length).split(SEP);
        if (k !== key) break;
        if (t && meaningful(t)) {
          anchorTitle = t;
          break;
        }
      }
    }
    const title = cleanLine(anchorTitle ?? link.slugTitle ?? "");
    if (!title) continue;
    // The card's next meaningful lines (until the next job) hold company and location.
    const after: string[] = [];
    for (let j = i + 1; j < lines.length && after.length < 2; j++) {
      if (lines[j].startsWith(MARK)) {
        const [nextKey, nextText] = lines[j].slice(MARK.length).split(SEP);
        if (nextKey !== key) break;
        if (nextText && meaningful(nextText) && nextText !== text && nextText !== anchorTitle) after.push(nextText);
        continue;
      }
      if (meaningful(lines[j])) after.push(lines[j]);
    }
    byKey.set(key, { site: link.site.id, siteJobId: link.id, title, ...splitCompanyLocation(after), url: link.url });
  }
  return [...byKey.values()];
}

/** Plain-text part: a job link line, with title, company and location on the lines above it. */
export function parseAlertText(text: string, sites: AlertSite[]): AlertJob[] {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim());
  const byKey = new Map<string, AlertJob>();
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    const url = /https?:\/\/\S+/.exec(lines[i])?.[0];
    const link = url ? findJobLink(url, sites) : null;
    if (!link) continue;
    const key = `${link.site.id}:${link.id}`;
    const before = lines.slice(start, i).filter(meaningful).map((l) => l.replace(/^(?:view job|apply)\s*:\s*/i, ""));
    start = i + 1;
    if (byKey.has(key)) continue;
    const card = before.slice(-3);
    // Card lines: [title, company, location] or [title, "Company · Location"] or [title].
    const title = cleanLine(card[0] ?? link.slugTitle ?? "");
    if (!title) continue;
    byKey.set(key, { site: link.site.id, siteJobId: link.id, title, ...splitCompanyLocation(card.slice(1)), url: link.url });
  }
  return [...byKey.values()];
}

/** Prefers the HTML part; falls back to the text part. */
export function parseAlertEmail(parts: { html?: string | null; text?: string | null }, sites: AlertSite[]): AlertJob[] {
  const fromHtml = parts.html ? parseAlertHtml(parts.html, sites) : [];
  if (fromHtml.length) return fromHtml;
  return parts.text ? parseAlertText(parts.text, sites) : [];
}
