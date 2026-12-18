"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getPreferences, getProfile, requireUser } from "@/lib/data";
import { parseLinkedInPost, type ParsedLinkedInPost } from "@/lib/linkedin/parse-post";
import { scoreJob, type MatchResult } from "@/lib/matching/engine";
import { toCandidate } from "@/lib/profile";
import { contentFingerprint } from "@/lib/jobs/fingerprint";
import { buildApplicationEmail, type EmailDraft } from "@/lib/application/email";
import type { ActionResult } from "./profile";

const LINKEDIN_SOURCE = { provider_name: "linkedin_post", display_name: "LinkedIn post (pasted)", source_type: "manual" } as const;

export interface AnalysedRole {
  title: string;
  hseRelevant: boolean;
  match: MatchResult;
  email: EmailDraft;
  duplicateJobId: string | null;
}

export type AnalyseResult =
  | { ok: true; post: ParsedLinkedInPost; roles: AnalysedRole[]; minimumScore: number }
  | { ok: false; error: string };

const postSchema = z.object({
  text: z.string().trim().min(40, "Paste the full post text (at least a couple of sentences).").max(20000, "That post is too long (20,000 characters max)."),
  url: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .refine((v) => !v || /^https?:\/\//i.test(v), "The link must start with https://"),
  manualTitle: z.string().trim().max(120).optional(),
});

function hashFor(title: string, text: string) {
  return contentFingerprint(["linkedin_post", title, text]);
}

/** Parses and scores a pasted LinkedIn post. Saves nothing. */
export async function analyseLinkedInPost(input: z.input<typeof postSchema>): Promise<AnalyseResult> {
  const parsed = postSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { supabase } = await requireUser();
  const [profile, prefs] = await Promise.all([getProfile(), getPreferences()]);
  const post = parseLinkedInPost(parsed.data.text, parsed.data.url || null);

  let roles = post.roles;
  if (parsed.data.manualTitle) roles = [{ title: parsed.data.manualTitle, hseRelevant: true }];
  if (roles.length === 0) {
    return { ok: false, error: "No job title found in this post. Type the job title in the box above and analyse again." };
  }

  const candidate = toCandidate(profile, prefs);
  const hashes = roles.map((r) => hashFor(r.title, post.cleanedText));
  const { data: existing } = await supabase.from("jobs").select("id, content_hash").in("content_hash", hashes);

  const analysed = roles.map((r, i) => {
    const match = scoreJob(
      { title: r.title, description: post.cleanedText, company: post.company, country: post.country, workArrangement: post.workArrangement, visaSponsorship: post.visaSponsorship },
      candidate,
    );
    const email = buildApplicationEmail(profile, { title: r.title, company: post.company, location: post.location, source: "LinkedIn post" }, match);
    return { title: r.title, hseRelevant: r.hseRelevant, match, email, duplicateJobId: existing?.find((e) => e.content_hash === hashes[i])?.id ?? null };
  });
  analysed.sort((a, b) => b.match.score - a.match.score);
  return { ok: true, post, roles: analysed, minimumScore: prefs.minimum_match_score };
}

const saveSchema = postSchema.extend({
  title: z.string().trim().min(2).max(120),
  posterName: z.string().trim().max(120).optional(),
  posterProfileUrl: z
    .string()
    .trim()
    .max(500)
    .optional()
    .refine((v) => !v || /^https:\/\/[^\s]+$/i.test(v), "Poster profile link must start with https://"),
});

async function ensureLinkedInSource(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], userId: string) {
  const { data } = await supabase.from("job_sources").select("id").eq("user_id", userId).eq("provider_name", LINKEDIN_SOURCE.provider_name).maybeSingle();
  if (data) return data.id as string;
  const { data: created, error } = await supabase
    .from("job_sources")
    .insert({ user_id: userId, ...LINKEDIN_SOURCE, configuration: { note: "Vacancies pasted from LinkedIn posts. LinkedIn is not scraped." } })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return created.id as string;
}

