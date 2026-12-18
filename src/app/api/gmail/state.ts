import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * OAuth state for the Gmail connection: a random value kept in a short-lived
 * httpOnly cookie and also sent to Google. The callback accepts the code only
 * when both match and the state was issued to the same signed-in user.
 */
export const STATE_COOKIE = "gmail_oauth_state";
export const STATE_MAX_AGE = 600;

function secret(): string {
  const s = process.env.TOKEN_ENCRYPTION_KEY?.trim() || process.env.NEON_AUTH_COOKIE_SECRET?.trim();
  if (!s || s.length < 32) throw new Error("NEON_AUTH_COOKIE_SECRET (32+ characters) is needed to protect the Gmail sign-in.");
  return s;
}

const sign = (nonce: string, userId: string) => createHmac("sha256", secret()).update(`gmail-state:${nonce}:${userId}`).digest("base64url");

export function newState(userId: string): string {
  const nonce = randomBytes(24).toString("base64url");
  return `${nonce}.${sign(nonce, userId)}`;
}

export function stateMatches(fromGoogle: string | null, fromCookie: string | undefined, userId: string): boolean {
  if (!fromGoogle || !fromCookie) return false;
  const a = Buffer.from(fromGoogle);
  const b = Buffer.from(fromCookie);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  const [nonce, mac] = fromGoogle.split(".");
  if (!nonce || !mac) return false;
  const expected = Buffer.from(sign(nonce, userId));
  const got = Buffer.from(mac);
  return expected.length === got.length && timingSafeEqual(expected, got);
}
