/**
 * How to apply for a job, from what is actually known about it: an email in
 * the advert or a saved contact, an email the same company used in another
 * of its adverts, or the company's own apply page. Never invents an address.
 */
import { findEmails } from "@/lib/recruiters/extract";

export interface ApplyJob {
  id: string;
  company: string | null;
  description: string | null;
  application_email?: string | null;
  source_kind: string;
  source_name: string;
  job_url: string | null;
  employer_careers_url?: string | null;
}

export type ApplyRoute =
  | { kind: "email"; email: string; from: "advert" | "contact" | "company"; companyJobId?: string; url: string | null }
  | { kind: "company_site"; url: string; careersUrl: string | null }
  | { kind: "job_board"; url: string; site: string }
  | { kind: "unknown" };

/** "Al-Futtaim Engineering LLC" and "Al Futtaim Engineering" are the same company. */
export function companyKey(name: string | null | undefined): string | null {
  if (!name) return null;
  const k = name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(?:company|co|ltd|limited|llc|l\.l\.c|plc|inc|est|establishment|wll|w\.l\.l|spc|fze|fzco|pjsc|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");
  // "Confidential" and the like are not one company.
  return k.length >= 3 && !/^(?:confidential|undisclosed|anonymous|notstated|company|employer|client|leadingcompany)$/.test(k) ? k : null;
}

/** The email each company states in its own adverts (most used first). */
export function companyEmails(jobs: ApplyJob[]): Map<string, { email: string; jobId: string }> {
  const counts = new Map<string, Map<string, { n: number; jobId: string }>>();
  for (const j of jobs) {
    const key = companyKey(j.company);
    if (!key) continue;
    const own = j.application_email?.trim() || findEmails(j.description ?? "")[0];
    if (!own) continue;
    const m = counts.get(key) ?? new Map();
    const e = own.toLowerCase();
    m.set(e, { n: (m.get(e)?.n ?? 0) + 1, jobId: m.get(e)?.jobId ?? j.id });
    counts.set(key, m);
  }
  const out = new Map<string, { email: string; jobId: string }>();
  for (const [key, m] of counts) {
    const [email, v] = [...m.entries()].sort((a, b) => b[1].n - a[1].n)[0];
    out.set(key, { email, jobId: v.jobId });
  }
  return out;
}

const BOARD_NAME = /linkedin|indeed|gulftalent|bayt|naukrigulf|rozee|jooble|adzuna/i;

export function applyRoute(job: ApplyJob, contactEmails: string[] = [], byCompany?: Map<string, { email: string; jobId: string }>): ApplyRoute {
  const url = job.job_url && /^https?:\/\//i.test(job.job_url) ? job.job_url : null;
  const advert = job.application_email?.trim() || findEmails(job.description ?? "")[0];
  if (advert) return { kind: "email", email: advert, from: "advert", url };
  if (contactEmails[0]) return { kind: "email", email: contactEmails[0], from: "contact", url };
  const key = companyKey(job.company);
  const shared = key ? byCompany?.get(key) : undefined;
  if (shared && shared.jobId !== job.id) return { kind: "email", email: shared.email, from: "company", companyJobId: shared.jobId, url };
  if ((job.source_kind === "ats" || job.source_kind === "career_page") && url) return { kind: "company_site", url, careersUrl: job.employer_careers_url ?? null };
  if (url) return { kind: "job_board", url, site: BOARD_NAME.exec(job.source_name)?.[0] ?? job.source_name };
  return { kind: "unknown" };
}

/** Plain steps for the owner, for each way of applying. */
export function applySteps(route: ApplyRoute): string[] {
  switch (route.kind) {
    case "email":
      return [
        route.from === "company"
          ? `This advert has no email, but the same company asked for applications at ${route.email} in another of its adverts. Check the advert first, then use it.`
          : `Email your application to ${route.email}${route.from === "contact" ? " (a contact saved for this job)" : " (stated in the advert)"}.`,
        "Open the application writer (Write application), check the email and pick the CV it suggests.",
        "Press Create Gmail draft, read it in Gmail, and send it yourself.",
        "Back here, mark it Applied with the date, so follow-ups are tracked.",
      ];
    case "company_site":
      return [
        "This job is on the company's own careers site. Apply there: there is no email for it.",
        "Open the job (Apply on company site), press Apply, and create an account with your Gmail if asked.",
        "Upload the CV the app suggests for this job, and copy the cover letter from the application writer into any message box.",
        "Answer every question truthfully (nationality, notice period, salary) and submit.",
        "Back here, mark it Applied with the date.",
      ];
    case "job_board":
      return [
        `This job was found through ${route.site}. Open it and use the site's Apply button.`,
        "If the advert names an email or the company's own careers page, apply there instead: it usually reaches the recruiter faster.",
        "Use the CV the app suggests and the text from the application writer.",
        "Back here, mark it Applied with the date.",
      ];
    case "unknown":
      return ["The advert gives no email or link. Search the company's website for a Careers page, or skip this job."];
  }
}
