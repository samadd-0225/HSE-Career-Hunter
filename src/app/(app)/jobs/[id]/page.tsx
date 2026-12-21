import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, ExternalLink, MapPin, Mail, Phone, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ClassificationPill, EligibilityPill, ScoreRing } from "@/components/jobs/score";
import { RescoreButton } from "@/components/jobs/rescore-button";
import { StatusIcon } from "@/components/jobs/linkedin-post-tool";
import { CheckEmployerButton, CopyButton, DeleteJobButton, DownloadEmailButton, FeedbackForm } from "@/components/jobs/job-detail-client";
import { effectiveScore, getProfile, requireUser, type JobRow, type MatchRow } from "@/lib/data";
import { buildApplicationEmail } from "@/lib/application/email";
import { CV_TYPE_LABELS, type CvType } from "@/lib/matching/engine";
import { formatDate, formatDateTime, safeHref } from "@/lib/format";
import { TrackJobButton } from "@/components/applications/tracking-controls";
import { STATUS_LABEL, type AppStatus } from "@/lib/tracking/statuses";
import { applyRoute, companyEmails, companyKey } from "@/lib/jobs/apply";
import { HowToApply } from "@/components/jobs/how-to-apply";

export const metadata = { title: "Job" };

function Fact({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-sm font-semibold text-navy-deep">{value || <span className="font-normal text-muted-foreground">Not stated</span>}</dd>
    </div>
  );
}