/** Saves one role from a pasted post as a job, with its match and any contact details in the post. */
export async function saveLinkedInJob(input: z.input<typeof saveSchema>): Promise<ActionResult & { jobId?: string }> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { supabase, user } = await requireUser();
  const [profile, prefs] = await Promise.all([getProfile(), getPreferences()]);
  const post = parseLinkedInPost(parsed.data.text, parsed.data.url || null);
  const title = parsed.data.title;
  const hash = hashFor(title, post.cleanedText);

  const { data: dup } = await supabase.from("jobs").select("id").eq("content_hash", hash).maybeSingle();
  if (dup) return { ok: true, jobId: dup.id, message: "Already saved. Opening the existing job." };

  if (post.postUrl) {
    const { data: urlDup } = await supabase.from("jobs").select("id, title").eq("job_url", post.postUrl).ilike("title", title.replace(/[%_\\]/g, (m) => `\\${m}`)).limit(1).maybeSingle();
    // Several roles can share one post URL; only treat it as a duplicate when the title matches.
    if (urlDup) return { ok: true, jobId: urlDup.id, message: "Already saved from this post." };
  }

  const sourceId = await ensureLinkedInSource(supabase, user.id);
  const match = scoreJob(
    { title, description: post.cleanedText, company: post.company, country: post.country, workArrangement: post.workArrangement, visaSponsorship: post.visaSponsorship },
    toCandidate(profile, prefs),
  );
  const req = match.requirements;

  const { data: job, error } = await supabase
    .from("jobs")
    .insert({
      user_id: user.id,
      source_id: sourceId,
      source_name: "LinkedIn post",
      source_kind: "manual_post",
      title,
      company: post.company,
      description: post.cleanedText,
      location: post.location,
      country: post.country,
      city: post.city,
      job_url: post.postUrl,
      // One post can hold several roles, so posts are de-duplicated by text fingerprint + title, not URL.
      canonical_url: null,
      employment_type: post.employmentType,
      salary_text: post.salaryText,
      salary_currency: post.salaryCurrency,
      work_arrangement: post.workArrangement,
      relocation: post.relocation,
      accommodation: post.accommodation,
      rotation: post.rotation,
      visa_sponsorship: post.visaSponsorship,
      nationality_restrictions: req.restrictions.filter((r) => r.kind === "nationality").map((r) => r.description).join("; ") || null,
      application_method: post.applicationMethod,
      application_email: post.emails[0] ?? null,
      poster_name: parsed.data.posterName || null,
      poster_profile_url: parsed.data.posterProfileUrl || null,
      required_experience: post.experienceText,
      required_experience_years: req.minExperienceYears,
      required_education: req.degree?.evidence ?? null,
      required_certifications: req.certifications.filter((c) => !c.id.startsWith("any:")).map((c) => c.label),
      required_skills: match.matchedSkills.concat(match.missingSkills).slice(0, 40),
      raw_data: { pasted_post: true, hiring_signals: post.hiringSignals, links: post.links, phones: post.phones, deadline_text: post.deadlineText, is_linkedin_url: post.isLinkedInUrl },
      content_hash: hash,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.message };

  const { error: matchErr } = await supabase.from("job_matches").insert(matchRowFor(user.id, job.id, match));
  if (matchErr) return { ok: false, error: `Job saved but scoring failed to save: ${matchErr.message}` };

  // Contact details that appear in the post itself (priority 1 in the brief).
  const contacts: Record<string, unknown>[] = [];
  const sourceDescription = post.postUrl ? "Stated in the LinkedIn post" : "Stated in the pasted LinkedIn post text";
  for (const email of post.emails.slice(0, 3)) {
    contacts.push({ user_id: user.id, job_id: job.id, recruiter_name: parsed.data.posterName || null, company: post.company, email, phone: post.phones[0] ?? null, profile_url: parsed.data.posterProfileUrl || null, source_url: post.postUrl, source_description: sourceDescription, verification_status: "from_job_advert" });
  }
  if (contacts.length === 0 && (post.phones.length || parsed.data.posterName || parsed.data.posterProfileUrl)) {
    contacts.push({ user_id: user.id, job_id: job.id, recruiter_name: parsed.data.posterName || null, company: post.company, email: null, phone: post.phones[0] ?? null, profile_url: parsed.data.posterProfileUrl || null, source_url: post.postUrl, source_description: sourceDescription, verification_status: "from_job_advert" });
  }
  if (contacts.length) {
    const { error: cErr } = await supabase.from("recruiter_contacts").insert(contacts);
    if (cErr) return { ok: true, jobId: job.id, message: `Job saved, but contact details failed to save: ${cErr.message}` };
  }

  revalidatePath("/", "layout");
  const below = match.score < prefs.minimum_match_score;
  return {
    ok: true,
    jobId: job.id,
    message: below ? `Saved. It scored ${match.score}%, below your ${prefs.minimum_match_score}% line, so it's hidden from Best Matches.` : `Saved with a ${match.score}% match.`,
  };
}

