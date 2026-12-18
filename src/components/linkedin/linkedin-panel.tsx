import { BriefcaseBusiness, ExternalLink, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GmailStatus } from "@/lib/gmail/client";
import { linkedInSearchLinks } from "@/lib/linkedin/search-links";

/**
 * LinkedIn, the lawful automatic way: LinkedIn emails the user their job
 * alerts, and the app reads those emails (read-only Gmail permission).
 * The app never opens, scrapes or logs in to linkedin.com.
 */
export function LinkedInPanel({ gmail, keywords, countries }: { gmail: GmailStatus; keywords: string[]; countries: string[] }) {
  const on = gmail.state === "connected" && gmail.readAlerts;
  const links = linkedInSearchLinks(keywords, countries);
  return (
    <section className="glass space-y-4 p-5 sm:p-6" data-testid="linkedin-panel">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-lg"><BriefcaseBusiness className="size-5 text-cyan-ink" />LinkedIn jobs, automatically</h2>
          <p className="text-sm text-muted-foreground">
            LinkedIn doesn&apos;t allow apps to read its site, so the app reads the LinkedIn job-alert emails LinkedIn sends to your Gmail and adds those jobs here every 30 minutes.
          </p>
        </div>
        {on ? (
          <span className="pill-teal shrink-0" data-testid="linkedin-alerts-on">On: reading LinkedIn alerts</span>
        ) : gmail.state === "not_configured" ? (
          <span className="pill-grey shrink-0">Gmail not set up on the server</span>
        ) : (
          <Button asChild className="shrink-0"><a href="/api/gmail/connect?alerts=1" data-testid="allow-linkedin-alerts"><Mail />Allow LinkedIn job alerts</a></Button>
        )}
      </div>
      {!on && gmail.state !== "not_configured" && (
        <p className="text-xs text-muted-foreground">
          Google will ask you to allow &quot;Read your email messages&quot;. The app only searches for emails from LinkedIn&apos;s job-alert address, and still can&apos;t send anything.
        </p>
      )}
      <details className="rounded-2xl border border-border bg-white/60 p-4 text-sm">
        <summary className="cursor-pointer font-bold text-navy-deep">How to turn on LinkedIn job alerts (2 minutes, once)</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>Open one of the searches below (signed in to LinkedIn).</li>
          <li>Turn on the <b>Set alert</b> switch at the top of the results.</li>
          <li>Choose <b>Daily</b> and <b>Email and notification</b>. Make sure your LinkedIn email is this Gmail address.</li>
          <li>Repeat for 2 or 3 searches. New alert emails show up here by themselves.</li>
        </ol>
      </details>
      {links.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-bold text-navy-deep">Your LinkedIn searches (past week, newest first)</p>
          <ul className="flex flex-wrap gap-2" data-testid="linkedin-search-links">
            {links.map((l) => (
              <li key={l.url}>
                <a className="inline-flex items-center gap-1 rounded-full border border-cyan/40 bg-cyan/10 px-3 py-1 text-xs font-bold text-cyan-ink hover:bg-cyan/20" href={l.url} target="_blank" rel="noopener noreferrer">
                  {l.label}<ExternalLink className="size-3" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