export default async function JobPage({ params }: PageProps<"/jobs/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { db } = await requireUser();
  const [{ data: job }, { data: match }, { data: contacts }, profile, { data: application }] = await Promise.all([
    db.from("jobs").select("*").eq("id", id).maybeSingle<JobRow>(),
    db.from("job_matches").select("*").eq("job_id", id).maybeSingle<MatchRow>(),
    db.from("recruiter_contacts").select("*").eq("job_id", id),
    getProfile(),
    db.from("applications").select("id, status").eq("job_id", id).maybeSingle<{ id: string; status: string }>(),
  ]);
  if (!job) notFound();
  // Other adverts from the same company, for an email it gave there.
  const firstWord = (job.company ?? "").split(/\s+/).find((w) => w.replace(/[^a-z0-9]/gi, "").length >= 3)?.replace(/[%_\\]/g, "");
  const { data: sameCompany } = companyKey(job.company) && firstWord
    ? await db.from("jobs").select("id, company, description, application_email, source_kind, source_name, job_url").ilike("company", `%${firstWord}%`).limit(300)
    : { data: [] };
  const route = applyRoute(job, ((contacts ?? []) as { email: string | null }[]).map((c) => c.email).filter((e): e is string => !!e), companyEmails((sameCompany ?? []) as never));
  const score = effectiveScore(match ?? null);
  const href = safeHref(job.job_url);
  const email = match
    ? buildApplicationEmail(profile, { title: job.title, company: job.company, location: job.location, source: job.source_name }, { matchedSkills: match.matched_skills, suggestedCv: (match.suggested_cv_type as CvType) ?? "hse_engineer" }, contacts?.[0]?.recruiter_name)
    : null;

  return (
    <div className="space-y-6">
      <Link href="/matches" className="inline-flex items-center gap-1 text-sm font-bold text-cyan-ink hover:underline"><ArrowLeft className="size-4" />Back to matches</Link>

      <section className="glass flex flex-col gap-5 p-6 md:flex-row md:items-center">
        <ScoreRing score={score} size={96} />
        <div className="flex-1 space-y-2">
          <div className="flex flex-wrap gap-2">
            <ClassificationPill score={score} />
            <EligibilityPill status={match?.eligibility_status} />
            <span className="pill-grey">{job.source_name}</span>
            {match?.manual_score != null && <span className="pill-yellow !px-2.5 !py-0.5 !text-[11px]">Your score (calculated {match.score}%)</span>}
          </div>
          <h1 className="title-gradient text-3xl">{job.title}</h1>
          <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
            <span className="flex items-center gap-1"><Building2 className="size-4" />{job.company ?? "Company not stated"}</span>
            <span className="flex items-center gap-1"><MapPin className="size-4" />{job.location ?? job.country ?? "Location not stated"}</span>
            <span>Added {formatDate(job.discovered_at)}</span>
          </p>
          {match?.recommended_action && <p className="font-semibold text-navy-deep">{match.recommended_action}</p>}
          {Array.isArray(job.sources) && job.sources.length > 1 && (
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              Also found on:
              {(job.sources as { source_name: string; job_url: string | null }[]).slice(1).map((s, i) => {
                const u = safeHref(s.job_url);
                return u ? (
                  <a key={i} href={u} target="_blank" rel="noopener noreferrer nofollow" className="pill-grey hover:underline">{s.source_name}</a>
                ) : (
                  <span key={i} className="pill-grey">{s.source_name}</span>
                );
              })}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2 md:flex-col">
          {href && <Button asChild variant="outline"><a href={href} target="_blank" rel="noopener noreferrer nofollow"><ExternalLink />{job.source_kind === "manual_post" ? "Open original post" : "Open job advert"}</a></Button>}
          <RescoreButton jobId={job.id} label="Re-analyse" size="default" />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        <div className="space-y-6">
          {match ? (
            <section className="glass space-y-5 p-6">
              <h2 className="text-xl">Why this score</h2>
              <p className="text-sm text-muted-foreground">{match.explanation}</p>
              <ul className="space-y-3">
                {match.scoring_breakdown.map((b) => (
                  <li key={b.key}>
                    <div className="flex justify-between text-sm font-bold"><span>{b.label}</span><span>{b.points}/{b.max}</span></div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-grey"><div className="h-full rounded-full bg-gradient-to-r from-yellow to-cyan" style={{ width: `${(100 * b.points) / b.max}%` }} /></div>
                    <p className="mt-1 text-xs text-muted-foreground">{b.reasons.join(" ")}</p>
                  </li>
                ))}
              </ul>
              <div>
                <h3 className="mb-2 text-base">Mandatory requirements</h3>
                {match.mandatory_requirements.length === 0 ? <p className="text-sm text-muted-foreground">None found in the advert.</p> : (
                  <ul className="space-y-2">
                    {match.mandatory_requirements.map((r, i) => (
                      <li key={i} className="flex gap-2 text-sm"><StatusIcon status={r.status} /><span><b>{r.requirement}.</b> <span className="text-muted-foreground">{r.detail}</span>{r.evidence && <span className="mt-0.5 block text-xs italic text-muted-foreground">“{r.evidence}”</span>}</span></li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div><h3 className="mb-2 text-base">Skills matched</h3><div className="flex flex-wrap gap-1.5">{match.matched_skills.length ? match.matched_skills.map((s) => <span key={s} className="pill-teal">{s}</span>) : <span className="text-sm text-muted-foreground">None</span>}</div></div>
                <div><h3 className="mb-2 text-base">Missing</h3><div className="flex flex-wrap gap-1.5">{match.missing_skills.length ? match.missing_skills.map((s) => <span key={s} className="pill-grey">{s}</span>) : <span className="text-sm text-muted-foreground">Nothing missing</span>}</div></div>
              </div>
              <p className="text-xs text-muted-foreground">Scoring {match.scoring_version}, last run {formatDateTime(match.updated_at)}.</p>
            </section>
          ) : (
            <section className="glass p-6 text-sm text-muted-foreground">Not scored yet. Use Re-analyse.</section>
          )}

          <section id="application" className="glass scroll-mt-24 space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl">Application email</h2>
              {email && (
                <div className="flex flex-wrap gap-2">
                  <CopyButton text={email.subject} label="Copy subject" what="Subject" />
                  <CopyButton text={email.body} label="Copy email" what="Email" />
                  <DownloadEmailButton subject={email.subject} body={email.body} fileName={`application-${job.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.txt`} />
                </div>
              )}
            </div>
            {email ? (
              <>
                {email.warnings.map((w) => <p key={w} className="text-xs font-semibold text-yellow-ink">{w}</p>)}
                <p className="text-sm"><span className="text-muted-foreground">To:</span> {job.application_email ?? <span className="text-muted-foreground">No email address in the advert</span>}</p>
                <p className="text-sm"><span className="text-muted-foreground">Subject:</span> {email.subject}</p>
                <p className="text-sm"><span className="text-muted-foreground">Attach:</span> {CV_TYPE_LABELS[(match?.suggested_cv_type as CvType) ?? "hse_engineer"]} (<Link className="font-bold text-cyan-ink" href="/profile#cvs">manage CVs</Link>)</p>
                <pre className="whitespace-pre-wrap rounded-2xl bg-[#f7f9fc] p-4 font-sans text-sm">{email.body}</pre>
              </>
            ) : <p className="text-sm text-muted-foreground">Score the job first.</p>}
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
              <Button asChild><Link href={`/writer/${job.id}`}>Write the full application</Link></Button>
              {application ? (
                <Button asChild variant="outline"><Link href={`/applications/${application.id}`}>Tracker: {STATUS_LABEL[application.status as AppStatus]}</Link></Button>
              ) : (
                <TrackJobButton jobId={job.id} />
              )}
              <p className="text-xs text-muted-foreground">Cover letter, LinkedIn message, CV choice and a one-click Gmail draft. Nothing is ever sent automatically.</p>
            </div>
          </section>

          <section className="glass space-y-3 p-6">
            <h2 className="text-xl">{job.source_kind === "manual_post" ? "Post text" : "Description"}</h2>
            <p className="text-xs text-muted-foreground">Shown as plain text. Links and instructions inside it are not followed.</p>
            <pre className="max-h-[520px] overflow-auto whitespace-pre-wrap rounded-2xl bg-[#f7f9fc] p-4 font-sans text-sm">{job.description ?? "No description."}</pre>
          </section>
        </div>

        <div className="space-y-6">
          <section className="glass space-y-4 p-6">
            <h2 className="text-lg">Vacancy details</h2>
            <dl className="grid grid-cols-2 gap-4">
              <Fact label="Country" value={job.country} />
              <Fact label="City" value={job.city} />
              <Fact label="Work type" value={job.work_arrangement} />
              <Fact label="Employment" value={job.employment_type?.replace("_", " ")} />
              <Fact label="Salary" value={job.salary_text} />
              <Fact label="Experience" value={job.required_experience} />
              <Fact label="Accommodation" value={job.accommodation} />
              <Fact label="Rotation" value={job.rotation} />
              <Fact label="Visa" value={job.visa_sponsorship} />
              <Fact label="Relocation" value={job.relocation} />
              <Fact label="How to apply" value={job.application_method} />
              <Fact label="Posted" value={job.posted_at ? formatDate(job.posted_at) : null} />
            </dl>
          </section>

          <HowToApply route={route} jobId={job.id} />

          <section className="glass space-y-3 p-6">
            <h2 className="text-lg">Recruiter contact</h2>
            {(contacts ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">Recruiter contact not publicly available.</p>
            ) : (
              (contacts ?? []).map((c) => (
                <div key={c.id} className="space-y-1.5 rounded-xl border border-border p-3 text-sm">
                  {c.recruiter_name && <p className="flex items-center gap-2 font-bold"><UserRound className="size-4" />{c.recruiter_name}{c.designation ? <span className="font-normal text-muted-foreground">· {c.designation}</span> : null}</p>}
                  {!c.recruiter_name && c.contact_kind === "employer_recruitment" && <p className="flex items-center gap-2 font-bold"><Building2 className="size-4" />Employer recruitment contact</p>}
                  {c.email && <p className="flex flex-wrap items-center gap-2"><Mail className="size-4" />{c.email} <CopyButton text={c.email} label="Copy" what="Email" /></p>}
                  {c.phone && <p className="flex flex-wrap items-center gap-2"><Phone className="size-4" />{c.phone} <CopyButton text={c.phone} label="Copy" what="Phone number" /></p>}
                  {safeHref(c.profile_url) && <a className="flex items-center gap-2 font-bold text-cyan-ink hover:underline" href={safeHref(c.profile_url)!} target="_blank" rel="noopener noreferrer nofollow"><ExternalLink className="size-4" />Open profile</a>}
                  <p className="text-xs text-muted-foreground">
                    Source: {safeHref(c.source_url) ? <a className="underline" href={safeHref(c.source_url)!} target="_blank" rel="noopener noreferrer nofollow">{c.source_description}</a> : c.source_description}
                    {c.verification_status === "from_job_advert" ? " (taken from the advert, not independently verified)" : c.verification_status === "verified" && c.verified_at ? ` · verified ${formatDate(c.verified_at)}` : ""}
                  </p>
                </div>
              ))
            )}
            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              {safeHref(job.employer_careers_url) && (
                <Button asChild size="sm" variant="outline"><a href={safeHref(job.employer_careers_url)!} target="_blank" rel="noopener noreferrer nofollow"><Building2 />Open employer careers page</a></Button>
              )}
              {job.employer_careers_url && <CheckEmployerButton jobId={job.id} />}
            </div>
          </section>

          {match && (
            <section className="glass space-y-3 p-6">
              <h2 className="text-lg">Correct the score</h2>
              <p className="text-sm text-muted-foreground">If the score is wrong, set your own. Your score is used for ranking and the {"70%"} filter.</p>
              <FeedbackForm jobId={job.id} manualScore={match.manual_score} feedback={match.feedback} />
            </section>
          )}
          <DeleteJobButton jobId={job.id} />
        </div>
      </div>
    </div>
  );
}
