import Link from "next/link";
import { Activity, ArrowRight, Briefcase, CheckCircle2, ClipboardList, Clock, FileCheck2, Mail, Sparkles, Star, TriangleAlert, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-header";
import { JobCard } from "@/components/jobs/job-card";
import { effectiveScore, getPreferences, getProfile, listJobs, requireUser } from "@/lib/data";
import { integrationStatuses } from "@/lib/env";
import { profileCompleteness } from "@/lib/profile";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Overview" };

function Stat({ label, value, icon: Icon, hint, tone = "navy" }: { label: string; value: React.ReactNode; icon: typeof Star; hint?: string; tone?: "navy" | "yellow" | "teal" | "cyan" }) {
  const toneCls = { navy: "bg-navy-deep text-yellow", yellow: "bg-yellow/20 text-yellow-ink", teal: "bg-teal/15 text-teal-ink", cyan: "bg-cyan/15 text-cyan-ink" }[tone];
  return (
    <div className="glass flex flex-col items-start gap-3 p-4 sm:flex-row">
      <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${toneCls}`}><Icon className="size-5" /></span>
      <div className="min-w-0">
        <p className="text-[12px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="text-2xl font-extrabold text-navy-deep">{value}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

function Bars({ rows, empty }: { rows: { label: string; value: number; color?: string }[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.every((r) => r.value === 0)) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[120px_1fr_32px] items-center gap-3 text-sm">
          <span className="truncate font-semibold text-ink/80" title={r.label}>{r.label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-grey">
            <span className="block h-full rounded-full" style={{ width: `${(100 * r.value) / max}%`, background: r.color ?? "linear-gradient(90deg, var(--yellow), var(--cyan))" }} />
          </span>
          <span className="text-right font-bold text-navy-deep">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

/** Server-side counts by discovery age (kept out of render for purity). */
function recentCounts(jobs: { discovered_at: string }[]) {
  const now = Date.now();
  const age = (j: { discovered_at: string }) => now - new Date(j.discovered_at).getTime();
  return { day: jobs.filter((j) => age(j) < 864e5).length, week: jobs.filter((j) => age(j) < 7 * 864e5).length };
}

export default async function OverviewPage() {
  const { supabase } = await requireUser();
  const [profile, prefs, jobs] = await Promise.all([getProfile(), getPreferences(), listJobs({ limit: 1000, sort: "newest" })]);

  const [{ data: apps }, { data: runs }, { data: sources }, { count: docCount }] = await Promise.all([
    supabase.from("applications").select("status"),
    supabase.from("monitoring_runs").select("started_at, completed_at, status, trigger").order("started_at", { ascending: false }).limit(20),
    supabase.from("job_sources").select("display_name, enabled, last_success_at, last_error"),
    supabase.from("candidate_documents").select("id", { count: "exact", head: true }),
  ]);

  const recent = recentCounts(jobs);
  const scores = jobs.map((j) => effectiveScore(j.match));
  const min = prefs.minimum_match_score;
  const statusCount = (s: string[]) => (apps ?? []).filter((a) => s.includes(a.status)).length;
  const lastSuccess = (runs ?? []).find((r) => r.status === "succeeded" || r.status === "partial");
  const lastRun = (runs ?? [])[0];
  const cronConfigured = Boolean(process.env.CRON_SECRET && process.env.CRON_SECRET.length >= 32 && process.env.SUPABASE_SERVICE_ROLE_KEY);
  const lastScheduled = (runs ?? []).find((r) => r.trigger === "scheduled");
  const nextCheck = !prefs.monitoring_enabled
    ? "Paused in Settings"
    : !cronConfigured
      ? "Scheduler not set up yet"
      : lastScheduled
        ? `Around ${formatDateTime(new Date(new Date(lastScheduled.started_at).getTime() + prefs.monitoring_interval_minutes * 60000).toISOString())}`
        : "Waiting for the first run";
  const best = jobs.filter((j) => (effectiveScore(j.match) ?? -1) >= min).sort((a, b) => (effectiveScore(b.match) ?? 0) - (effectiveScore(a.match) ?? 0));
  const completeness = profileCompleteness(profile);

  const byCountry = new Map<string, number>();
  const bySource = new Map<string, number>();
  for (const j of jobs) {
    byCountry.set(j.country ?? "Unknown", (byCountry.get(j.country ?? "Unknown") ?? 0) + 1);
    bySource.set(j.source_name, (bySource.get(j.source_name) ?? 0) + 1);
  }
  const top = (m: Map<string, number>) => Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, value]) => ({ label, value }));
  const integrations = integrationStatuses();

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Overview"
        title={`Welcome${profile.full_name ? `, ${profile.full_name.split(" ")[0]}` : ""}`}
        description={<>Your HSE job search at a glance. Every number below comes from your own saved records. Best matches use your <b>{min}%</b> minimum.</>}
        actions={<Button asChild><Link href="/discover"><Sparkles />Add a LinkedIn post</Link></Button>}
      />

      {(!profile.profile_verified || completeness.percent < 70) && (
        <div className="navy-panel flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-yellow/15 text-yellow"><UserRound /></span>
          <div className="flex-1">
            <p className="font-extrabold">Your profile is {completeness.percent}% complete{profile.profile_verified ? "" : " and not yet verified"}.</p>
            <p className="text-sm text-white/70">Scores only use what your profile confirms. Missing: {completeness.missing.slice(0, 5).join(", ")}{completeness.missing.length > 5 ? "…" : ""}.</p>
          </div>
          <Button asChild><Link href="/profile">Complete profile<ArrowRight /></Link></Button>
        </div>
      )}

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="Jobs discovered" value={jobs.length} icon={Briefcase} />
        <Stat label="New in last 24 h" value={recent.day} icon={Clock} tone="cyan" hint={`${recent.week} in the last 7 days`} />
        <Stat label="Strong matches (85%+)" value={scores.filter((s) => s !== null && s >= 85).length} icon={Star} tone="teal" />
        <Stat label="Good matches (70–84%)" value={scores.filter((s) => s !== null && s >= 70 && s < 85).length} icon={CheckCircle2} tone="yellow" />
        <Stat label="Applications prepared" value={statusCount(["draft_prepared", "awaiting_approval"])} icon={FileCheck2} hint={`${statusCount(["awaiting_approval"])} awaiting approval`} />
        <Stat label="Applied (you confirmed)" value={statusCount(["applied", "interview", "assessment", "offer"])} icon={ClipboardList} tone="teal" />
        <Stat label="Closed or expired" value={jobs.filter((j) => j.status === "closed" || j.status === "expired").length} icon={TriangleAlert} tone="cyan" />
        <Stat label="CV versions" value={docCount ?? 0} icon={Mail} tone="yellow" />
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl">Best opportunities</h2>
            <Link href="/matches" className="text-sm font-bold text-cyan-ink hover:underline">See all {best.length}</Link>
          </div>
          {best.length === 0 ? (
            <EmptyState icon={<Star />} title={jobs.length ? `No jobs at ${min}% or above yet` : "No jobs saved yet"}>
              {jobs.length
                ? <>You have {jobs.length} saved job{jobs.length === 1 ? "" : "s"} below your {min}% line. They are in <Link className="font-bold text-cyan-ink" href="/opportunities">All Opportunities</Link>.</>
                : <>Paste a LinkedIn vacancy post in <Link className="font-bold text-cyan-ink" href="/discover">Discover Jobs</Link> to score it. Automatic job-board searches arrive in Phase 2.</>}
            </EmptyState>
          ) : (
            best.slice(0, 5).map((j) => <JobCard key={j.id} job={j} />)
          )}
        </div>

        <div className="space-y-6">
          <div className="glass p-5">
            <h3 className="mb-4 text-base">Match-score distribution</h3>
            <Bars
              empty="No scored jobs yet."
              rows={[
                { label: "Strong 85+", value: scores.filter((s) => s !== null && s >= 85).length, color: "var(--teal)" },
                { label: "Good 70–84", value: scores.filter((s) => s !== null && s >= 70 && s < 85).length, color: "var(--cyan)" },
                { label: "Possible 55–69", value: scores.filter((s) => s !== null && s >= 55 && s < 70).length, color: "var(--gold)" },
                { label: "Low <55", value: scores.filter((s) => s !== null && s < 55).length, color: "#94a3b8" },
              ]}
            />
          </div>
          <div className="glass p-5">
            <h3 className="mb-4 text-base">Jobs by country</h3>
            <Bars rows={top(byCountry)} empty="No jobs yet." />
          </div>
          <div className="glass p-5">
            <h3 className="mb-4 text-base">Jobs by source</h3>
            <Bars rows={top(bySource)} empty="No jobs yet." />
          </div>
          <div className="glass p-5">
            <h3 className="mb-3 flex items-center gap-2 text-base"><Activity className="size-4 text-cyan-ink" />Monitoring health</h3>
            <dl className="grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Last successful run</dt><dd className="text-right font-semibold">{lastSuccess ? formatDateTime(lastSuccess.completed_at ?? lastSuccess.started_at) : "No runs yet"}</dd>
              <dt className="text-muted-foreground">Last run</dt><dd className="text-right font-semibold">{lastRun ? `${formatDateTime(lastRun.started_at)} (${lastRun.status})` : "No runs yet"}</dd>
              <dt className="text-muted-foreground">Next scheduled check</dt><dd className="text-right font-semibold">{nextCheck}</dd>
              <dt className="text-muted-foreground">Sources set up</dt><dd className="text-right font-semibold">{(sources ?? []).length}</dd>
              <dt className="text-muted-foreground">Sources with errors</dt><dd className="text-right font-semibold">{(sources ?? []).filter((s) => s.last_error).length}</dd>
            </dl>
            <ul className="mt-4 space-y-1.5 border-t border-border pt-3 text-xs">
              {integrations.map((i) => (
                <li key={i.key} className="flex items-center justify-between gap-2">
                  <span className="truncate">{i.name}</span>
                  <span className={i.state === "connected" || i.state === "ready" ? "pill-teal" : i.state === "configured" ? "pill-cyan" : "pill-grey"}>
                    {i.state === "connected" ? "Working" : i.state === "ready" ? "Ready" : i.state === "configured" ? "Key set" : i.state === "optional_off" ? "Off (optional)" : i.state === "not_built_yet" ? `Phase ${i.phase}` : "Needs setup"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
