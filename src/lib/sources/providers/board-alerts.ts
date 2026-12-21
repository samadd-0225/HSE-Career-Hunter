/**
 * Jobs from the job-alert emails that Indeed, GulfTalent, Bayt, NaukriGulf and
 * Rozee.pk send to the user's own Gmail (read-only permission, the same one
 * LinkedIn alerts use). None of these sites is fetched or scraped: their
 * terms don't allow it and they offer no public job API, but every one of
 * them emails job alerts to the people who set them up.
 */
import { detectCountryAndCity } from "../text";
import { emptyJob, type ProviderContext } from "../common";
import { BOARD_SITES, gmailQueryFor, parseAlertEmail, type AlertJob } from "@/lib/alerts/job-alerts";
import type { HealthResult, JobSourceProvider, NormalisedJob, ProviderSearchResult, SearchOptions, SearchQuery } from "../types";
import { ProviderError } from "../types";

export const BOARD_ALERT_EMAILS_PER_RUN = 30;

const SITE_NAME = Object.fromEntries(BOARD_SITES.map((s) => [s.id, s.name]));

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

  async healthCheck(): Promise<HealthResult> {
    const r = await this.reader();
    const ids = await r.list(gmailQueryFor(BOARD_SITES, 15), 5);
    return { ok: true, message: ids.length ? `Gmail is readable: ${ids.length}+ job-site alert emails in the last 15 days.` : "Gmail is readable, but no alert emails from Indeed, GulfTalent, Bayt, NaukriGulf, Rozee or RigJobsDirect in the last 15 days." };
  }

  async searchJobs(_queries: SearchQuery[], options: SearchOptions): Promise<ProviderSearchResult> {
    void _queries; // The user's alerts already hold their searches; relevance is decided by the match score.
    const r = await this.reader();
    const days = Math.max(1, Math.min(60, options.maxDaysOld ?? 15));
    const ids = await r.list(gmailQueryFor(BOARD_SITES, days), BOARD_ALERT_EMAILS_PER_RUN);
    const byKey = new Map<string, NormalisedJob>();
    const perSite: Record<string, number> = {};
    let unparsed = 0;
    for (const id of ids) {
      const email = await r.get(id);
      const found = parseAlertEmail(email, BOARD_SITES);
      if (found.length === 0) unparsed++;
      for (const a of found) {
        const key = `${a.site}:${a.siteJobId}`;
        if (byKey.has(key)) continue;
        const job = this.normaliseJob({ ...a, alertDate: email.date });
        if (job) {
          byKey.set(key, job);
          perSite[a.site] = (perSite[a.site] ?? 0) + 1;
        }
      }
    }
    const summary = Object.entries(perSite).map(([s, n]) => `${SITE_NAME[s] ?? s} ${n}`).join(", ");
    const notes = [`${ids.length} job-site alert email${ids.length === 1 ? "" : "s"} from the last ${days} days read, ${byKey.size} jobs listed${summary ? ` (${summary})` : ""}.`];
    if (ids.length === 0) notes.push("No alert emails yet from Indeed, GulfTalent, Bayt, NaukriGulf, Rozee or RigJobsDirect. Turn on job alerts on those sites, sent to this Gmail address.");
    if (unparsed > 0) notes.push(`${unparsed} alert email${unparsed === 1 ? "" : "s"} had no jobs the app could read (the site may use a layout the app doesn't know yet).`);
    return { jobs: [...byKey.values()], totalReported: null, pagesFetched: ids.length, requestsMade: ids.length + 1, notes };
  }

  normaliseJob(input: unknown): NormalisedJob | null {
    const a = input as AlertJob & { alertDate?: string | null };
    if (!a?.siteJobId || !a.title || !a.url) return null;
    const detected = detectCountryAndCity(a.location ?? "");
    return {
      ...emptyJob({ sourceName: SITE_NAME[a.site] ?? a.site, sourceKind: "api", title: a.title }),
      sourceJobId: `${a.site}:${a.siteJobId}`,
      company: a.company,
      location: a.location,
      country: detected.country ?? null,
      city: detected.city ?? null,
      jobUrl: a.url,
      // The alert email's date: these alerts list newly posted jobs.
      sourceUpdatedAt: a.alertDate ?? null,
      raw: { provider: "board_alerts", site: a.site, via: "gmail_job_alert", alert_date: a.alertDate ?? null },
    };
  }
}
