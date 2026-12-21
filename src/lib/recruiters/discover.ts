/**
 * Phase 5: recruiter and employer contact discovery, in the brief's order:
 * 1. details stated in the job advert, 2. the employer's own recruitment
 * page. Every contact keeps its source URL and how it was found. Nothing
 * is guessed, and no private or third-party databases are used.
 */
import "server-only";
import type { Db } from "@/lib/db/query";
import { fetchText, validatePublicUrl } from "@/lib/sources/http";
import { robotsAllows } from "@/lib/sources/robots";
import { contactsFromAdvert, recruitmentEmailsOnPage, registrableDomain } from "./extract";
import { notify } from "@/lib/notifications/notify";

/** Job boards that host many employers: an address on their pages is the platform's, not the employer's. */
const SHARED_HOSTS = new Set(["workable.com", "greenhouse.io", "lever.co", "linkedin.com", "indeed.com", "jooble.org", "adzuna.co.uk", "adzuna.com", "bayt.com", "gulftalent.com", "naukrigulf.com", "smartrecruiters.com", "myworkdayjobs.com", "recruitee.com", "careers-page.com", "selectminds.com", "oraclecloud.com"]);

interface JobForContacts {
  id: string;
  title: string;
  company: string | null;
  description: string | null;
  job_url: string | null;
  source_name: string;
  source_kind: string;
  employer_careers_url: string | null;
}

async function insertContacts(db: Db, rows: Record<string, unknown>[], job?: { id: string; title: string; company: string | null }): Promise<number> {
  let added = 0;
  for (const row of rows) {
    const { error } = await db.from("recruiter_contacts").insert(row);
    if (!error) added++;
    else if (error.code !== "23505") throw new Error(`Could not save a contact: ${error.message}`);
  }
  if (added && job && rows[0]?.user_id) await notifyContact(db, rows[0].user_id as string, job, rows);
  return added;
}

/** Alerts about a newly found contact, only for jobs at or above the user's minimum score. One alert per job. */
async function notifyContact(db: Db, userId: string, job: { id: string; title: string; company: string | null }, rows: Record<string, unknown>[]) {
  const [{ data: prefs }, { data: match }] = await Promise.all([
    db.from("user_preferences").select("minimum_match_score").eq("user_id", userId).maybeSingle(),
    db.from("job_matches").select("score, manual_score").eq("job_id", job.id).maybeSingle(),
  ]);
  const min = (prefs?.minimum_match_score as number | undefined) ?? 70;
  const score = (match?.manual_score as number | null) ?? (match?.score as number | undefined) ?? 0;
  if (score < min) return;
  const first = rows[0];
  const detail = [first.recruiter_name, first.email, first.phone].filter(Boolean).join(" · ");
  const err = await notify(db, userId, [{ title: `Recruiter contact found: ${job.title}`, message: [job.company, detail].filter(Boolean).join(" · "), type: "recruiter_contact", jobId: job.id, dedupeKey: `contact:${job.id}` }]);
  if (err) console.error(err);
}

/** Scans adverts not yet scanned for stated contact details. */
export async function scanAdverts(db: Db, userId: string, limit = 300): Promise<number> {
  const { data, error } = await db
    .from("jobs")
    .select("id, title, company, description, job_url, source_name, source_kind, employer_careers_url")
    .eq("user_id", userId)
    .is("contacts_checked_at", null)
    .limit(limit);
  if (error) throw new Error(`Could not read jobs for contact scanning: ${error.message}`);
  let added = 0;
  const now = new Date().toISOString();
  for (const job of (data ?? []) as JobForContacts[]) {
    // Pasted LinkedIn posts already saved their contacts with the poster's details.
    if (job.source_kind !== "manual") {
      const rows = contactsFromAdvert(job.description).map((c) => ({
        user_id: userId,
        job_id: job.id,
        recruiter_name: c.name,
        designation: c.designation,
        company: job.company,
        email: c.email,
        phone: c.phone,
        profile_url: c.profileUrl,
        source_url: job.job_url,
        source_description: `Stated in the ${job.source_name} advert`,
        verification_status: "from_job_advert",
        contact_kind: c.name || c.profileUrl ? "recruiter" : "employer_recruitment",
      }));
      added += await insertContacts(db, rows, { id: job.id, title: job.title, company: job.company });
    }
    const { error: uErr } = await db.from("jobs").update({ contacts_checked_at: now }).eq("id", job.id).eq("user_id", userId);
    if (uErr) throw new Error(`Could not record the contact scan: ${uErr.message}`);
  }
  return added;
}

export type PageCheckResult = { ok: true; added: number; message: string } | { ok: false; error: string };

/**
 * Reads the employer's own careers page (robots.txt respected) for
 * recruitment addresses on the employer's own domain.
 */
export async function checkEmployerPage(db: Db, userId: string, jobId: string): Promise<PageCheckResult> {
  const { data: job, error } = await db.from("jobs").select("id, title, company, employer_careers_url").eq("id", jobId).eq("user_id", userId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!job?.employer_careers_url) return { ok: true, added: 0, message: "No employer careers page is known for this job." };
  const checked = validatePublicUrl(job.employer_careers_url as string);
  if (!checked.ok) return { ok: false, error: `The careers page address is not usable: ${checked.error}` };
  const url = checked.url;
  if (SHARED_HOSTS.has(registrableDomain(url.hostname))) {
    return { ok: true, added: 0, message: `This employer's careers page is hosted on ${registrableDomain(url.hostname)}, which doesn't publish the employer's own recruitment email.` };
  }
  if (!(await robotsAllows(url))) return { ok: true, added: 0, message: "The employer's robots.txt doesn't allow reading its careers page, so it was not checked." };
  const { status, text } = await fetchText(url.toString(), { label: "Employer careers page", attempts: 2, timeoutMs: 12000, maxBytes: 3 * 1024 * 1024 });
  if (status >= 400) return { ok: false, error: `The careers page answered HTTP ${status}.` };
  const now = new Date().toISOString();
  const emails = recruitmentEmailsOnPage(text, url.toString());
  const added = await insertContacts(
    db,
    emails.map((email) => ({
      user_id: userId,
      job_id: jobId,
      company: job.company,
      email,
      source_url: url.toString(),
      source_description: "Published on the employer's own careers page",
      verification_status: "verified",
      verified_at: now,
      contact_kind: "employer_recruitment",
    })),
    { id: jobId, title: job.title as string, company: (job.company as string | null) ?? null },
  );
  return { ok: true, added, message: emails.length ? `Found ${emails.length} recruitment address${emails.length === 1 ? "" : "es"} on the employer's careers page.` : "The employer's careers page doesn't publish a recruitment email." };
}

/** After a search: scan new adverts, and check employers' own pages for the best new matches. */
export async function discoverContacts(db: Db, userId: string, opts: { pageChecks: string[] }): Promise<{ added: number }> {
  let added = await scanAdverts(db, userId);
  for (const jobId of opts.pageChecks) {
    try {
      const r = await checkEmployerPage(db, userId, jobId);
      if (r.ok) added += r.added;
    } catch {
      // One unreachable employer page must not fail the run; the page can be checked again from the job.
    }
  }
  return { added };
}
