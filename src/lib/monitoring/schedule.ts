/** Pure scheduling helpers for the cron collector (no Next.js or database imports). */
import { createHash, timingSafeEqual } from "node:crypto";

export const SLOT_MINUTES = 30;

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

/**
 * The time a run was planned for. Vercel Schedules start a run up to 15 minutes
 * late and send the planned time in a header. A missing, future or old value
 * falls back to `now`, so runs delivered in a burst after an outage share one slot.
 */
export function plannedTime(header: string | null, now: Date): Date {
  const planned = header ? Date.parse(header) : NaN;
  const late = now.getTime() - planned;
  return late >= 0 && late < SLOT_MINUTES * 60 * 1000 ? new Date(planned) : now;
}

/**
 * Whether a user is due, given their interval and the last scheduled run's
 * planned time. Compares slots, not clock times, so a run that started late
 * never makes the next one count as too early.
 */
export function isDue(intervalMinutes: number, lastPlanned: string | null, now: Date): boolean {
  if (!lastPlanned) return true;
  const elapsed = (slotStart(now).getTime() - slotStart(new Date(lastPlanned)).getTime()) / 60000;
  return elapsed >= Math.max(SLOT_MINUTES, intervalMinutes);
}

/** Minutes a scheduler is overdue: positive when no run has started for interval + 30 minutes. */
export function minutesOverdue(lastStartedAt: string, intervalMinutes: number, now = new Date()): number {
  return (now.getTime() - new Date(lastStartedAt).getTime()) / 60000 - (intervalMinutes + 30);
}
