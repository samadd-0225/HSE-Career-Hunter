import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * Encrypts OAuth tokens before they are stored (AES-256-GCM). The key comes
 * from TOKEN_ENCRYPTION_KEY, or is derived from NEON_AUTH_COOKIE_SECRET when
 * that is not set, so no extra secret is required.
 */
function key(): Buffer {
  const secret = process.env.TOKEN_ENCRYPTION_KEY?.trim() || process.env.NEON_AUTH_COOKIE_SECRET?.trim();
  if (!secret || secret.length < 32) throw new Error("Token encryption needs TOKEN_ENCRYPTION_KEY or NEON_AUTH_COOKIE_SECRET (32+ characters).");
  return Buffer.from(hkdfSync("sha256", secret, "hse-career-hunter", "gmail-token-encryption-v1", 32));
}

export function encryptToken(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptToken(stored: string): string {
  const [v, iv, tag, ct] = stored.split(".");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("Stored token has an unknown format.");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}
