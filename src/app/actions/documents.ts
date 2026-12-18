"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { after } from "next/server";
import { DEFAULT_PREFERENCES, requireUser } from "@/lib/data";
import { autopilotDisabled, runAutopilot, runSearchOnce } from "@/lib/autopilot/setup";
import { analyseCvText, extractCvText, MAX_CV_BYTES, sniffMime, type ParsedCv } from "@/lib/cv/parse";
import { extractProfileFromCv, type CvProfile } from "@/lib/cv/profile-extract";
import { mergeCvIntoProfile, type ApplyMode } from "@/lib/cv/apply";
import { normaliseProfileRow } from "@/lib/profile";
import { putFile, removeFile, signedDownloadUrl } from "@/lib/storage";
import type { ActionResult } from "./profile";

const DOC_TYPES = ["hse_engineer", "environmental_sustainability", "hse_compliance", "international_hse", "other"] as const;

const uploadSchema = z.object({
  documentType: z.enum(DOC_TYPES),
  versionLabel: z.string().trim().max(120).optional(),
});

/**
 * Receives a CV from the upload form, checks it really is a PDF or Word file
 * of at most 4 MB, stores it privately under the user's own folder, parses
 * it and records it.
 */
export async function uploadDocument(formData: FormData): Promise<ActionResult & { id?: string }> {
  const parsed = uploadSchema.safeParse({ documentType: formData.get("documentType"), versionLabel: formData.get("versionLabel") || undefined });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a file to upload." };
  if (file.size > MAX_CV_BYTES) return { ok: false, error: "File is larger than 4 MB." };
  const { db, user } = await requireUser();
  const { documentType, versionLabel } = parsed.data;
  const fileName = file.name.trim().slice(0, 200) || "cv";

  const bytes = new Uint8Array(await file.arrayBuffer());
  const fileSize = bytes.byteLength;
  if (fileSize > MAX_CV_BYTES) return { ok: false, error: "File is larger than 4 MB." };
  const mime = sniffMime(bytes);
  if (!mime) return { ok: false, error: "That file isn't a valid PDF or Word (.docx) document." };

  const safeName = fileName.replace(/[^\w.\- ]+/g, "_").slice(-120);
  const storagePath = `${user.id}/${crypto.randomUUID()}-${safeName}`;
  try {
    await putFile(storagePath, bytes, mime);
  } catch (e) {
    return { ok: false, error: `Could not store the file: ${e instanceof Error ? e.message : "storage error"}` };
  }

  let parsedContent: unknown = null;
  let parseStatus: "parsed" | "failed" = "parsed";
  let parseError: string | null = null;
  try {
    // PDF.js takes ownership of (detaches) the buffer it is given, so parse a copy.
    const text = await extractCvText(bytes.slice(), mime);
    parsedContent = analyseCvText(text);
    if (!text.trim()) {
      parseStatus = "failed";
      parseError = "No text found. If this is a scanned PDF, upload a text-based PDF or Word file.";
    }
  } catch (e) {
    parseStatus = "failed";
    parseError = e instanceof Error ? e.message.slice(0, 300) : "Could not read the file.";
  }

  const { count } = await db.from("candidate_documents").select("id", { count: "exact", head: true }).eq("user_id", user.id);
  const { data, error } = await db
    .from("candidate_documents")
    .insert({
      user_id: user.id,
      file_name: fileName,
      storage_path: storagePath,
      mime_type: mime,
      file_size: fileSize,
      document_type: documentType,
      version_label: versionLabel || null,
      parsed_content: parsedContent,
      parse_status: parseStatus,
      parse_error: parseError,
      is_default: (count ?? 0) === 0,
    })
    .select("id")
    .single();
  if (error) {
    await removeFile(storagePath).catch(() => undefined);
    return { ok: false, error: error.message };
  }
  if (parseStatus !== "parsed") {
    revalidatePath("/profile");
    return { ok: true, id: data.id, message: `CV uploaded, but it couldn't be read: ${parseError}` };
  }
  // Fill the profile from what the CV states (empty fields only; lists gain new items).
  const applied = await applyToProfile(db, user.id, (parsedContent as ParsedCv).profile ?? null, "fill");
  revalidatePath("/profile");
  revalidatePath("/");
  if (applied.ok) startAutopilotSearch(db, user.id);
  if (!applied.ok) return { ok: true, id: data.id, message: `CV uploaded and read, but your profile couldn't be updated: ${applied.error}` };
  return {
    ok: true,
    id: data.id,
    message: applied.changed.length
      ? `CV uploaded. Added to your profile: ${applied.changed.join(", ")}. Please check it.`
      : "CV uploaded and read. Your profile already had everything this CV states.",
  };
}

type UserDb = Awaited<ReturnType<typeof requireUser>>["db"];

