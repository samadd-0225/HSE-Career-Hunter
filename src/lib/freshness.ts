/**
 * Freshness rules: Sam wants vacancies posted in the last 10-15 days only.
 * The limit is user_preferences.max_job_age_days (default 15).
 */
export const DEFAULT_MAX_JOB_AGE_DAYS = 15;
const DAY = 864e5;

/**
 * Shown in lists when posted within maxAgeDays. Jobs whose source gives no
 * posting date count from when the app first found them.
 */
export function isRecent(job: { posted_at: string | null; discovered_at: string }, maxAgeDays: number, now = Date.now()): boolean {
  const t = Date.parse(job.posted_at ?? job.discovered_at);
  return Number.isNaN(t) || now - t <= maxAgeDays * DAY;
}

/**
 * Used while collecting: a vacancy whose posting (or last update, when the
 * source gives only that) is older than maxAgeDays is not saved. Unknown
 * dates are kept, because some employer boards don't publish one.
 */
export function isFreshPosting(job: { postedAt: string | null; sourceUpdatedAt?: string | null }, maxAgeDays: number, now = Date.now()): boolean {
  const iso = job.postedAt ?? job.sourceUpdatedAt ?? null;
  if (!iso) return true;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return true;
  return now - t <= maxAgeDays * DAY;
}

export function ageInDays(iso: string | null, now = Date.now()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((now - t) / DAY));
}
