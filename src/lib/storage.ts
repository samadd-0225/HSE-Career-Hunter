import "server-only";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { isStorageConfigured } from "@/lib/env";

/**
 * Private CV storage on Neon Storage (S3-compatible). Files are written and
 * removed only by the server, under "<user id>/...", after the session has
 * been verified. Downloads use short-lived signed links.
 */
let client: S3Client | null = null;

function s3(): S3Client {
  if (!isStorageConfigured()) throw new Error("File storage is not configured: set AWS_ENDPOINT_URL_S3, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and S3_BUCKET.");
  client ??= new S3Client({
    region: process.env.AWS_REGION?.trim() || "us-east-1",
    endpoint: process.env.AWS_ENDPOINT_URL_S3!.trim(),
    credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID!.trim(), secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!.trim() },
    // Neon Storage supports path-style addressing only.
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
  });
  return client;
}

const bucket = () => process.env.S3_BUCKET!.trim();

function checkKey(key: string) {
  if (!/^[0-9a-f-]{36}\/[\w.\- ]{1,200}$/i.test(key) || key.includes("..")) throw new Error("Invalid file location.");
}

export async function putFile(key: string, body: Uint8Array, contentType: string): Promise<void> {
  checkKey(key);
  await s3().send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: body, ContentType: contentType }));
}

export async function removeFile(key: string): Promise<void> {
  checkKey(key);
  await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}

/** A link that downloads the file for the next `seconds` seconds. */
export async function signedDownloadUrl(key: string, fileName: string, seconds = 60): Promise<string> {
  checkKey(key);
  const safe = fileName.replace(/["\\\r\n]/g, "_");
  return getSignedUrl(
    s3(),
    new GetObjectCommand({ Bucket: bucket(), Key: key, ResponseContentDisposition: `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(fileName)}` }),
    { expiresIn: seconds },
  );
}

/** Reads a stored file (for attaching a CV to a Gmail draft). */
export async function getFile(key: string, maxBytes = 5 * 1024 * 1024): Promise<Uint8Array> {
  checkKey(key);
  const res = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
  if (!res.Body) throw new Error("The stored file is empty.");
  const bytes = await res.Body.transformToByteArray();
  if (bytes.byteLength > maxBytes) throw new Error("The stored file is too large to attach.");
  return bytes;
}
