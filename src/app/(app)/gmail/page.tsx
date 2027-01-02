import Link from "next/link";
import { CheckCircle2, Mail, ShieldCheck, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { DisconnectGmailButton } from "@/components/gmail/disconnect-button";
import { requireUser } from "@/lib/data";
import { gmailDraftsUrl, gmailStatus } from "@/lib/gmail/client";

export const metadata = { title: "Gmail Integration" };

const STATUS_LABEL: Record<string, string> = { created: "Created in Gmail", failed: "Failed", pending: "Creating", deleted: "Replaced" };

export default async function GmailPage({ searchParams }: PageProps<"/gmail">) {
  const { db, user } = await requireUser();
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error.slice(0, 300) : null;
  const justConnected = sp.connected === "1";
  const status = await gmailStatus(db, user.id);
  const { data: drafts } = await db
    .from("email_drafts")
    .select("id, subject, recipient, draft_status, error, created_at, applications(job_id)")
    .order("created_at", { ascending: false })
    .limit(20);
  const email = status.state === "connected" || status.state === "needs_reconnect" ? status.email : null;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Gmail integration" title="Gmail drafts" description="The app creates drafts in your Gmail for you to review and send yourself. It never sends email on its own." />

      {error && <p role="alert" className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"><TriangleAlert className="mt-0.5 size-4 shrink-0" />{error}</p>}
      {justConnected && status.state === "connected" && <p role="status" className="flex items-center gap-2 rounded-2xl border border-teal/40 bg-teal/10 p-4 text-sm text-teal-ink"><CheckCircle2 className="size-4" />Gmail connected{email ? ` as ${email}` : ""}. Open any application in the writer and press Create Gmail draft.</p>}

      <section className="glass flex flex-col gap-4 p-6 sm:flex-row sm:items-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-navy-deep text-yellow"><Mail /></span>
        <div className="flex-1">
          {status.state === "not_configured" && (
            <>
              <p className="font-extrabold text-navy-deep">Status: not set up on the server</p>
              <p className="text-sm text-muted-foreground">Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel (Settings, Environment Variables) and redeploy. The README has the Google Cloud steps.</p>
            </>
          )}
          {status.state === "not_connected" && (
            <>
              <p className="font-extrabold text-navy-deep">Status: not connected</p>
              <p className="text-sm text-muted-foreground">Google will ask you to allow drafts. Choose the Google account you apply from.</p>
            </>
          )}
          {status.state === "connected" && (
            <>
              <p className="font-extrabold text-navy-deep">Status: connected{email ? ` as ${email}` : ""}</p>
              <p className="text-sm text-muted-foreground">Connected on {new Date(status.connectedAt).toLocaleDateString()}. If Google ends the access after 7 days, the Google app is still in Testing: in Google Cloud open Audience, press Publish app, then connect once more here.</p>
            </>
          )}
          {status.state === "needs_reconnect" && (
            <>
              <p className="font-extrabold text-navy-deep">Status: needs reconnecting</p>
              <p className="text-sm text-muted-foreground">{status.error} To stop this happening every 7 days, first open Audience in Google Cloud and press Publish app.</p>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {(status.state === "not_connected" || status.state === "needs_reconnect") && (
            <Button asChild><a href={status.state === "needs_reconnect" && status.readAlerts ? "/api/gmail/connect?alerts=1" : "/api/gmail/connect"}><Mail />{status.state === "needs_reconnect" ? "Connect Gmail again" : "Connect Gmail"}</a></Button>
          )}
          {status.state === "connected" && !status.readAlerts && <Button asChild><a href="/api/gmail/connect?alerts=1"><Mail />Allow job-alert emails</a></Button>}
          {status.state === "connected" && <Button asChild variant="outline"><a href={gmailDraftsUrl(email)} target="_blank" rel="noopener noreferrer">Open Gmail drafts</a></Button>}
          {(status.state === "connected" || status.state === "needs_reconnect") && <DisconnectGmailButton />}
        </div>
      </section>

      <section className="glass space-y-3 p-6">
        <h2 className="text-lg">Drafts created</h2>
        {(drafts ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No drafts yet. Open an application in the <Link className="font-bold text-cyan-ink hover:underline" href="/writer">writer</Link> and press Create Gmail draft.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {(drafts ?? []).map((d) => {
              const jobId = (d.applications as { job_id?: string } | null)?.job_id;
              return (
                <li key={d.id as string} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-navy-deep">{(d.subject as string) || "(no subject)"}</p>
                    <p className="text-xs text-muted-foreground">{d.recipient ? `To ${d.recipient}` : "No recipient"} · {new Date(d.created_at as string).toLocaleString()}{d.error ? ` · ${d.error}` : ""}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold">{STATUS_LABEL[d.draft_status as string] ?? (d.draft_status as string)}</span>
                    {jobId && <Link className="text-xs font-bold text-cyan-ink hover:underline" href={`/writer/${jobId}`}>Open</Link>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="glass space-y-2 p-6 text-sm">
        <h2 className="flex items-center gap-2 text-lg"><ShieldCheck className="size-5 text-teal-ink" />What the app is allowed to do</h2>
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>The <code className="rounded bg-muted px-1">gmail.compose</code> permission for drafts. Google words it as &quot;Manage drafts and send emails&quot;; the app only ever creates drafts and has no send code at all.</li>
          <li>Reading is off unless you press &quot;Allow job-alert emails&quot;. Then it adds <code className="rounded bg-muted px-1">gmail.readonly</code> and searches only for job-alert emails: from LinkedIn, Indeed, Jooble, Bayt, beBee, JobLeads and the other job sites and career sites you signed up to, and emails whose subject says they are job alerts. It never opens other emails{status.state === "connected" ? (status.readAlerts ? " (job alerts: on)." : " (job alerts: off).") : "."}</li>
          <li>One draft per application, with your chosen CV attached and your portfolio link in the body. A second click does not create a duplicate.</li>
          <li>Your Google tokens are encrypted before they are stored, and never shown or logged.</li>
          <li>Without Gmail, every application still has Copy and Download buttons.</li>
        </ul>
      </section>
    </div>
  );
}
