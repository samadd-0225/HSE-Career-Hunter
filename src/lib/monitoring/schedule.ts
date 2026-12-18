/** Pure scheduling helpers for the cron collector (no Next.js or database imports). */
import { createHash, timingSafeEqual } from "node:crypto";

export const SLOT_MINUTES = 30;
/** GitHub can start a scheduled run late; a run counts for its slot if it starts within this window. */
const EARLY_TOLERANCE_MINUTES = 5;

/** Compares the Authorization header with CRON_SECRET in constant time. */
export function isAuthorisedCron(header: string | null, secret = process.env.CRON_SECRET): boolean {
  if (!secret || secret.length < 32 || !header) return false;
  const m = /^Bearer\s+(.+)$/.exec(header.trim());
  if (!m) return false;
  // Hash both sides so lengths match for timingSafeEqual.
  const a = createHash("sha256").update(m[1]).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

/** Start of the 30-minute UTC slot containing `now`. */
export function slotStart(now: Date): Date {
  const ms = SLOT_MINUTES * 60 * 1000;
  return new Date(Math.floor(now.getTime() / ms) * ms);
}

/** Whether a user is due, given their interval and their last scheduled run. */
export function isDue(intervalMinutes: number, lastScheduledStart: string | null, now: Date): boolean {
  if (!lastScheduledStart) return true;
  const elapsed = (now.getTime() - new Date(lastScheduledStart).getTime()) / 60000;
  return elapsed >= Math.max(SLOT_MINUTES, intervalMinutes) - EARLY_TOLERANCE_MINUTES;
}

/** Minutes a scheduler is overdue: positive when no run has started for interval + 30 minutes. */
export function minutesOverdue(lastStartedAt: string, intervalMinutes: number, now = new Date()): number {
  return (now.getTime() - new Date(lastStartedAt).getTime()) / 60000 - (intervalMinutes + 30);
}
