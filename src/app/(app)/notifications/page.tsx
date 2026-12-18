import Link from "next/link";
import { Bell } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/shared/page-header";
import { MarkAllReadButton, MarkReadButton } from "@/components/applications/tracking-controls";
import { getPreferences, requireUser } from "@/lib/data";
import { timeAgo } from "@/lib/format";
import { runReminders } from "@/lib/notifications/reminders";

export const metadata = { title: "Notifications" };

const TYPE_LABEL: Record<string, string> = {
  new_match: "New match",
  new_match_target_country: "Target country",
  deadline: "Closing soon",
  recruiter_contact: "Recruiter contact",
  monitoring_failed: "Search problem",
  gmail_draft: "Gmail draft",
  follow_up: "Follow-up",
};

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const sp = await searchParams;
  const unreadOnly = sp.unread === "1";
  const { db, user } = await requireUser();
  const prefs = await getPreferences();
  const reminderError = await runReminders(db, user.id, prefs.minimum_match_score);
  let query = db.from("notifications").select("id, title, message, notification_type, related_job_id, read_at, created_at").order("created_at", { ascending: false }).limit(200);
  if (unreadOnly) query = query.is("read_at", null);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const unread = rows.filter((r) => !r.read_at).length;
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Notifications"
        title="Alerts"
        description="New strong matches, jobs in your target countries, closing dates, recruiter contacts, search problems, Gmail drafts and follow-ups. Each alert appears once."
        actions={unread > 0 ? <MarkAllReadButton /> : null}
      />
      {reminderError && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{reminderError}</p>}
      <div className="flex gap-2 text-sm">
        <Link href="/notifications" className={unreadOnly ? "pill-grey" : "pill-cyan"}>All</Link>
        <Link href="/notifications?unread=1" className={unreadOnly ? "pill-cyan" : "pill-grey"}>Unread</Link>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={<Bell />} title={unreadOnly ? "No unread alerts" : "No alerts yet"}>Alerts appear when the search finds strong matches or something needs your attention.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {rows.map((n) => (
            <li key={n.id as string} className={`glass flex flex-wrap items-start justify-between gap-3 p-4 text-sm ${n.read_at ? "opacity-70" : ""}`}>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  {!n.read_at && <span className="size-2 rounded-full bg-cyan" aria-label="Unread" />}
                  <span className="pill-grey text-xs">{TYPE_LABEL[n.notification_type as string] ?? (n.notification_type as string)}</span>
                  {n.related_job_id ? <Link href={`/jobs/${n.related_job_id}`} className="font-bold text-navy-deep hover:underline">{n.title as string}</Link> : <span className="font-bold text-navy-deep">{n.title as string}</span>}
                </p>
                {n.message && <p className="mt-1 text-muted-foreground">{n.message as string}</p>}
                <p className="mt-1 text-xs text-muted-foreground">{timeAgo(n.created_at as string)}</p>
              </div>
              {!n.read_at && <MarkReadButton id={n.id as string} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
