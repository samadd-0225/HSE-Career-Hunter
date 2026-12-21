import Link from "next/link";
import { Building2, ExternalLink, Mail, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { applySteps, type ApplyRoute } from "@/lib/jobs/apply";
import { safeHref } from "@/lib/format";
import { CopyButton } from "./job-detail-client";

/** The apply route for one job, with plain steps. */
export function HowToApply({ route, jobId }: { route: ApplyRoute; jobId: string }) {
  const steps = applySteps(route);
  const open = route.kind !== "unknown" ? safeHref(route.url) : null;
  return (
    <section className="glass space-y-3 p-6" data-testid="how-to-apply">
      <h2 className="flex items-center gap-2 text-lg"><Send className="size-5 text-cyan-ink" />How to apply</h2>
      {route.kind === "email" && (
        <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-navy-deep">
          <Mail className="size-4" />{route.email} <CopyButton text={route.email} label="Copy" what="Email" />
          {route.from === "company" && <span className="pill-yellow !px-2.5 !py-0.5 !text-[11px]">From the company&apos;s other advert</span>}
        </p>
      )}
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        {steps.map((s) => <li key={s}>{s}</li>)}
      </ol>
      <div className="flex flex-wrap gap-2">
        {route.kind === "email" && <Button asChild size="sm"><Link href={`/writer/${jobId}`}><Mail />Write application</Link></Button>}
        {route.kind === "email" && route.from === "company" && route.companyJobId && <Button asChild size="sm" variant="outline"><Link href={`/jobs/${route.companyJobId}`}>See that advert</Link></Button>}
        {route.kind === "company_site" && open && <Button asChild size="sm"><a href={open} target="_blank" rel="noopener noreferrer nofollow"><Building2 />Apply on company site</a></Button>}
        {route.kind === "job_board" && open && <Button asChild size="sm"><a href={open} target="_blank" rel="noopener noreferrer nofollow"><ExternalLink />Open on {route.site}</a></Button>}
        {route.kind !== "email" && <Button asChild size="sm" variant="outline"><Link href={`/writer/${jobId}`}>Get CV and cover letter text</Link></Button>}
      </div>
    </section>
  );
}
