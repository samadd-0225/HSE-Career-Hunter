import type { CountryCoverage } from "@/lib/sources/coverage";

const LABEL = { good: "Searched", limited: "Only a few company boards", none: "Not searched" } as const;
const PILL = { good: "pill-teal", limited: "pill-yellow", none: "pill-red" } as const;

/** Per-country view of what the app actually searches. */
export function CoverageCard({ rows, linkedInOn }: { rows: CountryCoverage[]; linkedInOn: boolean }) {
  const gaps = rows.filter((r) => r.level !== "good" && r.joobleSite);
  return (
    <section className="glass space-y-3 p-5 sm:p-6" data-testid="coverage-card">
      <h2 className="text-lg">What is searched in each of your countries</h2>
      <ul className="divide-y divide-border text-sm">
        {rows.map((r) => (
          <li key={r.country} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="font-bold text-navy-deep">{r.country}</span>
            <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {r.searches.length > 0 && <span>{r.searches.join(", ")}</span>}
              {r.boards.length > 0 && <span>{r.boards.join(", ")}</span>}
              <span className={PILL[r.level]}>{LABEL[r.level]}</span>
            </span>
          </li>
        ))}
      </ul>
      {linkedInOn && <p className="text-xs text-muted-foreground">Job-alert emails (LinkedIn, Indeed, Jooble, Bayt and the other sites you signed up to) add jobs from every country you set alerts for.</p>}
      {gaps.length > 0 && (
        <p className="rounded-2xl border border-yellow/50 bg-yellow/10 p-3 text-sm text-navy-deep" data-testid="coverage-gap">
          To search {gaps.map((g) => g.country).join(", ")} fully, get a free Jooble key from that country&apos;s Jooble site, where Jooble has one ({gaps.map((g) => g.joobleSite).join(", ")}; each site gives its own key at /api/about), and add it in Vercel as JOOBLE_API_KEYS. The app adds those searches by itself.
        </p>
      )}
    </section>
  );
}
