/**
 * Removes old vacancies (Sam, 2026-12-21: "postings older than 15 to 30 days,
 * remove them"). Job lists already hide anything posted more than
 * max_job_age_days ago; this deletes saved jobs whose posting date is more
 * than REMOVE_AFTER_DAYS old, so they are gone for good.
 *
 * Kept on purpose:
 *  - jobs you track or applied to (they have an application record);
 *  - jobs whose source gives no posting date: deleting them would let the
 *    same advert come back as "new" on the next search. They leave the lists
 *    max_job_age_days after the app first found them.
 */
import type { Db } from "@/lib/db/query";

export const REMOVE_AFTER_DAYS = 30;
const DAY = 86_400_000;

export function removalCutoff(maxJobAgeDays: number, now = Date.now()): string {
  return new Date(now - Math.max(REMOVE_AFTER_DAYS, maxJobAgeDays) * DAY).toISOString();
}

/** Returns how many old jobs were removed. */
export async function removeOldJobs(db: Db, userId: string, maxJobAgeDays: number, now = Date.now()): Promise<number> {
  const cutoff = removalCutoff(maxJobAgeDays, now);
  const { data: old, error } = await db.from("jobs").select("id").eq("user_id", userId).lt("posted_at", cutoff).limit(2000);
  if (error) throw new Error(`Could not look up old jobs: ${error.message}`);
  const ids = ((old ?? []) as { id: string }[]).map((r) => r.id);
  if (!ids.length) return 0;
  const { data: apps, error: aErr } = await db.from("applications").select("job_id").eq("user_id", userId).in("job_id", ids);
  if (aErr) throw new Error(`Could not check tracked jobs: ${aErr.message}`);
  const tracked = new Set(((apps ?? []) as { job_id: string }[]).map((a) => a.job_id));
  const remove = ids.filter((id) => !tracked.has(id));
  let removed = 0;
  for (let i = 0; i < remove.length; i += 200) {
    const batch = remove.slice(i, i + 200);
    const { error: dErr } = await db.from("jobs").delete().eq("user_id", userId).in("id", batch);
    if (dErr) throw new Error(`Could not remove old jobs: ${dErr.message}`);
    removed += batch.length;
  }
  return removed;
}
