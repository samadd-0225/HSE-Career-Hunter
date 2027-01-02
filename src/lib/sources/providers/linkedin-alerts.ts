/**
 * LinkedIn jobs, collected from the LinkedIn job-alert emails in the user's
 * own Gmail (read-only permission the user grants on the Gmail page).
 * linkedin.com is never fetched, scraped or logged in to: the only data used
 * is what LinkedIn emailed to the user (title, company, location, job link).
 */
import { detectCountryAndCity } from "../text";
import { emptyJob, type ProviderContext } from "../common";
import { LINKEDIN_ALERT_QUERY, parseAlertEmail, type AlertJob } from "@/lib/linkedin/alerts";
import { postedDate } from "@/lib/alerts/job-alerts";
import { ProviderError, type HealthResult, type JobSourceProvider, type NormalisedJob, type ProviderSearchResult, type SearchOptions, type SearchQuery } from "../types";

/** Alert emails read per run (each email lists several jobs). */
export const LINKEDIN_ALERT_EMAILS_PER_RUN = 25;

export interface AlertEmail {
  html: string | null;
  text: string | null;
  date: string | null;
}

export class LinkedInAlertsProvider implements JobSourceProvider {
  readonly providerName = "linkedin_alerts";
  readonly sourceKind = "api" as const;
  readonly displayName = "LinkedIn (job alerts in Gmail)";

  constructor(private readonly ctx: ProviderContext) {}

  isConfigured(): boolean {
    return typeof this.ctx.gmailAlerts === "function";
  }

  getSourceUrl(): string {
    return "https://www.linkedin.com/jobs/";
  }

  private reader() {
    if (!this.ctx.gmailAlerts) throw new ProviderError("not_configured", "LinkedIn alerts: Gmail reading is not available here.");
    return this.ctx.gmailAlerts();
  }

  async healthCheck(): Promise<HealthResult> {
    const r = await this.reader();
    const ids = await r.list(`${LINKEDIN_ALERT_QUERY} newer_than:15d`, 5);
    return { ok: true, message: ids.length ? `Gmail is readable: ${ids.length}+ LinkedIn alert emails in the last 15 days.` : "Gmail is readable, but no LinkedIn alert emails arrived in the last 15 days." };
  }

  async searchJobs(_queries: SearchQuery[], options: SearchOptions): Promise<ProviderSearchResult> {
    void _queries; // The user's LinkedIn alerts already hold their search; relevance is decided by the match score.
    const r = await this.reader();
    const days = Math.max(1, Math.min(60, options.maxDaysOld ?? 15));
    const ids = await r.list(`${LINKEDIN_ALERT_QUERY} newer_than:${days}d`, LINKEDIN_ALERT_EMAILS_PER_RUN);
    const byId = new Map<string, NormalisedJob>();
    let unparsed = 0;
    for (const id of ids) {
      const email = await r.get(id);
      const found = parseAlertEmail(email);
      if (found.length === 0) unparsed++;
      for (const a of found) {
        if (byId.has(a.linkedinJobId)) continue;
        const job = this.normaliseJob({ ...a, alertDate: email.date });
        if (job) byId.set(a.linkedinJobId, job);
      }
    }
    const notes = [`${ids.length} LinkedIn alert email${ids.length === 1 ? "" : "s"} from the last ${days} days read, ${byId.size} jobs listed.`];
    if (ids.length === 0) notes.push("No LinkedIn job-alert emails yet. Turn on job alerts in LinkedIn, sent to this Gmail address.");
    if (unparsed > 0) notes.push(`${unparsed} alert email${unparsed === 1 ? "" : "s"} had no jobs the app could read (LinkedIn may have changed the email layout).`);
    return { jobs: [...byId.values()], totalReported: null, pagesFetched: ids.length, requestsMade: ids.length + 1, notes };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const a = input as AlertJob & { alertDate?: string | null };
    if (!a?.linkedinJobId || !a.title || !a.url) return null;
    const detected = detectCountryAndCity(a.location ?? "");
    return {
      ...emptyJob({ sourceName: "LinkedIn", sourceKind: "api", title: a.title }),
      sourceJobId: a.linkedinJobId,
      company: a.company,
      location: a.location,
      country: detected.country ?? null,
      city: detected.city ?? null,
      jobUrl: a.url,
      postedAt: postedDate(a.posted, a.alertDate),
      // The alert email's date: LinkedIn sends alerts for newly posted jobs, so this is when the app learned of it.
      sourceUpdatedAt: a.alertDate ?? null,
      raw: { provider: "linkedin_alerts", via: "gmail_job_alert", alert_date: a.alertDate ?? null },
    };
  }
}
