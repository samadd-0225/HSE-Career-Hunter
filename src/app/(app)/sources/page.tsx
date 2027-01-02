import { PageHeader } from "@/components/shared/page-header";
import { IntegrationList } from "@/components/shared/integration-list";
import { AddSourceForm, KeywordActions, KeywordForm, RunSearchPanel, SourceActions } from "@/components/sources/source-tools";
import { getPreferences, requireUser } from "@/lib/data";
import { integrationStatuses } from "@/lib/env";
import { applyLiveStatus, type LiveRunRow, type LiveSourceRow } from "@/lib/integration-live";
import { formatDateTime, safeHref } from "@/lib/format";
import { AUTO_KEYWORD_SET_NAME } from "@/lib/autopilot/plan";
import { ADZUNA_COUNTRIES, ADZUNA_DAILY_LIMIT } from "@/lib/sources/providers/adzuna";
import { JOOBLE_DAILY_LIMIT, joobleRegions } from "@/lib/sources/providers/jooble";
import { LinkedInPanel } from "@/components/linkedin/linkedin-panel";
import { CoverageCard } from "@/components/sources/coverage-card";
import { OpenYourselfCard } from "@/components/sources/open-yourself-card";
import { CompaniesCard } from "@/components/sources/companies-card";
import { STARTER_COMPANIES } from "@/lib/sources/starter-companies";
import { countryCoverage } from "@/lib/sources/coverage";
import { gmailStatus } from "@/lib/gmail/client";

export const metadata = { title: "Job Sources" };

const TYPE_LABEL: Record<string, string> = {
  api: "API",
  ats: "Company job board",
  rss: "Feed",
  career_page: "Company career site",
  manual: "Pasted posts",
  saved_search: "Saved link · not directly integrated",
};

