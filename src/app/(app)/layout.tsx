import Link from "next/link";
import { Bell, LogOut } from "lucide-react";
import { MobileNav, Sidebar } from "@/components/app-nav";
import { Button } from "@/components/ui/button";
import { getPreferences, getProfile, listJobs, requireUser } from "@/lib/data";
import { signOut } from "@/app/actions/auth";
import { APPLIED_OR_LATER } from "@/lib/tracking/statuses";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { user, db } = await requireUser();
  const prefs = await getPreferences();
  const minScore = prefs.minimum_match_score;
  const [profile, best, { count: unread }, { data: appRows }] = await Promise.all([
    getProfile(),
    listJobs({ minScore, limit: 1000 }),
    db.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    db.from("applications").select("status").in("status", APPLIED_OR_LATER),
  ]);
  const counts = { "/matches": best.filter((j) => (j.match?.manual_score ?? j.match?.score ?? 0) >= minScore).length, "/notifications": unread ?? 0, "/applied": (appRows ?? []).length };
  const name = profile.full_name || user.email || "Your account";
  const initials = name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

  return (
    <div className="flex min-h-screen">
      <Sidebar counts={counts} minScore={minScore} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-white/82 px-4 py-3 backdrop-blur-[14px] sm:px-6">
          <MobileNav counts={counts} minScore={minScore} />
          <div className="min-w-0 flex-1">
            <p className="eyebrow hidden sm:block">Environmental | Health | Safety</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-bold text-navy-deep">{name}</p>
              <p className="text-xs text-muted-foreground">Showing matches ≥ {minScore}%</p>
            </div>
            <Button asChild variant="ghost" size="icon" className="relative">
              <Link href="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} title="Notifications">
                <Bell />
                {unread ? <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-yellow px-1 text-[10px] font-extrabold text-navy-deep" data-testid="unread-count">{unread > 99 ? "99+" : unread}</span> : null}
              </Link>
            </Button>
            <span className="grid size-9 place-items-center rounded-full bg-navy-deep text-xs font-extrabold text-yellow" aria-hidden="true">{initials}</span>
            <form action={signOut}>
              <Button variant="ghost" size="icon" type="submit" aria-label="Sign out" title="Sign out"><LogOut /></Button>
            </form>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
