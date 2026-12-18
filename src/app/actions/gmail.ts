"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/data";
import { getFile } from "@/lib/storage";
import { buildMimeMessage, isPlainEmail } from "@/lib/gmail/mime";
import { createDraft, deleteConnection, getAccessToken, getConnection, GmailApiError, gmailDraftsUrl } from "@/lib/gmail/client";
import { GoogleOAuthError, revokeToken } from "@/lib/gmail/oauth";
import { decryptToken } from "@/lib/gmail/crypto";
import { saveApplicationDraft } from "./writer";
import type { ActionResult } from "./profile";

/** Removes the Gmail connection and revokes the app's access at Google. */
export async function disconnectGmail(): Promise<ActionResult> {
  const { db, user } = await requireUser();
  const conn = await getConnection(db, user.id);
  if (!conn) return { ok: true, message: "Gmail was not connected." };
  let warning: string | null = null;
  try {
    warning = await revokeToken(decryptToken(conn.refresh_token_enc));
  } catch {
    warning = "The stored token could not be read, so it was only deleted here.";
  }
  await deleteConnection(db, user.id);
  revalidatePath("/gmail");
  revalidatePath("/settings");
  return { ok: true, message: warning ? `Gmail disconnected. ${warning} You can also remove access at myaccount.google.com/permissions.` : "Gmail disconnected and the app's access was revoked at Google." };
}

const draftInput = z.object({
  coverLetter: z.string().max(20000),
  emailSubject: z.string().trim().min(1, "Add a subject.").max(300),
  emailBody: z.string().min(1, "Add the email text.").max(20000),
  recruiterMessage: z.string().max(2000),
  selectedCvId: z.uuid().nullable(),
  recipient: z.string().trim().max(254).nullable(),
  /** Set when the user says they deleted the earlier draft in Gmail. */
  replaceExisting: z.boolean().default(false),
});

export type GmailDraftResult =
  | { ok: true; message: string; draftUrl: string }
  | { ok: false; error: string; existingDraftUrl?: string; reconnect?: boolean };

// A pending row older than this is from a request that died; it no longer blocks a new draft.
const STALE_PENDING_MS = 2 * 60 * 1000;

/**
 * Saves the application text, then creates ONE Gmail draft with the chosen
 * CV attached. The app never sends: the user opens Gmail and sends it.
 */
