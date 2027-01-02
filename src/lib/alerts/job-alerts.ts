/**
 * Reads the job list out of job-alert emails that job sites sent to the
 * user's own Gmail (LinkedIn, Indeed, GulfTalent, Bayt, NaukriGulf, Rozee,
 * Jooble, beBee, JobLeads, company career sites and others).
 * The sites themselves are never fetched, scraped or logged in to: the app
 * only reads emails they sent to the user, with the user's permission.
 *
 * Alert emails list jobs as cards: the job title linked to the job page,
 * then company and location (separate lines or "Company · Location").
 * The parser reads the HTML part when there is one and the plain-text part
 * otherwise, and keeps only what is stated: title, company, location, link.
 * Links wrapped by click tracking are unwrapped when the job address is
 * inside them (URL-encoded, or base64 as Indeed and beBee do). Stored links
 * never carry the sign-in tokens some of these emails put in their links.
 */
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { hseRole } from "../matching/role";
import { cleanLine, countryNameFromCode, decodeEntities, htmlToText } from "../sources/text";

export interface JobLink {
  id: string;
  url: string;
  slugTitle?: string;
  /** Country the site's own address names, e.g. ae.jooble.org. */
  country?: string;
  /** Employer the site's own address names (company career sites). */
  company?: string;
}

export interface AlertSite {
  id: string;
  /** Shown as the job's source. */
  name: string;
  /** Gmail sender filter, e.g. "indeed.com" (matches any address at that domain). */
  senders: string[];
  /** Finds the job in a link: its id on the site and a clean job URL. */
  match(url: string): JobLink | null;
  /** The card's lines are company, title, location (Glassdoor). */
  companyFirst?: boolean;
  /** The link is a button under the card: how many lines above it belong to the job. */
  linesAbove?: number;
  /** No real email seen yet: when no job link is readable, try the general reader too. */
  layoutUnknown?: boolean;
  /** Link text is "Title - Place" with nothing else (SAP career sites). */
  titleDashPlace?: boolean;
}

