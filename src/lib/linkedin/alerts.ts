/**
 * Reads the job list out of LinkedIn job-alert emails in the user's own
 * Gmail. LinkedIn itself is never fetched, scraped or logged in to: the app
 * only reads emails LinkedIn sent to the user, with the user's permission.
 *
 * Alert emails list jobs as cards: the job title linked to
 * linkedin.com/(comm/)jobs/view/<id>, then the company and the location
 * (either on separate lines or as "Company · Location"). The parser reads
 * the HTML part when there is one and the plain-text part otherwise, and
 * keeps only what is stated: title, company, location and the job link.
 */
import { cleanLine, decodeEntities, htmlToText } from "../sources/text";

export const LINKEDIN_ALERT_QUERY = "from:(jobalerts-noreply@linkedin.com OR jobs-noreply@linkedin.com)";

export interface AlertJob {
  linkedinJobId: string;
  title: string;
  company: string | null;
  location: string | null;
  url: string;
}

const JOB_LINK = /https?:\/\/(?:[a-z]{2,3}\.)?(?:www\.)?linkedin\.com\/(?:comm\/)?jobs\/view\/(\d{6,})/i;
const MARK = "\u27E6JOB:";
const SEP = "\u27E7";

/** Lines that are badges or buttons, not the title, company or location. */
const NOISE = /^(?:view job|view all jobs|see all jobs|apply(?: now)?|easy apply|promoted|actively recruiting|be an early applicant|\d+ (?:connections?|applicants?|school alumni|company alumni)|new|top applicant|.*\bago|your job alert.*|jobs? you may be interested in|unsubscribe.*|manage (?:job )?alerts.*|https?:\/\/\S+|\W*)$/i;

function canonicalJobUrl(id: string): string {
  return `https://www.linkedin.com/jobs/view/${id}/`;
}

function splitCompanyLocation(lines: string[]): { company: string | null; location: string | null } {
  const [a, b] = lines;
  if (a && /\s[·•|]\s/.test(a)) {
    const [company, ...rest] = a.split(/\s[·•|]\s/);
    return { company: cleanLine(company) ?? null, location: cleanLine(rest.join(", ")) ?? null };
  }
  return { company: cleanLine(a) ?? null, location: cleanLine(b) ?? null };
}

function meaningful(line: string): boolean {
  const t = line.trim();
  return t.length > 1 && t.length < 200 && !NOISE.test(t);
}

/** HTML part: anchors pointing at /jobs/view/<id> mark each card. */
export function parseAlertHtml(html: string): AlertJob[] {
  const marked = html.replace(/<a\b[^>]*href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi, (whole, _q, href: string, inner: string) => {
    const m = JOB_LINK.exec(decodeEntities(href));
    if (!m) return whole;
    const text = htmlToText(inner).replace(/\s+/g, " ").trim();
    return `\n${MARK}${m[1]}${SEP}${text}\n`;
  });
  const lines = htmlToText(marked, 400_000).split("\n").map((l) => l.trim()).filter(Boolean);
  const byId = new Map<string, AlertJob>();
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith(MARK)) continue;
    const [id, text] = lines[i].slice(MARK.length).split(SEP);
    if (!id || byId.has(id) || !text || !meaningful(text)) continue;
    // The card's next meaningful lines (until the next job link) hold company and location.
    const after: string[] = [];
    for (let j = i + 1; j < lines.length && after.length < 2; j++) {
      if (lines[j].startsWith(MARK)) {
        const [nextId, nextText] = lines[j].slice(MARK.length).split(SEP);
        if (nextId !== id) break;
        if (nextText && meaningful(nextText) && nextText !== text) after.push(nextText);
        continue;
      }
      if (meaningful(lines[j])) after.push(lines[j]);
    }
    const title = cleanLine(text);
    if (!title) continue;
    byId.set(id, { linkedinJobId: id, title, ...splitCompanyLocation(after), url: canonicalJobUrl(id) });
  }
  return [...byId.values()];
}

/** Plain-text part: a job link line, with title, company and location on the lines above it. */
export function parseAlertText(text: string): AlertJob[] {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim());
  const byId = new Map<string, AlertJob>();
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = JOB_LINK.exec(lines[i]);
    if (!m) continue;
    const id = m[1];
    const before = lines.slice(start, i).filter(meaningful).map((l) => l.replace(/^(?:view job|apply)\s*:\s*/i, ""));
    start = i + 1;
    if (byId.has(id) || before.length === 0) continue;
    const card = before.slice(-3);
    // Card lines: [title, company, location] or [title, "Company · Location"] or [title].
    const title = cleanLine(card[0]);
    if (!title) continue;
    byId.set(id, { linkedinJobId: id, title, ...splitCompanyLocation(card.slice(1)), url: canonicalJobUrl(id) });
  }
  return [...byId.values()];
}

/** Prefers the HTML part; falls back to the text part. */
export function parseAlertEmail(parts: { html?: string | null; text?: string | null }): AlertJob[] {
  const fromHtml = parts.html ? parseAlertHtml(parts.html) : [];
  if (fromHtml.length) return fromHtml;
  return parts.text ? parseAlertText(parts.text) : [];
}
