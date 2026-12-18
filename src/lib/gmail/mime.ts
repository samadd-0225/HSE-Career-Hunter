/**
 * Builds an RFC 5322 / MIME message for a Gmail draft: a UTF-8 plain-text
 * body and an optional attachment (the CV), base64-encoded. Header values
 * are checked so text from adverts can't inject extra headers.
 */
import { randomBytes } from "node:crypto";

export interface MimeInput {
  to: string | null;
  subject: string;
  body: string;
  attachment?: { filename: string; contentType: string; bytes: Uint8Array } | null;
}

const EMAIL = /^[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}$/i;

export function isPlainEmail(v: string): boolean {
  return EMAIL.test(v) && v.length <= 254;
}

/** RFC 2047 encoded-word for non-ASCII header text. */
export function encodeHeader(v: string): string {
  const clean = v.replace(/[\r\n]+/g, " ").trim();
  return /^[\x20-\x7e]*$/.test(clean) ? clean : `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

const wrap76 = (b64: string) => b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();

/** RFC 2231 filename parameter, with a plain ASCII fallback. */
function filenameParams(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export function buildMimeMessage(input: MimeInput): string {
  if (input.to !== null && !isPlainEmail(input.to)) throw new Error("The recipient is not a valid email address.");
  const headers = [
    ...(input.to ? [`To: ${input.to}`] : []),
    `Subject: ${encodeHeader(input.subject)}`,
    "MIME-Version: 1.0",
  ];
  const textPart = [
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(Buffer.from(input.body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64")),
  ].join("\r\n");
  if (!input.attachment) return [...headers, textPart].join("\r\n") + "\r\n";

  const boundary = `hse_${randomBytes(12).toString("hex")}`;
  const a = input.attachment;
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(a.contentType) ? a.contentType : "application/octet-stream";
  return [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    textPart,
    `--${boundary}`,
    `Content-Type: ${type}; name="${a.filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_")}"`,
    `Content-Disposition: attachment; ${filenameParams(a.filename)}`,
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(Buffer.from(a.bytes).toString("base64")),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}
