import { LogOut } from "lucide-react";
import { MobileNav, Sidebar } from "@/components/app-nav";
import { Button } from "@/components/ui/button";
import { getPreferences, getProfile, listJobs, requireUser } from "@/lib/data";
import { signOut } from "@/app/actions/auth";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { user } = await requireUser();
  const [profile, prefs, best] = await Promise.all([getProfile(), getPreferences(), listJobs({ minScore: 70, limit: 1000 })]);
  const minScore = prefs.minimum_match_score;
  const counts = { "/matches": best.filter((j) => (j.match?.manual_score ?? j.match?.score ?? 0) >= minScore).length };
  const name = profile.full_name || user.email || "Your account";
  const initials = name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

  return (
    <div className="flex min-h-screen">
      <Sidebar counts={counts} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-white/82 px-4 py-3 backdrop-blur-[14px] sm:px-6">
          <MobileNav counts={counts} />
          <div className="min-w-0 flex-1">
            <p className="eyebrow hidden sm:block">Environmental | Health | Safety</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-bold text-navy-deep">{name}</p>
              <p className="text-xs text-muted-foreground">Showing matches ≥ {minScore}%</p>
            </div>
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
