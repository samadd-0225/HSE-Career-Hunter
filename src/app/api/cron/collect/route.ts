/**
 * Scheduled job collection. Called every 30 minutes by Vercel Schedules
 * (vercel.json), with the GitHub Actions workflow (.github/workflows/monitor.yml)
 * as a backup. Both send
 *   Authorization: Bearer <CRON_SECRET>
 * Each user's run is idempotent per 30-minute slot, so a retried or
 * duplicated call does not run the same slot twice.
 */
import { collectForAllUsers, isAuthorisedCron, plannedTime } from "@/lib/monitoring/collector";
import { createOwnerDb, createUserDb, isDatabaseConfigured } from "@/lib/db/server";

export const maxDuration = 300;

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!process.env.CRON_SECRET || process.env.CRON_SECRET.length < 32) {
    return Response.json({ error: "Scheduled monitoring is not configured (CRON_SECRET missing or shorter than 32 characters)." }, { status: 503, headers: noStore });
  }
  if (!isAuthorisedCron(request.headers.get("authorization"))) {
    return Response.json({ error: "Unauthorised." }, { status: 401, headers: noStore });
  }
  if (!isDatabaseConfigured()) {
    return Response.json({ error: "DATABASE_URL is not set on the server." }, { status: 503, headers: noStore });
  }
  try {
    const summary = await collectForAllUsers(createOwnerDb(), createUserDb, plannedTime(request.headers.get("ce-vssscheduledat"), new Date()));
    // Counts only: no job titles, names or other personal data in the response or workflow logs.
    const body = {
      slot: summary.slot,
      users: summary.users,
      ran: summary.ran,
      not_due: summary.notDue,
      errors: summary.errors,
      new_jobs: summary.results.reduce((a, r) => a + r.newJobs, 0),
      new_matches_above_minimum: summary.results.reduce((a, r) => a + r.newAboveMinimum, 0),
      sources_failed: summary.results.reduce((a, r) => a + r.sourcesFailed, 0),
    };
    return Response.json(body, { status: summary.errors > 0 && summary.ran === 0 && summary.users > 0 ? 500 : 200, headers: noStore });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message.slice(0, 200) : "Collection failed." }, { status: 500, headers: noStore });
  }
}
