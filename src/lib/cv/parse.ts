/**
 * Extracts text from an uploaded CV (PDF or DOCX) and pulls out candidate
 * details. On upload the details the CV states fill the empty parts of the
 * profile (see ./apply.ts); nothing the CV doesn't state is added.
 */
import { CERTIFICATIONS, SKILL_CONCEPTS } from "../matching/taxonomy";
import { detectCertificationIds, detectConcepts } from "../matching/requirements";
import { uniq } from "../matching/text";
import { extractProfileFromCv, type CvProfile } from "./profile-extract";

export const PDF_MIME = "application/pdf";
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
// 4 MB: uploads go through a server action, and Vercel caps request bodies at 4.5 MB.
export const MAX_CV_BYTES = 4 * 1024 * 1024;
const MAX_TEXT = 60_000;

export interface ParsedCv {
  text: string;
  truncated: boolean;
  emails: string[];
  phones: string[];
  links: string[];
  skills: { id: string; label: string }[];
  certifications: { id: string; label: string }[];
  educationLines: string[];
  experienceLines: string[];
  yearsMentioned: number | null;
  wordCount: number;
  /** Profile fields the CV states (missing on CVs uploaded before this was added). */
  profile?: CvProfile;
}

export async function extractCvText(bytes: Uint8Array, mime: string): Promise<string> {
  if (mime === PDF_MIME) {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(bytes);
    try {
      const { text } = await extractText(pdf, { mergePages: true });
      return Array.isArray(text) ? text.join("\n") : text;
    } finally {
      await pdf.loadingTask.destroy();
    }
  }
  if (mime === DOCX_MIME) {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    return value;
  }
  throw new Error("Only PDF and Word (.docx) files can be parsed.");
}

/** Checks the file's magic bytes match its declared type. */
export function sniffMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) return PDF_MIME;
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return DOCX_MIME;
  return null;
}

export function analyseCvText(raw: string): ParsedCv {
  const clean = raw.replace(/\u0000/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const text = clean.slice(0, MAX_TEXT);
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const concepts = detectConcepts(text);
  const certIds = detectCertificationIds(text);
  const emails = uniq((text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []).map((e) => e.toLowerCase()));
  const phones = uniq((text.match(/(?:\+|00)\d{1,3}[\s-]?\(?\d{1,4}\)?(?:[\s-]?\d{2,4}){2,4}|\b03\d{2}[\s-]?\d{7}\b/g) ?? []).map((p) => p.trim()));
  const links = uniq((text.match(/https?:\/\/[^\s)]+|(?:www\.)?linkedin\.com\/in\/[^\s)]+/gi) ?? []).map((l) => l.replace(/[.,;]+$/, "")));
  const educationLines = lines
    .filter((l) => /\b(bachelor|b\.?s\.?c?|\bbs\b|\bbe\b|b\.e|master|m\.?sc|\bms\b|phd|diploma|university|college|institute)\b/i.test(l) && l.length < 200)
    .slice(0, 8);
  const experienceLines = lines
    .filter((l) => /\b(19|20)\d{2}\b/.test(l) && /(engineer|officer|consultant|specialist|advisor|supervisor|coordinator|manager|intern|associate|writer|assistant)/i.test(l) && l.length < 200)
    .slice(0, 12);
  const yearsMatch = text.match(/(\d{1,2})\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:professional\s+|hse\s+|ehs\s+|industry\s+)?experience/i);
  return {
    text,
    truncated: clean.length > MAX_TEXT,
    emails,
    phones,
    links,
    skills: [...concepts.technical, ...concepts.responsibility].map((id) => ({ id, label: SKILL_CONCEPTS.find((c) => c.id === id)!.label })),
    certifications: certIds.map((id) => ({ id, label: CERTIFICATIONS.find((c) => c.id === id)!.label })),
    educationLines,
    experienceLines,
    yearsMentioned: yearsMatch ? parseInt(yearsMatch[1], 10) : null,
    wordCount: text.split(/\s+/).filter(Boolean).length,
    profile: extractProfileFromCv(text),
  };
}
