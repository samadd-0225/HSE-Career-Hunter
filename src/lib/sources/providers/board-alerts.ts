/**
 * Jobs from the job-alert emails that job sites and company career sites send
 * to the user's own Gmail (read-only permission, the same one LinkedIn alerts
 * use). None of these sites is fetched or scraped here: the app only uses what
 * they emailed to the person who set the alerts up.
 *
 * Some sites send several emails a day, so each site gets its turn, and emails
 * already read are remembered and not opened again.
 */
import { detectCountryAndCity } from "../text";
import { emptyJob, type GmailAlertReader, type ProviderContext } from "../common";
import { BOARD_SITES, fromKnownSite, fromUnseenSite, gmailQueryFor, NOT_APPLICATIONS, otherAlertsQuery, parseAlertEmail, parseUnknownAlert, postedDate, type AlertJob } from "@/lib/alerts/job-alerts";
import type { HealthResult, JobSourceProvider, NormalisedJob, ProviderSearchResult, SearchOptions, SearchQuery } from "../types";
import { ProviderError } from "../types";

/** Emails opened per run; the rest follow in the next runs. */
export const BOARD_ALERT_EMAILS_PER_RUN = 40;
const LISTED_PER_SITE = 60;
/** Raise this when the parser learns new layouts: every recent email is then read again. */
const READER_VERSION = 1;
const REMEMBERED_EMAILS = 1500;

const SITE_NAME = Object.fromEntries(BOARD_SITES.map((s) => [s.id, s.name]));
/** These sites are also searched directly, and there a job's id has no prefix; the same id means the same job. */
const PLAIN_IDS = new Set(["jooble", "adzuna"]);

/** One query per site, so a site that writes daily can't crowd out one that writes weekly. */
function queries(days: number): string[] {
  return [...BOARD_SITES.map((s) => `${gmailQueryFor([s], days)} ${NOT_APPLICATIONS}`), otherAlertsQuery(days)];
}

async function listBySite(r: GmailAlertReader, days: number, max: number): Promise<string[][]> {
  const lists: string[][] = [];
  const all = queries(days);
  for (let i = 0; i < all.length; i += 4) lists.push(...(await Promise.all(all.slice(i, i + 4).map((q) => r.list(q, max)))));
  return lists;
}

/** Takes the newest of each list in turn: first of every site, then second of every site, ... */
function inTurns(lists: string[][]): string[] {
  const out = new Set<string>();
  for (let n = 0; n < Math.max(0, ...lists.map((l) => l.length)); n++) for (const l of lists) if (l[n]) out.add(l[n]);
  return [...out];
}

type FoundJob = AlertJob & { siteName?: string };

export class BoardAlertsProvider implements JobSourceProvider {
  readonly providerName = "board_alerts";
  readonly sourceKind = "api" as const;
  readonly displayName = "Job-site alerts in Gmail (Indeed, GulfTalent, Bayt, NaukriGulf, Rozee)";

  constructor(private readonly ctx: ProviderContext) {}

  isConfigured(): boolean {
    return typeof this.ctx.gmailAlerts === "function";
  }

  getSourceUrl(): string | null {
    return null;
  }

  private reader() {
    if (!this.ctx.gmailAlerts) throw new ProviderError("not_configured", "Job-site alerts: Gmail reading is not available here.");
    return this.ctx.gmailAlerts();
  }

  /** Emails opened in earlier runs by this version of the parser. */
  private alreadyRead(): string[] {
    const s = this.ctx.sourceState;
    return s?.reader_version === READER_VERSION && Array.isArray(s.read_emails) ? s.read_emails.filter((x): x is string => typeof x === "string") : [];
  }

  async healthCheck(): Promise<HealthResult> {
    const ids = inTurns(await listBySite(await this.reader(), 15, 5));
    return { ok: true, message: ids.length ? `Gmail is readable: ${ids.length}+ job-alert emails in the last 15 days.` : "Gmail is readable, but no job-alert emails arrived in the last 15 days." };
  }

  async searchJobs(_queries: SearchQuery[], options: SearchOptions): Promise<ProviderSearchResult> {
    void _queries; // The user's alerts already hold their searches; relevance is decided by the match score.
    const r = await this.reader();
    const days = Math.max(1, Math.min(60, options.maxDaysOld ?? 15));
    const all = inTurns(await listBySite(r, days, LISTED_PER_SITE));
    const read = this.alreadyRead();
    const seen = new Set(read);
    const unread = all.filter((id) => !seen.has(id));
    const ids = unread.slice(0, BOARD_ALERT_EMAILS_PER_RUN);
    const byKey = new Map<string, NormalisedJob>();
    const perSite: Record<string, number> = {};
    let empty = 0;
    for (const id of ids) {
      const email = await r.get(id);
      let found: FoundJob[] = parseAlertEmail(email, BOARD_SITES);
      if (found.length === 0 && (!fromKnownSite(email.from) || fromUnseenSite(email.from))) found = parseUnknownAlert(email);
      if (found.length === 0) empty++;
      for (const a of found) {
        const key = `${a.site}:${a.siteJobId}`;
        if (byKey.has(key)) continue;
        const job = this.normaliseJob({ ...a, alertDate: email.date });
        if (job) {
          byKey.set(key, job);
          perSite[job.sourceName] = (perSite[job.sourceName] ?? 0) + 1;
        }
      }
    }
    const summary = Object.entries(perSite).map(([s, n]) => `${s} ${n}`).join(", ");
    const notes = [`${ids.length} new job-alert email${ids.length === 1 ? "" : "s"} read, ${byKey.size} jobs listed${summary ? ` (${summary})` : ""}.`];
    if (all.length === 0) notes.push("No job-alert emails yet. Turn on job alerts on the job sites, sent to this Gmail address.");
    else if (read.length) notes.push(`${all.length - unread.length} emails from the last ${days} days were read before.`);
    if (unread.length > ids.length) notes.push(`${unread.length - ids.length} more emails will be read in the next runs.`);
    if (empty > 0) notes.push(`${empty} email${empty === 1 ? "" : "s"} had no job list to read (some only say how many jobs there are, with a link).`);
    return {
      jobs: [...byKey.values()],
      totalReported: null,
      pagesFetched: ids.length,
      requestsMade: ids.length + BOARD_SITES.length + 1,
      notes,
      state: { reader_version: READER_VERSION, read_emails: [...ids, ...read].slice(0, REMEMBERED_EMAILS) },
    };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const a = input as FoundJob & { alertDate?: string | null };
    if (!a?.siteJobId || !a.title || !a.url) return null;
    const detected = detectCountryAndCity(a.location ?? "");
    return {
      ...emptyJob({ sourceName: a.siteName ?? SITE_NAME[a.site] ?? a.site, sourceKind: "api", title: a.title }),
      sourceJobId: PLAIN_IDS.has(a.site) ? a.siteJobId : `${a.site}:${a.siteJobId}`,
      company: a.company,
      location: a.location,
      country: detected.country ?? a.country ?? null,
      city: detected.city ?? null,
      jobUrl: a.url,
      postedAt: postedDate(a.posted, a.alertDate),
      // The alert email's date: these alerts list newly posted jobs.
      sourceUpdatedAt: a.alertDate ?? null,
      raw: { provider: "board_alerts", site: a.site, via: "gmail_job_alert", alert_date: a.alertDate ?? null },
    };
  }
}