/** After the response: refresh keywords and sources from the new profile, then search. */
function startAutopilotSearch(db: UserDb, userId: string) {
  if (autopilotDisabled()) return;
  after(async () => {
    try {
      const state = await runAutopilot(db, userId, DEFAULT_PREFERENCES);
      await runSearchOnce(db, userId, state.profile, state.prefs);
    } catch {
      // The run records its own errors in monitoring_runs; nothing personal is logged here.
    }
  });
}

async function applyToProfile(db: UserDb, userId: string, cv: CvProfile | null, mode: ApplyMode): Promise<{ ok: true; changed: string[] } | { ok: false; error: string }> {
  if (!cv) return { ok: true, changed: [] };
  const { data: row, error } = await db.from("profiles").select("*").eq("id", userId).single();
  if (error || !row) return { ok: false, error: error?.message ?? "Profile not found." };
  const { update, changed } = mergeCvIntoProfile(normaliseProfileRow(row), cv, mode);
  if (changed.length === 0) return { ok: true, changed };
  const { error: upErr } = await db.from("profiles").update(update).eq("id", userId);
  if (upErr) return { ok: false, error: upErr.message };
  return { ok: true, changed };
}

/**
 * Updates the profile from a stored CV. "fill" adds only what is missing;
 * "replace" lets the CV's values win wherever the CV states one.
 */
export async function applyCvToProfile(id: string, mode: ApplyMode): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success || (mode !== "fill" && mode !== "replace")) return { ok: false, error: "Invalid request." };
  const { db, user } = await requireUser();
  const { data: doc, error } = await db.from("candidate_documents").select("parsed_content, parse_status").eq("id", id).eq("user_id", user.id).single();
  if (error || !doc) return { ok: false, error: "Document not found." };
  const pc = doc.parsed_content as ParsedCv | null;
  if (doc.parse_status !== "parsed" || !pc?.text) return { ok: false, error: "This CV couldn't be read, so there is nothing to apply." };
  // Read again with the current extractor (it improves over time; the stored text stays the same).
  const cv = extractProfileFromCv(pc.text);
  const res = await applyToProfile(db, user.id, cv, mode);
  if (!res.ok) return { ok: false, error: res.error };
  if (res.changed.length) startAutopilotSearch(db, user.id);
  revalidatePath("/profile");
  revalidatePath("/");
  return { ok: true, message: res.changed.length ? `Profile updated from this CV: ${res.changed.join(", ")}.` : "Your profile already matches this CV." };
}

const idSchema = z.uuid();

export async function setDefaultDocument(id: string): Promise<ActionResult> {
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Invalid document." };
  const { db, user } = await requireUser();
  const { error: clearErr } = await db.from("candidate_documents").update({ is_default: false }).eq("user_id", user.id).eq("is_default", true);
  if (clearErr) return { ok: false, error: clearErr.message };
  const { error } = await db.from("candidate_documents").update({ is_default: true }).eq("id", id).eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/profile");
  return { ok: true, message: "Default CV updated." };
}

export async function updateDocument(id: string, input: { documentType: string; versionLabel: string; verified: boolean }): Promise<ActionResult> {
  const schema = z.object({ documentType: z.enum(DOC_TYPES), versionLabel: z.string().trim().max(120), verified: z.boolean() });
  const parsed = schema.safeParse(input);
  if (!idSchema.safeParse(id).success || !parsed.success) return { ok: false, error: "Invalid input." };
  const { db, user } = await requireUser();
  const { error } = await db
    .from("candidate_documents")
    .update({ document_type: parsed.data.documentType, version_label: parsed.data.versionLabel || null, verified: parsed.data.verified })
    .eq("id", id)
    .eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/profile");
  return { ok: true, message: "CV details saved." };
}

export async function deleteDocument(id: string): Promise<ActionResult> {
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Invalid document." };
  const { db, user } = await requireUser();
  const { data: doc, error } = await db.from("candidate_documents").select("storage_path, is_default").eq("id", id).eq("user_id", user.id).single();
  if (error || !doc) return { ok: false, error: "Document not found." };
  try {
    await removeFile(doc.storage_path);
  } catch (e) {
    return { ok: false, error: `Could not delete the file: ${e instanceof Error ? e.message : "storage error"}` };
  }
  const { error: delErr } = await db.from("candidate_documents").delete().eq("id", id).eq("user_id", user.id);
  if (delErr) return { ok: false, error: delErr.message };
  if (doc.is_default) {
    const { data: next } = await db.from("candidate_documents").select("id").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (next) await db.from("candidate_documents").update({ is_default: true }).eq("id", next.id);
  }
  revalidatePath("/profile");
  return { ok: true, message: "CV deleted." };
}

export async function getDocumentUrl(id: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Invalid document." };
  const { db, user } = await requireUser();
  const { data: doc } = await db.from("candidate_documents").select("storage_path, file_name").eq("id", id).eq("user_id", user.id).single();
  if (!doc) return { ok: false, error: "Document not found." };
  try {
    return { ok: true, url: await signedDownloadUrl(doc.storage_path, doc.file_name, 60) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not create a download link." };
  }
}

