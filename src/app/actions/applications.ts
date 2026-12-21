"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/data";
import { checkStatusChange, isAppliedStatus, isStatus } from "@/lib/tracking/statuses";
import type { ActionResult } from "./profile";

const uuid = z.uuid();

function refresh(appId?: string, jobId?: string) {
  revalidatePath("/applications");
  revalidatePath("/applied");
  revalidatePath("/matches");
  revalidatePath("/opportunities");
  if (appId) revalidatePath(`/applications/${appId}`);
  if (jobId) revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/");
}

/** Starts tracking a job (status Shortlisted). Returns the application id. */
export async function trackJob(jobId: string): Promise<{ ok: true; id: string; message: string } | { ok: false; error: string }> {
  if (!uuid.safeParse(jobId).success) return { ok: false, error: "Invalid job." };
  const { db, user } = await requireUser();
  const { data: job } = await db.from("jobs").select("id").eq("id", jobId).maybeSingle();
  if (!job) return { ok: false, error: "Job not found." };
  const { data: existing } = await db.from("applications").select("id").eq("job_id", jobId).maybeSingle<{ id: string }>();
  if (existing) return { ok: true, id: existing.id, message: "Already in your tracker." };
  const { data, error } = await db.from("applications").insert({ user_id: user.id, job_id: jobId, status: "shortlisted" }).select("id").single<{ id: string }>();
  if (error || !data) return { ok: false, error: error?.message ?? "Could not add the job." };
  refresh(data.id, jobId);
  return { ok: true, id: data.id, message: "Added to your tracker as Shortlisted." };
}

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a full date.");

/**
 * The "I applied" tick on a job. Ticking it is the owner's own confirmation
 * that they submitted the application; the date is the day they ticked it
 * (their local date), which they can change in the tracker.
 */
export async function markJobApplied(jobId: string, appliedOn: string): Promise<ActionResult> {
  if (!uuid.safeParse(jobId).success) return { ok: false, error: "Invalid job." };
  const day = dateOnly.safeParse(appliedOn);
  if (!day.success) return { ok: false, error: "Add the date you applied." };
  const check = checkStatusChange("applied", { confirmApplied: true, appliedAt: day.data });
  if (!check.ok) return check;
  const { db, user } = await requireUser();
  const { data: job } = await db.from("jobs").select("id").eq("id", jobId).maybeSingle();
  if (!job) return { ok: false, error: "Job not found." };
  const { data: app } = await db.from("applications").select("id, status").eq("job_id", jobId).maybeSingle<{ id: string; status: string }>();
  if (app && isAppliedStatus(app.status)) return { ok: true, message: "Already in your Applied list." };
  const { data, error } = app
    ? await db.from("applications").update({ status: "applied", applied_at: check.appliedAt }).eq("id", app.id).select("id").single<{ id: string }>()
    : await db.from("applications").insert({ user_id: user.id, job_id: jobId, status: "applied", applied_at: check.appliedAt }).select("id").single<{ id: string }>();
  if (error || !data) return { ok: false, error: error?.message ?? "Could not mark the job as applied." };
  refresh(data.id, jobId);
  return { ok: true, message: "Moved to your Applied list." };
}

/** Undo the tick: the job goes back to the job lists as Shortlisted. */
export async function unmarkJobApplied(jobId: string): Promise<ActionResult> {
  if (!uuid.safeParse(jobId).success) return { ok: false, error: "Invalid job." };
  const { db } = await requireUser();
  const { data: app } = await db.from("applications").select("id, status").eq("job_id", jobId).maybeSingle<{ id: string; status: string }>();
  if (!app || app.status !== "applied") return { ok: false, error: "Only jobs marked Applied can be moved back." };
  const { error } = await db.from("applications").update({ status: "shortlisted", applied_at: null }).eq("id", app.id);
  if (error) return { ok: false, error: error.message };
  refresh(app.id, jobId);
  return { ok: true, message: "Moved back to your job lists." };
}

const statusInput = z.object({
  status: z.string(),
  confirmApplied: z.boolean().optional(),
  appliedAt: z.string().max(10).nullable().optional(),
});

/**
 * Changes an application's status. Applied is only set when the user
 * confirms they submitted it and gives the date.
 */
export async function updateApplicationStatus(appId: string, input: z.input<typeof statusInput>): Promise<ActionResult> {
  if (!uuid.safeParse(appId).success) return { ok: false, error: "Invalid application." };
  const parsed = statusInput.safeParse(input);
  if (!parsed.success || !isStatus(parsed.data.status)) return { ok: false, error: "Unknown status." };
  const to = parsed.data.status;
  const { db } = await requireUser();
  const { data: app } = await db.from("applications").select("id, job_id, status, applied_at").eq("id", appId).maybeSingle<{ id: string; job_id: string; status: string; applied_at: string | null }>();
  if (!app) return { ok: false, error: "Application not found." };
  if (app.status === to) return { ok: true, message: "No change." };
  const check = checkStatusChange(to, { confirmApplied: parsed.data.confirmApplied, appliedAt: parsed.data.appliedAt ?? null, currentAppliedAt: app.applied_at });
  if (!check.ok) return check;
  const { error } = await db.from("applications").update({ status: to, applied_at: check.appliedAt }).eq("id", appId);
  if (error) return { ok: false, error: error.message };
  refresh(appId, app.job_id);
  return { ok: true, message: to === "applied" ? "Marked as Applied with your date." : "Status updated." };
}

const detailsInput = z.object({
  notes: z.string().max(5000),
  outcome: z.string().max(1000),
  followUpAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a full date.")
    .nullable(),
  recruiterContactId: z.uuid().nullable(),
});

export async function updateApplicationDetails(appId: string, input: z.input<typeof detailsInput>): Promise<ActionResult> {
  if (!uuid.safeParse(appId).success) return { ok: false, error: "Invalid application." };
  const parsed = detailsInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details." };
  const { db } = await requireUser();
  const { data: app } = await db.from("applications").select("id, job_id").eq("id", appId).maybeSingle<{ id: string; job_id: string }>();
  if (!app) return { ok: false, error: "Application not found." };
  if (parsed.data.recruiterContactId) {
    const { data: c } = await db.from("recruiter_contacts").select("id").eq("id", parsed.data.recruiterContactId).eq("job_id", app.job_id).maybeSingle();
    if (!c) return { ok: false, error: "That contact doesn't belong to this job." };
  }
  const { error } = await db
    .from("applications")
    .update({
      notes: parsed.data.notes.trim() || null,
      outcome: parsed.data.outcome.trim() || null,
      follow_up_at: parsed.data.followUpAt ? new Date(`${parsed.data.followUpAt}T09:00:00Z`).toISOString() : null,
      recruiter_contact_id: parsed.data.recruiterContactId,
    })
    .eq("id", appId);
  if (error) return { ok: false, error: error.message };
  refresh(appId, app.job_id);
  return { ok: true, message: "Details saved." };
}

export async function markNotificationRead(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid notification." };
  const { db } = await requireUser();
  const { error } = await db.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id).is("read_at", null);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/notifications");
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function markAllNotificationsRead(): Promise<ActionResult> {
  const { db, user } = await requireUser();
  const { error } = await db.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", user.id).is("read_at", null);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/notifications");
  revalidatePath("/", "layout");
  return { ok: true, message: "All marked as read." };
}
