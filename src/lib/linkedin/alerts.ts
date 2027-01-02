/**
 * LinkedIn job-alert emails (see src/lib/alerts/job-alerts.ts for how alert
 * emails are read). LinkedIn itself is never fetched, scraped or logged in to.
 */
import { LINKEDIN, NOT_APPLICATIONS, parseAlertEmail as parseAny, parseAlertHtml as htmlAny, parseAlertText as textAny, type AlertJob as AnyAlertJob } from "@/lib/alerts/job-alerts";

export const LINKEDIN_ALERT_QUERY = `from:(${LINKEDIN.senders.join(" OR ")}) ${NOT_APPLICATIONS}`;

export interface AlertJob {
  linkedinJobId: string;
  title: string;
  company: string | null;
  location: string | null;
  url: string;
  posted?: string;
}

const toLinkedIn = (jobs: AnyAlertJob[]): AlertJob[] => jobs.map(({ siteJobId, title, company, location, url, posted }) => ({ linkedinJobId: siteJobId, title, company, location, url, ...(posted ? { posted } : {}) }));

export const parseAlertHtml = (html: string): AlertJob[] => toLinkedIn(htmlAny(html, [LINKEDIN]));
export const parseAlertText = (text: string): AlertJob[] => toLinkedIn(textAny(text, [LINKEDIN]));
export const parseAlertEmail = (parts: { html?: string | null; text?: string | null }): AlertJob[] => toLinkedIn(parseAny(parts, [LINKEDIN]));
