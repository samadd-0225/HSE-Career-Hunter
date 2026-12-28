import Link from "next/link";
import { ExternalLink, MapPin, CalendarDays, Building2, Home, Banknote, Send, FileText, Mail, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ClassificationPill, EligibilityPill, ScoreRing } from "./score";
import { RescoreButton } from "./rescore-button";
import { AppliedToggle } from "./applied-toggle";
import { effectiveScore, type JobWithMatch } from "@/lib/data";
import { formatDate, safeHref } from "@/lib/format";

export function JobCard({ job }: { job: JobWithMatch }) {
  const score = effectiveScore(job.match);
  const href = safeHref(job.job_url);
  return (
    <article className="glass flex flex-col gap-4 p-5 sm:flex-row">
      <ScoreRing score={score} />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <ClassificationPill score={score} />
          <EligibilityPill status={job.match?.eligibility_status} />
          <span className="pill-grey">{job.source_name}</span>
          {job.match?.manual_score != null && <span className="pill-grey">Your score</span>}
          {job.apply_email && <span className="pill-teal inline-flex items-center gap-1" data-testid="email-pill" title={job.apply_route?.kind === "email" && job.apply_route.from === "company" ? "From the same company's other advert" : undefined}><Mail className="size-3" />Email to apply{job.apply_route?.kind === "email" && job.apply_route.from === "company" ? " (company's)" : ""}</span>}
          {!job.apply_email && job.apply_route?.kind === "company_site" && <span className="pill-cyan inline-flex items-center gap-1" data-testid="company-site-pill"><Building2 className="size-3" />Apply on company site</span>}
          {!job.apply_email && job.apply_route?.kind === "job_board" && <span className="pill-yellow inline-flex items-center gap-1" data-testid="job-board-pill"><ExternalLink className="size-3" />No email stated · apply on {job.apply_route.site}</span>}
          {job.region_block && <span className="pill-red inline-flex items-center gap-1" title={job.region_block}><Ban className="size-3" />Not open to you</span>}
        </div>
        <h3 className="text-lg leading-snug">
          <Link href={`/jobs/${job.id}`} className="hover:text-cyan-ink hover:underline">{job.title}</Link>
        </h3>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
          <span className="flex items-center gap-1"><Building2 className="size-3.5" />{job.company ?? "Company not stated"}</span>
          <span className="flex items-center gap-1"><MapPin className="size-3.5" />{job.location ?? job.country ?? "Location not stated"}</span>
          <span className="flex items-center gap-1"><CalendarDays className="size-3.5" />{job.posted_at ? `Posted ${formatDate(job.posted_at)}` : `Added ${formatDate(job.discovered_at)}`}</span>
          {job.salary_text && <span className="flex items-center gap-1"><Banknote className="size-3.5" />{job.salary_text}</span>}
          {job.accommodation && <span className="flex items-center gap-1"><Home className="size-3.5" />Accommodation stated</span>}
          {job.application_method && <span className="flex items-center gap-1"><Send className="size-3.5" />{job.application_method}</span>}
        </div>
        {job.region_block && <p className="text-sm text-red-700">{job.region_block}</p>}
        {job.match?.recommended_action && <p className="text-sm text-ink/80">{job.match.recommended_action}</p>}
      </div>
      <div className="flex shrink-0 flex-row flex-wrap gap-2 sm:w-44 sm:flex-col">
        {href ? (
          <Button asChild size="sm" variant="outline"><a href={href} target="_blank" rel="noopener noreferrer nofollow"><ExternalLink />View job</a></Button>
        ) : (
          <Button size="sm" variant="outline" asChild><Link href={`/jobs/${job.id}`}><ExternalLink />View post text</Link></Button>
        )}
        <RescoreButton jobId={job.id} />
        <Button asChild size="sm"><Link href={`/jobs/${job.id}#application`}><FileText />Prepare application</Link></Button>
        <AppliedToggle jobId={job.id} />
      </div>
    </article>
  );
}
