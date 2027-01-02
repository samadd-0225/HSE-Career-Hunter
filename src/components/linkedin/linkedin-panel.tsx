import { BriefcaseBusiness, ExternalLink, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GmailStatus } from "@/lib/gmail/client";
import { linkedInSearchLinks } from "@/lib/linkedin/search-links";

/**
 * LinkedIn and other job sites, the lawful automatic way: the sites email the
 * user their job alerts, and the app reads those emails (read-only Gmail
 * permission). The app never opens, scrapes or logs in to any of these sites.
 */
const BOARD_SETUP: { name: string; url: string; how: string }[] = [
  { name: "Indeed Pakistan", url: "https://pk.indeed.com", how: "Search, then turn on email job alerts for that search." },
  { name: "Indeed UAE", url: "https://ae.indeed.com", how: "Same as above, for UAE." },
  { name: "Indeed Saudi Arabia", url: "https://sa.indeed.com", how: "Same as above, for Saudi Arabia." },
  { name: "GulfTalent", url: "https://www.gulftalent.com", how: "Sign in, search, then create a job alert." },
  { name: "Bayt", url: "https://www.bayt.com", how: "Sign in, search, then create a job alert." },
  { name: "NaukriGulf", url: "https://www.naukrigulf.com", how: "Sign in, search, then create a job alert." },
  { name: "Rozee.pk", url: "https://www.rozee.pk", how: "Sign in, search, then create a job alert." },
  { name: "Jooble", url: "https://pk.jooble.org", how: "Search, then enter this Gmail address to get new jobs by email. Jooble has a site for each country." },
  { name: "JobStreet", url: "https://www.jobstreet.com", how: "For Indonesia, Malaysia and Singapore: sign in, search, then save the search with email alerts." },
  { name: "SEEK", url: "https://www.seek.com.au", how: "For Australia: sign in, search, then save the search with email alerts." },
  { name: "GulfJobs", url: "https://www.gulfjobs.com", how: "Sign up, then click the link in their \"User Verification\" email, or no alerts are sent." },
  { name: "RigJobsDirect", url: "https://rigjobsdirect.com/subscribe", how: "Enter this Gmail address to get its job alerts (the app also reads its public job feed)." },
];

export function LinkedInPanel({ gmail, keywords, countries }: { gmail: GmailStatus; keywords: string[]; countries: string[] }) {
  const on = gmail.state === "connected" && gmail.readAlerts;
  const links = linkedInSearchLinks(keywords, countries);
  return (
    <section className="glass space-y-4 p-5 sm:p-6" data-testid="linkedin-panel">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-lg"><BriefcaseBusiness className="size-5 text-cyan-ink" />LinkedIn and job-site jobs, automatically</h2>
          <p className="text-sm text-muted-foreground">
            Many job sites don&apos;t allow apps to read their pages, so the app reads the job-alert emails they send to your Gmail (LinkedIn, Indeed, Jooble, Bayt, GulfTalent, NaukriGulf, beBee, JobLeads, Mustakbil, company career sites and more) and adds the HSE jobs here every 30 minutes.
          </p>
        </div>
        {on ? (
          <span className="pill-teal shrink-0" data-testid="linkedin-alerts-on">On: reading job-alert emails</span>
        ) : gmail.state === "not_configured" ? (
          <span className="pill-grey shrink-0">Gmail not set up on the server</span>
        ) : (
          <Button asChild className="shrink-0"><a href="/api/gmail/connect?alerts=1" data-testid="allow-linkedin-alerts"><Mail />Allow job-alert emails</a></Button>
        )}
      </div>
      {!on && gmail.state !== "not_configured" && (
        <p className="text-xs text-muted-foreground">
          Google will ask you to allow &quot;Read your email messages&quot;. The app only searches for job-alert emails, and still can&apos;t send anything.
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
      <details className="rounded-2xl border border-border bg-white/60 p-4 text-sm" data-testid="board-alert-steps">
        <summary className="cursor-pointer font-bold text-navy-deep">How to turn on alerts from other job sites (once per site)</summary>
        <p className="mt-2 text-muted-foreground">Use this Gmail address on each site, search for your job title (for example &quot;HSE Officer&quot;), and choose daily emails.</p>
        <ul className="mt-2 space-y-1">
          {BOARD_SETUP.map((b) => (
            <li key={b.url}>
              <a className="font-bold text-cyan-ink hover:underline" href={b.url} target="_blank" rel="noopener noreferrer">{b.name}</a>
              <span className="text-muted-foreground">: {b.how}</span>
            </li>
          ))}
        </ul>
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