export interface AlertJob {
  site: string;
  siteJobId: string;
  title: string;
  company: string | null;
  location: string | null;
  url: string;
  /** When the card says the job was posted ("2 days ago", "17 Sep"), as written. */
  posted?: string;
  country?: string;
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

const withCountry = (code: string | undefined) => {
  const country = countryNameFromCode(code);
  return country ? { country } : {};
};

export const JOOBLE: AlertSite = {
  id: "jooble",
  name: "Jooble",
  senders: ["jooble.org"],
  match(url) {
    // e.g. ae.jooble.org/away/-2473980572121319574?...; /desc/ is the same job's public page.
    const m = /https?:\/\/(?:([a-z]{2})\.)?jooble\.org\/(?:away|desc)\/(-?\d{6,})/i.exec(url);
    return m ? { id: m[2], url: `https://${m[1] ? `${m[1].toLowerCase()}.` : ""}jooble.org/desc/${m[2]}`, ...withCountry(m[1]) } : null;
  },
};

export const BEBEE: AlertSite = {
  id: "bebee",
  name: "beBee",
  senders: ["bebee.com"],
  linesAbove: 2,
  match(url) {
    // e.g. bebee.com/pk/jobs/hse-lead-sample-karachi--ss-pk-abc123
    const m = /https?:\/\/(?:www\.)?bebee\.com\/([a-z]{2})\/jobs\/([\w%-]+?--([\w-]+))(?=[/?#"'\s]|$)/i.exec(url);
    return m ? { id: m[3], url: `https://bebee.com/${m[1].toLowerCase()}/jobs/${m[2]}`, ...withCountry(m[1]) } : null;
  },
};

export const JOBLEADS: AlertSite = {
  id: "jobleads",
  name: "JobLeads",
  senders: ["jobleads.com"],
  linesAbove: 3,
  match(url) {
    const m = /https?:\/\/(?:www\.)?jobleads\.com\/([a-z]{2})\/job\/([\w%-]*?--([0-9a-z]{16,}))\b/i.exec(url);
    return m ? { id: m[3].toLowerCase(), url: `https://www.jobleads.com/${m[1].toLowerCase()}/job/${m[2]}`, ...withCountry(m[1]) } : null;
  },
};

export const ADZUNA_ALERTS: AlertSite = {
  id: "adzuna",
  name: "Adzuna",
  senders: ["adzuna.com", "adzuna.com.au", "adzuna.co.uk"],
  match(url) {
    const m = /https?:\/\/(?:www\.)?(adzuna\.(?:com\.au|co\.uk|com))\/(?:details|land\/ad)\/(\d{6,})/i.exec(url);
    return m ? { id: m[2], url: `https://www.${m[1].toLowerCase()}/details/${m[2]}`, ...withCountry(/\.au$/i.test(m[1]) ? "au" : undefined) } : null;
  },
};

export const MUSTAKBIL: AlertSite = {
  id: "mustakbil",
  name: "Mustakbil",
  senders: ["mustakbil.com"],
  match(url) {
    const m = /https?:\/\/(?:www\.)?mustakbil\.com\/jobs\/job\/(\d{4,})/i.exec(url);
    return m ? { id: m[1], url: `https://www.mustakbil.com/jobs/job/${m[1]}` } : null;
  },
};

export const GLASSDOOR: AlertSite = {
  id: "glassdoor",
  name: "Glassdoor",
  senders: ["glassdoor.com"],
  companyFirst: true,
  match(url) {
    const m = /https?:\/\/(?:www\.)?glassdoor\.[a-z.]+\/(?:partner|job-listing)\/[^\s"'<>]*?[?&](?:jobListingId|jl)=(\d{6,})/i.exec(url);
    return m ? { id: m[1], url: `https://www.glassdoor.com/job-listing/j?jl=${m[1]}` } : null;
  },
};

/** JobStreet (Indonesia, Malaysia, Singapore) and SEEK (Australia) share one platform and one link form. */
export const JOBSTREET: AlertSite = {
  id: "jobstreet",
  name: "JobStreet",
  senders: ["jobstreet.com", "jobstreet.co.id", "jobstreet.com.my", "jobstreet.com.sg"],
  layoutUnknown: true,
  match(url) {
    const m = /https?:\/\/(?:(id|my|sg|ph|www)\.)?jobstreet\.(com|co\.id|com\.my|com\.sg)\/(?:[a-z]{2}\/)?job\/(?:[a-z0-9-]*-)?(\d{6,})\b/i.exec(url);
    if (!m) return null;
    const code = /^(?:id|my|sg|ph)$/i.test(m[1] ?? "") ? m[1].toLowerCase() : m[2].split(".").pop()!.toLowerCase();
    if (code === "com") return { id: m[3], url: `https://www.jobstreet.com/job/${m[3]}` };
    const country = { id: "Indonesia", my: "Malaysia", sg: "Singapore" }[code];
    return { id: `${code}:${m[3]}`, url: `https://${code}.jobstreet.com/job/${m[3]}`, ...(country ? { country } : {}) };
  },
};

export const SEEK: AlertSite = {
  id: "seek",
  name: "SEEK",
  senders: ["seek.com.au"],
  layoutUnknown: true,
  match(url) {
    const m = /https?:\/\/(?:www\.)?seek\.com\.au\/job\/(\d{6,})\b/i.exec(url);
    return m ? { id: m[1], url: `https://www.seek.com.au/job/${m[1]}`, country: "Australia" } : null;
  },
};

const EMPLOYERS: Record<string, string> = { "careers.ke.com.pk": "K-Electric", "careers.acwapower.com": "ACWA Power", "jobs.alfanar.com": "Alfanar" };

/** Employers' own career sites on SAP SuccessFactors (Alfanar, K-Electric, ACWA Power, ...). */
export const CAREER_SITES: AlertSite = {
  id: "career_site",
  name: "Company career site",
  senders: ["jobs2web.com"],
  titleDashPlace: true,
  match(url) {
    // e.g. jobs.sample.com/sample/job/Riyadh-HSE-Engineer/1469820533/
    const m = /^https?:\/\/((?:careers?|jobs?)\.([a-z0-9-]+)\.[a-z.]{2,})((?:\/[\w-]+)?\/job\/[^/?#\s]+\/(\d{6,}))(?=[/?#]|$)/i.exec(url);
    if (!m) return null;
    const host = m[1].toLowerCase();
    return { id: `${host}:${m[4]}`, url: `https://${host}${m[3]}/`, company: EMPLOYERS[host] ?? titleFromSlug(m[2].toLowerCase()) };
  },
};

/** Job sites (besides LinkedIn) whose alert emails the app reads. */
export const BOARD_SITES: AlertSite[] = [INDEED, GULFTALENT, BAYT, NAUKRIGULF, ROZEE, RIGJOBSDIRECT, JOOBLE, BEBEE, JOBLEADS, ADZUNA_ALERTS, MUSTAKBIL, GLASSDOOR, JOBSTREET, SEEK, CAREER_SITES];

/** Mail about the user's own applications also links to jobs; those are not new jobs. */
export const NOT_APPLICATIONS = '-subject:application -subject:applied -in:sent';

export function gmailQueryFor(sites: AlertSite[], days: number): string {
  return `from:(${sites.flatMap((s) => s.senders).join(" OR ")}) newer_than:${Math.max(1, Math.round(days))}d`;
}

/**
 * Alert emails from sites the app has no own reader for (GulfJobs, HSE Blog,
 * Google Alerts, Google's job alerts, agencies): by sender or by subject.
 */
export function otherAlertsQuery(days: number): string {
  const senders = ["gulfjobs.com", "hseblog.com", "googlealerts-noreply@google.com", "notify-noreply@google.com"].map((s) => `from:${s}`);
  const subjects = ["job alert", "job alerts", "new job", "new jobs", "jobs for you", "jobs matching", "job vacancies", "vacancies"].map((s) => `subject:"${s}"`);
  const known = [...new Set([...BOARD_SITES.flatMap((s) => s.senders), "linkedin.com", "github.com", "vercel.com"])];
  return `{${[...senders, ...subjects].join(" ")}} newer_than:${Math.max(1, Math.round(days))}d -from:(${known.join(" OR ")}) ${NOT_APPLICATIONS}`;
}

/** Base64 pieces of a tracking link, decoded (gzip-compressed on Indeed, plain JSON on beBee). */
function decodedPieces(url: string): string[] {
  const out: string[] = [];
  for (const piece of url.match(/(?:H4sI|eyJ)[\w-]{20,}/g)?.slice(0, 3) ?? []) {
    try {
      const raw = Buffer.from(piece, "base64url");
      out.push(piece.startsWith("H4sI") ? gunzipSync(raw, { maxOutputLength: 50_000 }).toString("utf8") : raw.toString("utf8"));
    } catch {
      /* not a wrapped link */
    }
  }
  return out;
}

/** Finds a job link in a URL, also when it is encoded inside a tracking link. */
export function findJobLink(href: string, sites: AlertSite[]): ({ site: AlertSite } & JobLink) | null {
  const start = decodeEntities(href);
  for (const candidate of [start, ...decodedPieces(start)]) {
    let u = candidate;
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
  }
  return null;
}

/** Lines that are badges, buttons, salaries or dates, not the title, company or location. */
const NOISE = new RegExp(
  `^(?:${[
    "view (?:this |all |the )?(?:jobs?|details|vacancy|role)", "see all jobs", "see more jobs", "explore jobs", "more details", "details", "read more", "learn more", "apply(?: now| here)?", "easy apply", "easily apply", "quick apply",
    "promoted", "sponsored", "urgently hiring", "new", "top match", "suggested", "actively recruiting", "this company is actively hiring", "apply with resume.*", "be an early applicant",
    "\\d+ (?:connections?|applicants?|school alumni|company alumni)", "top applicant", "jobs? you may be interested in", "recommended jobs?.*", "your job alert.*",
    "(?:\\d+\\+? )?(?:minutes?|hours?|days?|weeks?|months?) ago(?:\\s*[•·].*)?", ".*\\bago", "just posted", "today", "yesterday", ".*\\bposted (?:today|yesterday|on .*|\\d.*)", "\\d{1,2}\\+?\\s?(?:h|d|w)", "\\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?: \\d{4})?",
    "\\d+(?:\\s?-\\s?\\d+)?\\+? years?", "(?:full|part)[- ]time(?:\\b.*)?", "(?:permanent|contract|temporary|internship)", "(?:on-site|remote|hybrid)(?: .*)?",
    "(?:from |up to )?(?:pkr|aed|sar|qar|omr|kwd|bhd|usd|aud|rs\\.?|a?\\$|£|€)\\s?[\\d,.]+.*",
    "[\\d,.]{5,}\\s?(?:-|–|to)\\s?[\\d,.]{5,}.*", "\\d(?:\\.\\d)?\\s*★",
    "via \\S+\\.[a-z]{2,}", "time icon.*", "work icon.*", "unsubscribe.*", "manage (?:job )?alerts.*", "https?:\\/\\/\\S+", "\\W*",
  ].join("|")})\\s*[→»>]*$`,
  "i",
);

/** "2 days ago", "3d", "Just posted", "17 Sep": only as its own line, or after "Posted". */
const AGE = /(?:^|\bposted |[•·]\s*)((?:just posted|today|yesterday|\d{1,3}\+?\s?(?:minutes?|hours?|days?|weeks?|months?) ago|\d{1,3}\+?\s?[hdw]|\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*))(?:$|\s*[•·])/i;
const DAY_MS = 86_400_000;

/** The date behind a card's "3d" or "17 Sep", counted from the day the email arrived. */
export function postedDate(posted: string | undefined, emailDate: string | null | undefined): string | null {
  const base = emailDate ? Date.parse(emailDate) : NaN;
  if (!posted || Number.isNaN(base)) return null;
  const t = posted.toLowerCase();
  const on = /^(\d{1,2}) ([a-z]{3})/.exec(t);
  const month = on ? "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(on[2]) / 3 : -1;
  if (on && Number.isInteger(month) && month >= 0) {
    const year = new Date(base).getUTCFullYear();
    const d = Date.UTC(year, month, Number(on[1]));
    return new Date(d > base + DAY_MS ? Date.UTC(year - 1, month, Number(on[1])) : d).toISOString();
  }
  const n = Number(/\d+/.exec(t)?.[0] ?? 0);
  const days = t === "yesterday" ? 1 : /\d\+?\s?w/.test(t) ? n * 7 : /month/.test(t) ? n * 30 : /\d\+?\s?d/.test(t) ? n : 0;
  return new Date(base - days * DAY_MS).toISOString();
}

const notLocation = (s: string) => s.length > 80 || NOISE.test(s);

function splitCompanyLocation(lines: string[]): { company: string | null; location: string | null } {
  const [a, b] = lines;
  const place = (s: string | undefined) => {
    const t = cleanLine(s)?.replace(/\s*(?:\|\s*(?:on-?site|remote|hybrid)|\((?:on-?site|remote|hybrid)\))$/i, "") ?? null;
    return t && !notLocation(t) ? t : null;
  };
  const company = (s: string | undefined) => cleanLine(s)?.replace(/^(?:(?:TOP MATCH|NEW|EASY APPLY) )+/, "").replace(/\s+\d(?:\.\d)?\s*★$/, "") ?? null;
  if (a && /\s[·•|-]\s/.test(a)) {
    const [first, ...rest] = a.split(/\s[·•|-]\s/);
    return { company: company(first), location: place(rest.filter((r) => !NOISE.test(r.trim())).join(", ")) };
  }
  return { company: company(a), location: place(b) };
}

function meaningful(line: string): boolean {
  const t = line.trim();
  return t.length > 1 && t.length < 400 && !NOISE.test(t);
}

// "Dubai •" and "UAE" in neighbouring cells are one line.
const splitLines = (text: string) => text.replace(/([^\s•] •)\s*\n\s*(?=\S)/g, "$1 ").split("\n").map((l) => l.replace(/[\u034f\u200b-\u200f\u00ad\ufeff]/g, "").trim()).filter(Boolean);

interface Token {
  href: string | null;
  lines: string[];
}

/** The email as a sequence of links (with their own text lines) and the text between them. */
function tokenize(html: string): Token[] {
  const visible = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, " ");
  const out: Token[] = [];
  let from = 0;
  // Cells, blocks and neighbouring badges are separate lines.
  const separate = (s: string) => s.replace(/<\/td\s*>/gi, "\n").replace(/<(?=(?:div|p|table|tr|td|h[1-6])\b)/gi, "\n<").replace(/<\/span>\s*<span/gi, "</span>\n<span");
  const text = (s: string) => {
    const lines = splitLines(htmlToText(separate(s), 400_000));
    if (lines.length) out.push({ href: null, lines });
  };
  for (const m of visible.matchAll(/<a\b[^>]*?\bhref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    text(visible.slice(from, m.index));
    out.push({ href: m[2], lines: splitLines(htmlToText(separate(m[3]), 20_000)) });
    from = m.index + m[0].length;
  }
  text(visible.slice(from));
  return out;
}

function build(link: { site: AlertSite } & JobLink, titleLine: string, details: string[], all: string[]): AlertJob | null {
  let title = cleanLine(titleLine);
  if (!title) return null;
  let { company, location } = splitCompanyLocation(details);
  if (link.site.titleDashPlace) {
    const m = /^(.+) - ([^-]+)$/.exec(title);
    title = m?.[1].trim() ?? title;
    const place = m?.[2].trim() ?? null;
    // "Riyadh, SA" and "SA": the country code written out.
    const code = place ? /(?:^|,\s*)([A-Z]{2})$/.exec(place)?.[1] : undefined;
    const country = countryNameFromCode(code);
    location = place && code && country ? place.replace(/[A-Z]{2}$/, country) : place;
    company = link.company ?? null;
  }
  // Re-posted adverts: "HSE Officer Job in Lahore | Sample Sample (Group)" names the employer in the title.
  const reposted = /^(.+?) Job in [^|]+\| (.+)$/.exec(title);
  if (reposted) {
    title = reposted[1];
    company = reposted[2].replace(/^(.{3,}?) \1(?=\s|$)/, "$1").trim();
  }
  const posted = all.map((l) => AGE.exec(l)?.[1]).find(Boolean);
  return { site: link.site.id, siteJobId: link.id, title, company, location, url: link.url, ...(posted ? { posted } : {}), ...(link.country ? { country: link.country } : {}) };
}

/** HTML part: links pointing at a job page mark each card. */
export function parseAlertHtml(html: string, sites: AlertSite[]): AlertJob[] {
  const tokens = tokenize(html).map((t) => ({ ...t, link: t.href ? findJobLink(t.href, sites) : null }));
  const keyOf = (t: (typeof tokens)[number]) => (t.link ? `${t.link.site.id}:${t.link.id}` : null);
  const jobs = new Map<string, AlertJob>();
  for (let i = 0; i < tokens.length; i++) {
    const { link } = tokens[i];
    const key = keyOf(tokens[i]);
    if (!link || !key || jobs.has(key)) continue;
    // The card: this link, later links to the same job (logo, title, button), and the text up to the next job.
    const own: string[] = [...tokens[i].lines];
    const after: string[] = [];
    for (let j = i + 1; j < tokens.length; j++) {
      if (tokens[j].link && keyOf(tokens[j]) !== key) break;
      (tokens[j].link && !own.some(meaningful) ? own : after).push(...tokens[j].lines);
    }
    const inner = own.filter(meaningful);
    const all = [...own, ...after];
    let job: AlertJob | null;
    if (inner.length === 0 && link.site.linesAbove) {
      const above: string[] = [];
      for (let j = i - 1; j >= 0 && !tokens[j].link; j--) above.unshift(...tokens[j].lines);
      const [title, ...rest] = above.filter(meaningful).slice(-link.site.linesAbove);
      job = title ? build(link, title, rest, above) : null;
    } else if (link.site.companyFirst && inner.length > 1) {
      job = build(link, inner[1], [inner[0], ...inner.slice(2)], all);
    } else {
      const title = inner[0] ?? link.slugTitle;
      const details = [...inner.slice(1), ...after.filter(meaningful)].filter((l) => l !== title).slice(0, 2);
      job = title ? build(link, title, details, all.slice(0, 12)) : null;
    }
    if (job) jobs.set(key, job);
  }
  return [...jobs.values()];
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
    const before = lines.slice(start, i);
    start = i + 1;
    if (byKey.has(key)) continue;
    // Card lines: [title, company, location] or [title, "Company · Location"] or [title].
    const card = before.filter(meaningful).map((l) => l.replace(/^(?:view job|apply)\s*:\s*/i, "")).slice(-3);
    const title = card[0] ?? link.slugTitle;
    const job = title ? build(link, title, card.slice(1), before) : null;
    if (job) byKey.set(key, job);
  }
  return [...byKey.values()];
}

/** Prefers the HTML part; falls back to the text part. */
export function parseAlertEmail(parts: { html?: string | null; text?: string | null }, sites: AlertSite[]): AlertJob[] {
  const fromHtml = parts.html ? parseAlertHtml(parts.html, sites) : [];
  if (fromHtml.length) return fromHtml;
  return parts.text ? parseAlertText(parts.text, sites) : [];
}

const ROLE = /\b(?:officers?|engineers?|managers?|supervisors?|advis[eo]rs?|coordinators?|co-ordinators?|specialists?|inspectors?|executives?|leads?|heads?|directors?|consultants?|technicians?|trainers?|stewards?|superintendents?|assistants?|auditors?|administrators?|professionals?|analysts?|hygienists?)\b/i;
const BUTTON = /^(?:view|see|open|apply|read more|more details|details|explore)\b/i;

export function fromKnownSite(from: string | null | undefined): boolean {
  const id = senderSite(from).id;
  return BOARD_SITES.some((s) => s.id === id);
}

/** Whether an email is from a known site whose layout hasn't been seen yet. */
export function fromUnseenSite(from: string | null | undefined): boolean {
  const id = senderSite(from).id;
  return BOARD_SITES.some((s) => s.id === id && s.layoutUnknown);
}

/** A vacancy's title, not a headline, a saved search ("HSE jobs in Dubai") or a sentence. */
function isVacancyTitle(line: string): boolean {
  return line.length <= 110 && ROLE.test(line) && !/\bjobs\b|\balerts?\b|[?!]|\.$|\b(?:is|are|was|we|you|your|has|have)\b/i.test(line) && hseRole(line, "").isHse;
}

/** The address a tracking link leads to, when it is readable, without mail-campaign and sign-in parameters. */
function plainUrl(href: string): string | null {
  let u: URL;
  try {
    u = new URL(decodeEntities(href).trim());
    for (let i = 0; i < 2; i++) {
      const inner = [...u.searchParams.values()].find((v) => /^https?:\/\/[^/]+\.[a-z]{2,}\//i.test(v));
      if (!inner) break;
      u = new URL(inner);
    }
  } catch {
    return null;
  }
  if (u.protocol === "http:") u.protocol = "https:";
  if (u.protocol !== "https:" || u.username || u.password) return null;
  for (const k of [...u.searchParams.keys()]) if (/^(?:utm_|jwt$|email$|eid$|refid$)/i.test(k)) u.searchParams.delete(k);
  u.hash = "";
  const s = u.toString();
  return s.length <= 2000 ? s : null;
}

function senderSite(from: string | null | undefined): { id: string; name: string; needsJobPage?: boolean } {
  const address = /<([^>]+)>/.exec(from ?? "")?.[1] ?? from ?? "";
  const domain = address.split("@")[1]?.toLowerCase().replace(/[^a-z0-9.-]/g, "") ?? "";
  if (/^googlealerts-noreply@google\.com$/i.test(address)) return { id: "google_alerts", name: "Google Alerts", needsJobPage: true };
  if (/(?:^|\.)google\.com$/.test(domain)) return { id: "google_jobs", name: "Google job alerts" };
  if (/(?:^|\.)gulfjobs\.com$/.test(domain)) return { id: "gulfjobs", name: "GulfJobs" };
  if (/(?:^|\.)hseblog\.com$/.test(domain)) return { id: "hseblog", name: "HSE Blog" };
  const known = BOARD_SITES.find((s) => s.senders.some((d) => domain === d || domain.endsWith(`.${d}`)));
  if (known) return { id: known.id, name: known.name };
  return { id: domain || "email", name: domain ? `${domain} (job alert)` : "Job alert email" };
}

/**
 * Alert emails whose layout the app doesn't know: only links whose own text
 * is an HSE job title, or a "View job" button right under one, are taken.
 */
export function parseUnknownAlert(mail: { html?: string | null; from?: string | null }): (AlertJob & { siteName: string })[] {
  if (!mail.html) return [];
  const site = senderSite(mail.from);
  const tokens = tokenize(mail.html);
  const jobs = new Map<string, AlertJob & { siteName: string }>();
  for (let i = 0; i < tokens.length; i++) {
    const { href, lines } = tokens[i];
    const url = href ? plainUrl(href) : null;
    if (!url || (site.needsJobPage && !/job|career|vacanc|hiring|recruit/i.test(url))) continue;
    const next = tokens[i + 1]?.href === null ? tokens[i + 1].lines : [];
    let card = lines;
    let at = lines.findIndex(isVacancyTitle);
    if (at >= 0 && !lines.slice(at + 1).some(meaningful)) card = [...lines, ...next];
    if (at < 0 && lines.some((l) => BUTTON.test(l)) && tokens[i - 1]?.href === null) {
      card = tokens[i - 1].lines.filter(meaningful).slice(-4);
      at = card.findIndex(isVacancyTitle);
    }
    if (at < 0) continue;
    const title = cleanLine(card[at]);
    if (!title) continue;
    const rest = card.slice(at + 1);
    const place = site.needsJobPage ? { company: null, location: null } : splitCompanyLocation(rest.filter(meaningful).slice(0, 2));
    const posted = rest.map((l) => AGE.exec(l)?.[1]).find(Boolean);
    // Tracking links change with every email, so the job itself is the identity when it is described.
    const identity = place.company || place.location ? [title, place.company, place.location].join("|").toLowerCase() : url;
    const id = createHash("sha256").update(identity).digest("hex").slice(0, 24);
    if (!jobs.has(id)) jobs.set(id, { site: site.id, siteName: site.name, siteJobId: id, title, ...place, url, ...(posted ? { posted } : {}) });
  }
  return [...jobs.values()];
}
