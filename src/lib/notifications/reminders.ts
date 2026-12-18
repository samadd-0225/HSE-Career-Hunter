import "server-only";
import type { Db } from "@/lib/db/query";
import { notify, type NewNotification } from "./notify";
import { CLOSED, STATUS_LABEL, type AppStatus } from "@/lib/tracking/statuses";

const DAY = 24 * 3600 * 1000;
const DONE: string[] = ["applied", "interview", "assessment", ...CLOSED];

/**
 * Time-based alerts: closing deadlines of good matches (within 3 days) and
 * follow-up dates that have arrived. Each alert has a dedupe key, so running
 * this every page view or every monitoring run never repeats one.
 */
export async function runReminders(db: Db, userId: string, minimumScore: number, now = new Date()): Promise<string | null> {
  const items: NewNotification[] = [];
  const soon = new Date(now.getTime() + 3 * DAY).toISOString();
  const [{ data: jobs, error: jErr }, { data: apps, error: aErr }] = await Promise.all([
    db.from("jobs").select("id, title, company, deadline_at").eq("user_id", userId).gte("deadline_at", now.toISOString()).lte("deadline_at", soon).limit(100),
    db.from("applications").select("id, job_id, status, follow_up_at, jobs(title, company)").eq("user_id", userId),
  ]);
  if (jErr || aErr) return `Could not check reminders: ${(jErr ?? aErr)!.message}`;
  const appByJob = new Map((apps ?? []).map((a) => [a.job_id as string, a]));

  const jobIds = (jobs ?? []).map((j) => j.id as string);
  if (jobIds.length) {
    const { data: matches, error: mErr } = await db.from("job_matches").select("job_id, score, manual_score").in("job_id", jobIds);
    if (mErr) return `Could not check deadlines: ${mErr.message}`;
    const score = new Map((matches ?? []).map((m) => [m.job_id as string, (m.manual_score as number | null) ?? (m.score as number)]));
    for (const j of jobs ?? []) {
      const s = score.get(j.id as string) ?? 0;
      const app = appByJob.get(j.id as string);
      if (s < minimumScore || (app && DONE.includes(app.status as string))) continue;
      const days = Math.max(0, Math.ceil((Date.parse(j.deadline_at as string) - now.getTime()) / DAY));
      items.push({
        title: `Closing ${days <= 1 ? "within a day" : `in ${days} days`}: ${j.title}`,
        message: [j.company, `${s}% match`, `deadline ${new Date(j.deadline_at as string).toISOString().slice(0, 10)}`].filter(Boolean).join(" · "),
        type: "deadline",
        jobId: j.id as string,
        dedupeKey: `deadline:${j.id}`,
      });
    }
  }

  for (const a of apps ?? []) {
    const due = a.follow_up_at as string | null;
    if (!due || Date.parse(due) > now.getTime() || ["rejected", "withdrawn", "expired", "offer"].includes(a.status as string)) continue;
    const job = a.jobs as { title?: string; company?: string | null } | null;
    items.push({
      title: `Follow up: ${job?.title ?? "application"}`,
      message: [job?.company, `status ${STATUS_LABEL[a.status as AppStatus] ?? a.status}`, `follow-up date ${due.slice(0, 10)}`].filter(Boolean).join(" · "),
      type: "follow_up",
      jobId: a.job_id as string,
      dedupeKey: `follow_up:${a.id}:${due.slice(0, 10)}`,
    });
  }
  return notify(db, userId, items);
}
