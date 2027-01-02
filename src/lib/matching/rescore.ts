/**
 * When the scoring rules change (SCORING_VERSION), saved jobs still carry the
 * old score. The next scheduled run scores them again, so nobody has to press
 * "Re-analyse all". Alerts about jobs that turn out not to be HSE are marked read.
 */
import type { Db } from "@/lib/db/query";
import { matchRowFor } from "./match-row";
import { scoreJob, SCORING_VERSION, type CandidateForMatching } from "./engine";
import { belongsInLists } from "./role";

interface SavedJob {
  id: string;
  title: string;
  description: string | null;
  company: string | null;
  country: string | null;
  work_arrangement: string | null;
  visa_sponsorship: string | null;
  source_kind: string;
}

/** Returns how many jobs were scored again. */
export async function rescoreOutdated(db: Db, userId: string, candidate: CandidateForMatching): Promise<number> {
  const { data: old, error } = await db.from("job_matches").select("job_id, manual_score").eq("user_id", userId).neq("scoring_version", SCORING_VERSION).limit(2000);
  if (error) throw new Error(`Could not look up old scores: ${error.message}`);
  const manual = new Map(((old ?? []) as { job_id: string; manual_score: number | null }[]).map((m) => [m.job_id, m.manual_score]));
  const ids = [...manual.keys()];
  let done = 0;
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error: jErr } = await db.from("jobs").select("id, title, description, company, country, work_arrangement, visa_sponsorship, source_kind").eq("user_id", userId).in("id", ids.slice(i, i + 200));
    if (jErr) throw new Error(`Could not load jobs to score again: ${jErr.message}`);
    const jobs = (data ?? []) as unknown as SavedJob[];
    if (!jobs.length) continue;
    const rows = jobs.map((j) =>
      matchRowFor(userId, j.id, scoreJob({ title: j.title, description: j.description ?? "", company: j.company, country: j.country, workArrangement: j.work_arrangement, visaSponsorship: j.visa_sponsorship }, candidate)),
    );
    const { error: uErr } = await db.from("job_matches").upsert(rows, { onConflict: "user_id,job_id" });
    if (uErr) throw new Error(`Could not save new scores: ${uErr.message}`);
    const offTopic = jobs.filter((j) => !belongsInLists(j, manual.get(j.id))).map((j) => j.id);
    if (offTopic.length) {
      const { error: nErr } = await db.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", userId).is("read_at", null).in("notification_type", ["new_match", "new_match_target_country"]).in("related_job_id", offTopic);
      if (nErr) throw new Error(`Could not clear old alerts: ${nErr.message}`);
    }
    done += rows.length;
  }
  return done;
}
