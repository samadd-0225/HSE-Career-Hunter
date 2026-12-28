import { ExternalLink } from "lucide-react";
import { OPEN_YOURSELF } from "@/lib/sources/open-yourself";

/** Good job sites that don't allow automatic reading: one-click searches for the owner. */
export function OpenYourselfCard() {
  return (
    <section className="glass space-y-3 p-5 sm:p-6" data-testid="open-yourself-card">
      <h2 className="text-lg">Good sites to open yourself</h2>
      <p className="text-sm text-muted-foreground">These sites have many HSE jobs but don&apos;t let apps read them. Each link opens their HSE jobs directly.</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {OPEN_YOURSELF.map((s) => (
          <li key={s.url} className="rounded-xl border border-border bg-white/70 p-3 text-sm">
            <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-bold text-cyan-ink hover:underline">{s.name}<ExternalLink className="size-3.5" /></a>
            <p className="text-xs text-muted-foreground">{s.country} · {s.why}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