function matchRowFor(userId: string, jobId: string, m: MatchResult) {
  return {
    user_id: userId,
    job_id: jobId,
    score: m.score,
    classification: m.classification,
    eligibility_status: m.eligibility,
    matched_skills: m.matchedSkills,
    missing_skills: m.missingSkills,
    mandatory_requirements: m.mandatory,
    scoring_breakdown: m.breakdown,
    explanation: m.explanation,
    suggested_cv_type: m.suggestedCv,
    recommended_action: m.recommendedAction,
    scoring_version: m.scoringVersion,
  };
}

const uuid = z.uuid();

/** Re-runs the matching engine for a job against the current profile. */
export async function rescoreJob(jobId: string): Promise<ActionResult> {
  if (!uuid.safeParse(jobId).success) return { ok: false, error: "Invalid job." };
  const { supabase, user } = await requireUser();
  const [profile, prefs] = await Promise.all([getProfile(), getPreferences()]);
  const { data: job, error } = await supabase.from("jobs").select("*").eq("id", jobId).single();
  if (error || !job) return { ok: false, error: "Job not found." };
  const match = scoreJob(
    { title: job.title, description: job.description ?? "", company: job.company, country: job.country, workArrangement: job.work_arrangement, visaSponsorship: job.visa_sponsorship },
    toCandidate(profile, prefs),
  );
  const { error: upErr } = await supabase.from("job_matches").upsert(matchRowFor(user.id, jobId, match), { onConflict: "user_id,job_id" });
  if (upErr) return { ok: false, error: upErr.message };
  revalidatePath("/", "layout");
  return { ok: true, message: `Re-analysed: ${match.score}%.` };
}

/** Re-scores every saved job (e.g. after the profile changes). */
export async function rescoreAllJobs(): Promise<ActionResult> {
  const { supabase, user } = await requireUser();
  const [profile, prefs] = await Promise.all([getProfile(), getPreferences()]);
  const { data: jobs, error } = await supabase.from("jobs").select("id, title, description, company, country, work_arrangement, visa_sponsorship").eq("is_demo", false).limit(2000);
  if (error) return { ok: false, error: error.message };
  const candidate = toCandidate(profile, prefs);
  const rows = (jobs ?? []).map((j) =>
    matchRowFor(user.id, j.id, scoreJob({ title: j.title, description: j.description ?? "", company: j.company, country: j.country, workArrangement: j.work_arrangement, visaSponsorship: j.visa_sponsorship }, candidate)),
  );
  if (rows.length) {
    const { error: upErr } = await supabase.from("job_matches").upsert(rows, { onConflict: "user_id,job_id" });
    if (upErr) return { ok: false, error: upErr.message };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: `Re-analysed ${rows.length} job${rows.length === 1 ? "" : "s"}.` };
}

export async function saveMatchFeedback(jobId: string, input: { manualScore: number | null; feedback: string }): Promise<ActionResult> {
  const schema = z.object({ manualScore: z.number().int().min(0).max(100).nullable(), feedback: z.string().trim().max(2000) });
  const parsed = schema.safeParse(input);
  if (!uuid.safeParse(jobId).success || !parsed.success) return { ok: false, error: "Score must be between 0 and 100." };
  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from("job_matches")
    .update({ manual_score: parsed.data.manualScore, feedback: parsed.data.feedback || null, reviewed: true })
    .eq("job_id", jobId)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/", "layout");
  return { ok: true, message: "Feedback saved." };
}

export async function deleteJob(jobId: string): Promise<ActionResult> {
  if (!uuid.safeParse(jobId).success) return { ok: false, error: "Invalid job." };
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("jobs").delete().eq("id", jobId).eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/", "layout");
  return { ok: true, message: "Job removed." };
}