export default async function SourcesPage() {
  const { db, user } = await requireUser();
  const prefs = await getPreferences();
  const gmail = await gmailStatus(db, user.id);
  const today = new Date().toISOString().slice(0, 10);
  const [{ data: sources, error }, { data: keywordSets, error: kErr }, { data: usage }, { data: runs }] = await Promise.all([
    db.from("job_sources").select("*").order("created_at"),
    db.from("search_queries").select("*").order("created_at"),
    db.from("provider_usage").select("bucket, requests").eq("usage_date", today),
    db.from("monitoring_runs").select("trigger, status, started_at").order("started_at", { ascending: false }).limit(10),
  ]);
  if (error) throw new Error(error.message);
  if (kErr) throw new Error(kErr.message);
  const items = applyLiveStatus(integrationStatuses(), (sources ?? []) as LiveSourceRow[], (runs ?? []) as LiveRunRow[]).filter((i) => !["database", "auth", "storage", "gmail", "anthropic", "scheduler"].includes(i.key));
  const regions = joobleRegions();
  const usageRows = (usage ?? []).map((u) => ({
    bucket: u.bucket as string,
    requests: u.requests as number,
    limit: String(u.bucket).startsWith("jooble") ? JOOBLE_DAILY_LIMIT : ADZUNA_DAILY_LIMIT,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Job sources"
        title="Where jobs come from"
        description={`Nothing to set up: the app built these sources and search titles from your CV and searches them every 30 minutes, keeping only jobs posted in the last ${prefs.max_job_age_days} days. Each source runs on its own, so one failing source never stops the others.`}
      />

      <section className="glass space-y-3 p-5 sm:p-6">
        <h2 className="text-lg">Search now</h2>
        <p className="text-sm text-muted-foreground">
          Searches every source that is turned on, using your keywords. Jooble and Adzuna requests count against daily limits, so a few keywords are searched per run and the rest in the next runs.
        </p>
        <RunSearchPanel minimumScore={prefs.minimum_match_score} />
        {usageRows.length > 0 && (
          <p className="text-xs text-muted-foreground">
            API requests today (UTC): {usageRows.map((u) => `${u.bucket.replace(":", " ").toUpperCase()} ${u.requests}/${u.limit}`).join(" · ")}
          </p>
        )}
      </section>

      <CoverageCard rows={countryCoverage(prefs.preferred_countries.filter((c) => !prefs.excluded_countries.includes(c)).slice(0, 14), (sources ?? []) as never)} linkedInOn={gmail.state === "connected" && gmail.readAlerts} />

      <CompaniesCard starterCount={STARTER_COMPANIES.length} companySources={(sources ?? []).filter((s) => s.source_type === "ats" || s.source_type === "career_page").length} />

      <OpenYourselfCard />

      <LinkedInPanel
        gmail={gmail}
        keywords={(keywordSets ?? []).filter((k) => k.enabled !== false).flatMap((k) => (k.keywords as string[]) ?? [])}
        countries={prefs.preferred_countries}
      />

      <section className="glass p-5 sm:p-6">
        <h2 className="mb-3 text-lg">Your sources</h2>
        {(sources ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No sources yet. Upload your CV on My CV &amp; Profile and the app adds them by itself.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {(sources ?? []).map((s) => {
              const cfg = (s.configuration ?? {}) as Record<string, unknown>;
              const link = typeof cfg.url === "string" ? safeHref(cfg.url) : null;
              const isLink = s.provider_name === "saved_search";
              return (
                <li key={s.id} className="flex flex-col gap-2 py-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-0.5">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-navy-deep">{s.display_name}</span>
                      <span className={isLink ? "pill-yellow" : "pill-grey"}>{TYPE_LABEL[s.source_type] ?? s.source_type}</span>
                      {!s.enabled && <span className="pill-grey">Paused</span>}
                    </p>
                    {s.provider_name !== "linkedin_post" && !isLink && (
                      <p className="text-muted-foreground">
                        Last success {formatDateTime(s.last_success_at)}
                        {s.last_checked_at ? ` · last checked ${formatDateTime(s.last_checked_at)}` : ""}
                      </p>
                    )}
                    {isLink && link && <p className="truncate text-muted-foreground">{link}</p>}
                    {s.last_error && <p className="text-red-700">Last error: {s.last_error}</p>}
                  </div>
                  {s.provider_name !== "linkedin_post" && <SourceActions id={s.id} enabled={s.enabled} link={link} isLink={isLink} />}
                </li>
              );
            })}
          </ul>
        )}
      </section>


      <section className="glass space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="text-lg">Search titles</h2>
          <p className="text-sm text-muted-foreground">
            Jooble and Adzuna search these titles. Company boards, feeds and career pages return every vacancy, and the app keeps the ones that match a keyword or have an HSE title.
          </p>
        </div>
        {(keywordSets ?? []).length > 0 && (
          <ul className="divide-y divide-border rounded-xl border border-border bg-white/70 text-sm">
            {(keywordSets ?? []).map((k) => (
              <li key={k.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p className="font-bold text-navy-deep">
                    {k.name || "Keywords"} {k.name === AUTO_KEYWORD_SET_NAME && <span className="pill-teal ml-1">Automatic · updates when your CV changes</span>} {!k.enabled && <span className="pill-grey ml-1">Paused</span>}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(k.keywords as string[]).map((w) => (
                      <span key={w} className="pill-cyan">
                        {w}
                      </span>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {(k.countries as string[]).length ? `Countries: ${(k.countries as string[]).join(", ")}` : "All countries"}
                    {(k.excluded_keywords as string[]).length ? ` · Excludes: ${(k.excluded_keywords as string[]).join(", ")}` : ""}
                  </p>
                </div>
                <KeywordActions id={k.id} enabled={k.enabled} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="glass p-5 sm:p-6" data-testid="advanced-sources">
        <summary className="cursor-pointer text-lg font-extrabold text-navy-deep">Advanced: add your own sources or titles (optional, not needed)</summary>
        <p className="mt-2 text-sm text-muted-foreground">Everything above runs by itself. Use this only if you know a company job board or feed you want added.</p>
        <div className="mt-4 space-y-6">
          <AddSourceForm joobleRegions={regions} adzunaCountries={ADZUNA_COUNTRIES} />
          <KeywordForm countries={prefs.preferred_countries} />
        </div>
      </details>

      <section className="glass p-5 sm:p-6">
        <h2 className="mb-2 text-lg">Integrations</h2>
        <IntegrationList items={items} />
      </section>
    </div>
  );
}
