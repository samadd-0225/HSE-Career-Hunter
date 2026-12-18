"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/data";
import { analyseCvText, extractCvText, MAX_CV_BYTES, sniffMime } from "@/lib/cv/parse";
import type { ActionResult } from "./profile";

const BUCKET = "cv-documents";
const DOC_TYPES = ["hse_engineer", "environmental_sustainability", "hse_compliance", "international_hse", "other"] as const;

const registerSchema = z.object({
  storagePath: z.string().min(10).max(400),
  fileName: z.string().trim().min(1).max(200),
  documentType: z.enum(DOC_TYPES),
  versionLabel: z.string().trim().max(120).optional(),
});

/**
 * Called after the browser has uploaded the file straight to the user's own
 * folder in private storage. Verifies the file, parses it and records it.
 */
export async function registerDocument(input: z.input<typeof registerSchema>): Promise<ActionResult & { id?: string }> {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { supabase, user } = await requireUser();
  const { storagePath, fileName, documentType, versionLabel } = parsed.data;
  if (!storagePath.startsWith(`${user.id}/`) || storagePath.includes("..")) return { ok: false, error: "Invalid file location." };

  const { data: blob, error: dlError } = await supabase.storage.from(BUCKET).download(storagePath);
  if (dlError || !blob) return { ok: false, error: `Upload not found: ${dlError?.message ?? "missing file"}` };
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const fileSize = bytes.byteLength;
  if (fileSize > MAX_CV_BYTES) {
    await supabase.storage.from(BUCKET).remove([storagePath]);
    return { ok: false, error: "File is larger than 10 MB." };
  }
  const mime = sniffMime(bytes);
  if (!mime) {
    await supabase.storage.from(BUCKET).remove([storagePath]);
    return { ok: false, error: "That file isn't a valid PDF or Word (.docx) document." };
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

  const { count } = await supabase.from("candidate_documents").select("id", { count: "exact", head: true }).eq("user_id", user.id);
  const { data, error } = await supabase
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
    await supabase.storage.from(BUCKET).remove([storagePath]);
    return { ok: false, error: error.message };
  }
  revalidatePath("/profile");
  return { ok: true, id: data.id, message: parseStatus === "parsed" ? "CV uploaded and read. Review what was found below." : `CV uploaded, but it couldn't be read: ${parseError}` };
}

const idSchema = z.uuid();

export async function setDefaultDocument(id: string): Promise<ActionResult> {
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Invalid document." };
  const { supabase, user } = await requireUser();
  const { error: clearErr } = await supabase.from("candidate_documents").update({ is_default: false }).eq("user_id", user.id).eq("is_default", true);
  if (clearErr) return { ok: false, error: clearErr.message };
  const { error } = await supabase.from("candidate_documents").update({ is_default: true }).eq("id", id).eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/profile");
  return { ok: true, message: "Default CV updated." };
}

export async function updateDocument(id: string, input: { documentType: string; versionLabel: string; verified: boolean }): Promise<ActionResult> {
  const schema = z.object({ documentType: z.enum(DOC_TYPES), versionLabel: z.string().trim().max(120), verified: z.boolean() });
  const parsed = schema.safeParse(input);
  if (!idSchema.safeParse(id).success || !parsed.success) return { ok: false, error: "Invalid input." };
  const { supabase, user } = await requireUser();
  const { error } = await supabase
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
  const { supabase, user } = await requireUser();
  const { data: doc, error } = await supabase.from("candidate_documents").select("storage_path, is_default").eq("id", id).eq("user_id", user.id).single();
  if (error || !doc) return { ok: false, error: "Document not found." };
  const { error: rmErr } = await supabase.storage.from(BUCKET).remove([doc.storage_path]);
  if (rmErr) return { ok: false, error: `Could not delete the file: ${rmErr.message}` };
  const { error: delErr } = await supabase.from("candidate_documents").delete().eq("id", id).eq("user_id", user.id);
  if (delErr) return { ok: false, error: delErr.message };
  if (doc.is_default) {
    const { data: next } = await supabase.from("candidate_documents").select("id").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (next) await supabase.from("candidate_documents").update({ is_default: true }).eq("id", next.id);
  }
  revalidatePath("/profile");
  return { ok: true, message: "CV deleted." };
}

export async function getDocumentUrl(id: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Invalid document." };
  const { supabase, user } = await requireUser();
  const { data: doc } = await supabase.from("candidate_documents").select("storage_path, file_name").eq("id", id).eq("user_id", user.id).single();
  if (!doc) return { ok: false, error: "Document not found." };
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(doc.storage_path, 60, { download: doc.file_name });
  if (error || !data) return { ok: false, error: error?.message ?? "Could not create a download link." };
  return { ok: true, url: data.signedUrl };
}

/** Adds the parsed items the user ticked to their profile (no overwrite of other fields). */
export async function applyParsedToProfile(input: { skills: string[]; certifications: string[]; experienceYears: number | null }): Promise<ActionResult> {
  const schema = z.object({
    skills: z.array(z.string().trim().min(1).max(200)).max(60),
    certifications: z.array(z.string().trim().min(1).max(200)).max(30),
    experienceYears: z.number().min(0).max(60).nullable(),
  });
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid selection." };
  const { supabase, user } = await requireUser();
  const { data: p, error } = await supabase.from("profiles").select("skills, certifications, total_experience_years").eq("id", user.id).single();
  if (error || !p) return { ok: false, error: "Profile not found." };
  const skills = Array.from(new Set([...(Array.isArray(p.skills) ? p.skills : []), ...parsed.data.skills]));
  const certs = Array.isArray(p.certifications) ? [...p.certifications] : [];
  for (const name of parsed.data.certifications) {
    if (!certs.some((c: { name: string }) => c.name.toLowerCase() === name.toLowerCase())) certs.push({ name, status: "obtained", year: null });
  }
  const update: Record<string, unknown> = { skills, certifications: certs, profile_verified: false, verified_at: null };
  if (parsed.data.experienceYears !== null) update.total_experience_years = parsed.data.experienceYears;
  const { error: upErr } = await supabase.from("profiles").update(update).eq("id", user.id);
  if (upErr) return { ok: false, error: upErr.message };
  revalidatePath("/", "layout");
  return { ok: true, message: "Added to your profile. Please re-verify your profile." };
}