export async function createGmailDraft(jobId: string, input: z.input<typeof draftInput>): Promise<GmailDraftResult> {
  if (!z.uuid().safeParse(jobId).success) return { ok: false, error: "Invalid job." };
  const parsed = draftInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the text." };
  const d = parsed.data;
  const recipient = d.recipient ? d.recipient : null;
  if (recipient && !isPlainEmail(recipient)) return { ok: false, error: "The recipient is not a valid email address." };

  const { db, user } = await requireUser();
  const conn = await getConnection(db, user.id);
  if (!conn) return { ok: false, error: "Connect Gmail first (Gmail page), or copy the email text instead.", reconnect: true };
  if (conn.last_error) return { ok: false, error: conn.last_error, reconnect: true };

  // 1. Save the edited text so the application and the draft match.
  const saved = await saveApplicationDraft(jobId, d);
  if (!saved.ok) return { ok: false, error: saved.error };
  const { data: app } = await db.from("applications").select("id, status, job_id").eq("job_id", jobId).maybeSingle<{ id: string; status: string }>();
  if (!app) return { ok: false, error: "The application could not be saved." };

  // 2. Duplicate prevention: one pending/created draft per application.
  const { data: live } = await db
    .from("email_drafts")
    .select("id, draft_status, gmail_draft_id, created_at")
    .eq("application_id", app.id)
    .in("draft_status", ["pending", "created"]);
  const draftsUrl = gmailDraftsUrl(conn.google_email);
  for (const row of (live ?? []) as { id: string; draft_status: string; created_at: string }[]) {
    if (row.draft_status === "pending" && Date.now() - Date.parse(row.created_at) > STALE_PENDING_MS) {
      await db.from("email_drafts").update({ draft_status: "failed", error: "Interrupted before Gmail answered." }).eq("id", row.id);
      continue;
    }
    if (row.draft_status === "pending") return { ok: false, error: "A Gmail draft is already being created for this job. Wait a moment and check Gmail." };
    if (!d.replaceExisting) {
      return { ok: false, error: "A Gmail draft already exists for this job, so a second one was not created. Open it in Gmail, or if you deleted it there, choose \"I deleted it, create a new one\".", existingDraftUrl: draftsUrl };
    }
    await db.from("email_drafts").update({ draft_status: "deleted" }).eq("id", row.id);
  }

  // 3. The CV to attach.
  let attachment: { filename: string; contentType: string; bytes: Uint8Array } | null = null;
  if (d.selectedCvId) {
    const { data: doc } = await db
      .from("candidate_documents")
      .select("id, file_name, storage_path, mime_type")
      .eq("id", d.selectedCvId)
      .maybeSingle<{ id: string; file_name: string; storage_path: string; mime_type: string | null }>();
    if (!doc) return { ok: false, error: "That CV was not found." };
    try {
      attachment = { filename: doc.file_name, contentType: doc.mime_type ?? "application/octet-stream", bytes: await getFile(doc.storage_path) };
    } catch (e) {
      return { ok: false, error: `Could not read the CV file to attach: ${(e as Error).message}` };
    }
  }

  let mime: string;
  try {
    mime = buildMimeMessage({ to: recipient, subject: d.emailSubject, body: d.emailBody, attachment });
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }

  // 4. Reserve the slot, then call Gmail.
  const { data: pending, error: pErr } = await db
    .from("email_drafts")
    .insert({ user_id: user.id, application_id: app.id, recipient, subject: d.emailSubject, draft_status: "pending", attached_document_id: d.selectedCvId })
    .select("id")
    .single<{ id: string }>();
  if (pErr || !pending) {
    if (pErr?.code === "23505") return { ok: false, error: "A Gmail draft is already being created for this job." };
    return { ok: false, error: `Could not record the draft: ${pErr?.message ?? "unknown error"}` };
  }

  try {
    const token = await getAccessToken(db, conn);
    const { draftId } = await createDraft(token, mime);
    const { error: uErr } = await db.from("email_drafts").update({ draft_status: "created", gmail_draft_id: draftId, error: null }).eq("id", pending.id);
    if (uErr) console.error("Gmail draft saved in Gmail but not recorded:", uErr.message);
    if (["discovered", "under_review", "shortlisted", "draft_prepared"].includes(app.status)) {
      await db.from("applications").update({ status: "awaiting_approval" }).eq("id", app.id);
    }
    await db.from("notifications").upsert(
      {
        user_id: user.id,
        title: "Gmail draft created",
        message: `${d.emailSubject}${attachment ? " (CV attached)" : ""}. Review and send it yourself in Gmail.`,
        notification_type: "gmail_draft",
        related_job_id: jobId,
        dedupe_key: `gmail_draft:${draftId}`,
      },
      { onConflict: "user_id,dedupe_key", ignoreDuplicates: true },
    );
  } catch (e) {
    const known = e instanceof GmailApiError || e instanceof GoogleOAuthError;
    const msg = known ? (e as Error).message : "Gmail draft creation failed.";
    if (!known) console.error("Gmail draft failed:", (e as Error).message);
    await db.from("email_drafts").update({ draft_status: "failed", error: msg.slice(0, 500) }).eq("id", pending.id);
    revalidatePath(`/writer/${jobId}`);
    return { ok: false, error: msg, reconnect: (e instanceof GoogleOAuthError && e.needsReconnect) || (e instanceof GmailApiError && e.status === 401) };
  }

  revalidatePath(`/writer/${jobId}`);
  revalidatePath("/applications");
  revalidatePath("/");
  return {
    ok: true,
    message: `Gmail draft created${recipient ? ` to ${recipient}` : " (add the recipient in Gmail)"}${attachment ? " with your CV attached" : ""}. Nothing was sent: open Gmail, check it and press Send yourself.`,
    draftUrl: draftsUrl,
  };
}
