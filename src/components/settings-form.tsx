"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { savePreferences } from "@/app/actions/profile";
import type { Preferences } from "@/lib/profile";

const INTERVALS = [30, 60, 120, 240, 720, 1440] as const;
type Interval = (typeof INTERVALS)[number];
const INTERVAL_LABEL: Record<Interval, string> = { 30: "Every 30 minutes", 60: "Every hour", 120: "Every 2 hours", 240: "Every 4 hours", 720: "Twice a day", 1440: "Once a day" };

const lines = (v: string) => v.split("\n").map((s) => s.trim()).filter(Boolean);

export function SettingsForm({ prefs }: { prefs: Preferences }) {
  const router = useRouter();
  const [min, setMin] = useState(prefs.minimum_match_score);
  const [showBelow, setShowBelow] = useState(prefs.show_below_minimum);
  const [preferred, setPreferred] = useState(prefs.preferred_countries.join("\n"));
  const [excluded, setExcluded] = useState(prefs.excluded_countries.join("\n"));
  const emailNotes = prefs.email_notifications;
  const [monitoring, setMonitoring] = useState(prefs.monitoring_enabled);
  const [interval, setIntervalMinutes] = useState(INTERVALS.includes(prefs.monitoring_interval_minutes as Interval) ? (prefs.monitoring_interval_minutes as Interval) : 30);
  const [maxAge, setMaxAge] = useState(prefs.max_job_age_days ?? 15);
  const [hideRestricted, setHideRestricted] = useState(prefs.hide_restricted_jobs ?? true);
  const [onlyEmail, setOnlyEmail] = useState(prefs.only_jobs_with_email ?? false);
  const [companySite, setCompanySite] = useState(prefs.show_company_site_jobs ?? true);
  const [excludedTitles, setExcludedTitles] = useState((prefs.excluded_title_terms ?? []).join("\n"));
  const [pending, start] = useTransition();

  return (
    <form
      className="glass space-y-6 p-5 sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await savePreferences({ minimum_match_score: min, show_below_minimum: showBelow, preferred_countries: lines(preferred), excluded_countries: lines(excluded), email_notifications: emailNotes, monitoring_enabled: monitoring, monitoring_interval_minutes: interval, max_job_age_days: maxAge, hide_restricted_jobs: hideRestricted, only_jobs_with_email: onlyEmail, show_company_site_jobs: companySite, excluded_title_terms: lines(excludedTitles) });
          if (res.ok) toast.success(res.message ?? "Saved");
          else toast.error(res.error);
          router.refresh();
        });
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="min">Minimum match score: <b className="text-navy-deep">{min}%</b></Label>
        <input id="min" type="range" min={50} max={95} step={5} value={min} onChange={(e) => setMin(Number(e.target.value))} className="w-full accent-[var(--gold)]" />
        <p className="text-xs text-muted-foreground">Best Matches, the dashboard and the Application Writer only show jobs at or above this. Default 70%.</p>
      </div>
      <label className="flex items-center gap-3 text-sm">
        <Switch checked={showBelow} onCheckedChange={setShowBelow} />
        Show lower-scoring jobs in All Opportunities by default
      </label>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="preferred">Target countries, in priority order</Label>
          <Textarea id="preferred" rows={10} value={preferred} onChange={(e) => setPreferred(e.target.value)} />
          <p className="text-xs text-muted-foreground">One per line. Higher in the list scores higher for location. Other countries are still searched.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="excluded">Excluded countries</Label>
          <Textarea id="excluded" rows={10} value={excluded} onChange={(e) => setExcluded(e.target.value)} />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="max-age">Only jobs posted in the last</Label>
        <select id="max-age" value={maxAge} onChange={(e) => setMaxAge(Number(e.target.value))} className="h-10 rounded-xl border border-input bg-white/80 px-3 text-sm">
          {[7, 10, 15, 30].map((d) => <option key={d} value={d}>{d} days</option>)}
        </select>
        <p className="text-xs text-muted-foreground">Older vacancies are not fetched and are hidden from your lists. Jobs whose source gives no posting date count from the day the app found them.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="excluded-titles">Hide job titles containing</Label>
        <Textarea id="excluded-titles" rows={5} value={excludedTitles} onChange={(e) => setExcludedTitles(e.target.value)} />
        <p className="text-xs text-muted-foreground">One per line, for example HSE Manager. Jobs in your excluded countries are hidden too (United Kingdom also hides London and England).</p>
      </div>
      <div className="space-y-2">
        <label className="flex items-center gap-3 text-sm">
          <Switch id="hide-restricted" checked={hideRestricted} onCheckedChange={setHideRestricted} />
          Hide jobs not open to my nationality or region
        </label>
        <p className="pl-12 text-xs text-muted-foreground">Hides adverts that say, for example, &quot;Saudi nationals only&quot;, &quot;locals only&quot;, &quot;must already be in the UAE&quot; or that your nationality is not accepted. Uses the nationality on My CV &amp; Profile (or your country if it is empty).</p>
        <label className="flex items-center gap-3 text-sm">
          <Switch id="only-email" checked={onlyEmail} onCheckedChange={setOnlyEmail} />
          Only show jobs with an email address to apply to
        </label>
        <p className="pl-12 text-xs text-muted-foreground">Hides jobs where the advert gives no email (for example, LinkedIn or Indeed jobs). An email the same company gave in another of its adverts counts. Each list shows how many were hidden, with a link to see them.</p>
        <label className="flex items-center gap-3 pl-12 text-sm">
          <Switch id="company-site" checked={companySite} onCheckedChange={setCompanySite} disabled={!onlyEmail} />
          But still show jobs from companies&apos; own career sites
        </label>
        <p className="pl-24 text-xs text-muted-foreground">These have no email because you apply on the company&apos;s site. Each one shows how to apply.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-center">
        <label className="flex items-center gap-3 text-sm">
          <Switch checked={monitoring} onCheckedChange={setMonitoring} />
          Scheduled job monitoring
        </label>
        <div className="flex items-center gap-2 text-sm">
          <Label htmlFor="interval" className="sr-only">Check for new jobs</Label>
          <select
            id="interval"
            disabled={!monitoring}
            value={interval}
            onChange={(e) => setIntervalMinutes(Number(e.target.value) as Interval)}
            className="h-10 rounded-xl border border-input bg-white/80 px-3 text-sm disabled:opacity-50"
          >
            {INTERVALS.map((i) => (
              <option key={i} value={i}>
                {INTERVAL_LABEL[i]}
              </option>
            ))}
          </select>
          <span className="text-xs text-muted-foreground">Jooble and Adzuna searches are spread over the day to stay inside their daily limits.</span>
        </div>
      </div>
      <p className="rounded-2xl bg-[#f7f9fc] p-3 text-sm text-muted-foreground">
        <b className="text-navy-deep">Alerts:</b> strong matches, closing dates, recruiter contacts, search problems and follow-ups appear under the bell at the top of every page, once each. Email alerts are not switched on: they would need a separate email-sending service, and this app never sends anything from your Gmail.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />}Save settings</Button>
        <p className="text-xs text-muted-foreground">Mode: drafts only. Nothing is ever sent automatically.</p>
      </div>
    </form>
  );
}
