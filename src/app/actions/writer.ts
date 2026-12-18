"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getProfile, requireUser, type JobRow, type MatchRow } from "@/lib/data";
import { writeApplication, type ApplicationPack, type WriterDocument } from "@/lib/application/writer";
import type { CvType } from "@/lib/matching/engine";
import type { ActionResult } from "./profile";

const uuid = z.uuid();

/** Builds the application pack for a job from the profile and the advert. */
export async function buildPack(jobId: string, variant: number): Promise<{ ok: true; pack: ApplicationPack } | { ok: false; error: string }> {
  if (!uuid.safeParse(jobId).success) return { ok: false, error: "Invalid job." };
  const { db } = await requireUser();
  const [{ data: job }, { data: match }, { data: contacts }, { data: docs }, profile] = await Promise.all([
    db.from("jobs").select("*").eq("id", jobId).maybeSingle<JobRow>(),
    db.from("job_matches").select("*").eq("job_id", jobId).maybeSingle<MatchRow>(),
    db.from("recruiter_contacts").select("recruiter_name").eq("job_id", jobId).order("created_at"),
    db.from("candidate_documents").select("id, document_type, version_label, file_name, is_default").order("created_at", { ascending: false }),
    getProfile(),
  ]);
  if (!job) return { ok: false, error: "Job not found." };
  const named = (contacts ?? []).find((c) => c.recruiter_name)?.recruiter_name ?? job.poster_name ?? null;
  const pack = writeApplication(
    profile,
    { title: job.title, company: job.company, location: job.location ?? job.country, description: job.description, source: job.source_name },
    { matchedSkills: match?.matched_skills ?? [], mandatory: match?.mandatory_requirements ?? [], suggestedCv: ((match?.suggested_cv_type as CvType) ?? "hse_engineer") },
    (docs ?? []) as WriterDocument[],
    named ? { name: named } : null,
    variant,
  );
  return { ok: true, pack };
}

export async function regenerateApplication(jobId: string, variant: number): Promise<{ ok: true; pack: ApplicationPack } | { ok: false; error: string }> {
  if (!Number.isInteger(variant) || variant < 0 || variant > 1000) return { ok: false, error: "Invalid request." };
  return buildPack(jobId, variant);
}

const draftSchema = z.object({
  coverLetter: z.string().max(20000),
  emailSubject: z.string().trim().min(1, "Add a subject.").max(300),
  emailBody: z.string().min(1, "Add the email text.").max(20000),
  recruiterMessage: z.string().max(2000),
  selectedCvId: z.uuid().nullable(),
});

/** Saves the edited application. Nothing is sent: this only stores the text. */
export async function saveApplicationDraft(jobId: string, input: z.input<typeof draftSchema>): Promise<ActionResult> {
  if (!uuid.safeParse(jobId).success) return { ok: false, error: "Invalid job." };
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the text." };
  const { db, user } = await requireUser();
  const { data: job } = await db.from("jobs").select("id").eq("id", jobId).maybeSingle();
  if (!job) return { ok: false, error: "Job not found." };
  if (parsed.data.selectedCvId) {
    const { data: doc } = await db.from("candidate_documents").select("id").eq("id", parsed.data.selectedCvId).maybeSingle();
    if (!doc) return { ok: false, error: "That CV was not found." };
  }
  const { data: existing } = await db.from("applications").select("id, status").eq("job_id", jobId).maybeSingle();
  const fields = {
    cover_letter: parsed.data.coverLetter,
    email_subject: parsed.data.emailSubject,
    email_body: parsed.data.emailBody,
    recruiter_message: parsed.data.recruiterMessage,
    selected_cv_id: parsed.data.selectedCvId,
  };
  const early = ["discovered", "under_review", "shortlisted"];
  const { error } = existing
    ? await db.from("applications").update({ ...fields, ...(early.includes(existing.status as string) ? { status: "draft_prepared" } : {}) }).eq("id", existing.id).eq("user_id", user.id)
    : await db.from("applications").insert({ user_id: user.id, job_id: jobId, status: "draft_prepared", ...fields });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/writer/${jobId}`);
  revalidatePath("/applications");
  revalidatePath("/");
  return { ok: true, message: "Application saved as a draft. Nothing has been sent." };
}
