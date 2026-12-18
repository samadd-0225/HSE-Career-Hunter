import "server-only";
import type { Db } from "@/lib/db/query";

export type NotificationType =
  | "new_match"
  | "new_match_target_country"
  | "deadline"
  | "recruiter_contact"
  | "monitoring_failed"
  | "gmail_draft"
  | "follow_up";

export interface NewNotification {
  title: string;
  message?: string | null;
  type: NotificationType;
  jobId?: string | null;
  /** Same key = same alert; a second insert with it is ignored (no repeats). */
  dedupeKey: string;
}

/** Inserts notifications, skipping any whose dedupe key was already used. Returns the error text, if any. */
export async function notify(db: Db, userId: string, items: NewNotification[]): Promise<string | null> {
  if (!items.length) return null;
  const rows = items.map((n) => ({
    user_id: userId,
    title: n.title.slice(0, 200),
    message: n.message ? n.message.slice(0, 500) : null,
    notification_type: n.type,
    related_job_id: n.jobId ?? null,
    dedupe_key: n.dedupeKey.slice(0, 200),
  }));
  const { error } = await db.from("notifications").upsert(rows, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true });
  return error ? `Could not save notifications: ${error.message}` : null;
}

export function sameCountry(a: string | null | undefined, list: string[]): string | null {
  if (!a) return null;
  const x = a.trim().toLowerCase();
  return list.find((c) => c.trim().toLowerCase() === x) ?? null;
}
