import "server-only";
import type { Db } from "@/lib/db/query";
import { baseUrl } from "@/lib/sources/http";
import { decryptToken, encryptToken } from "./crypto";
import { GMAIL_READONLY_SCOPE, GoogleOAuthError, googleConfigured, hasComposeScope, refreshAccessToken, type TokenResponse } from "./oauth";

/**
 * Gmail API calls the app makes: users.drafts.create, users.getProfile (to
 * show which address is connected) and, only with the user's read-only
 * permission, users.messages.list/get for job-alert emails. Nothing
 * here can send email: messages.send and drafts.send are never called.
 * https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/create
 */
const API_BASE = () => baseUrl("GMAIL_API_BASE_URL", "https://gmail.googleapis.com");

export interface GmailConnection {
  user_id: string;
  google_email: string | null;
  refresh_token_enc: string;
  access_token_enc: string | null;
  access_token_expires_at: string | null;
  scope: string;
  connected_at: string;
  last_error: string | null;
}

export type GmailStatus =
  | { state: "not_configured" }
  | { state: "not_connected" }
  | { state: "connected"; email: string | null; connectedAt: string; readAlerts: boolean }
  | { state: "needs_reconnect"; email: string | null; error: string; readAlerts: boolean };

export async function getConnection(db: Db, userId: string): Promise<GmailConnection | null> {
  const { data, error } = await db.from("gmail_connections").select("*").eq("user_id", userId).maybeSingle<GmailConnection>();
  if (error) throw new Error(`Could not read the Gmail connection: ${error.message}`);
  return data;
}

export async function gmailStatus(db: Db, userId: string): Promise<GmailStatus> {
  const conn = await getConnection(db, userId);
  if (!googleConfigured()) return { state: "not_configured" };
  if (!conn) return { state: "not_connected" };
  if (conn.last_error) return { state: "needs_reconnect", email: conn.google_email, error: conn.last_error, readAlerts: hasReadScope(conn.scope) };
  return { state: "connected", email: conn.google_email, connectedAt: conn.connected_at, readAlerts: hasReadScope(conn.scope) };
}

/** Stores the tokens from a fresh consent. The refresh token is required. */
export async function saveConnection(db: Db, userId: string, tokens: TokenResponse, googleEmail: string | null, existing: GmailConnection | null): Promise<void> {
  const refresh = tokens.refresh_token ?? (existing ? decryptToken(existing.refresh_token_enc) : null);
  if (!refresh) throw new GoogleOAuthError("Google did not return a refresh token. Remove the app's access at myaccount.google.com/permissions and connect again.");
  const row = {
    user_id: userId,
    google_email: googleEmail,
    refresh_token_enc: encryptToken(refresh),
    access_token_enc: encryptToken(tokens.access_token),
    access_token_expires_at: new Date(Date.now() + Math.max(0, tokens.expires_in - 60) * 1000).toISOString(),
    scope: tokens.scope ?? "",
    connected_at: new Date().toISOString(),
    last_error: null,
  };
  const { error } = await db.from("gmail_connections").upsert(row, { onConflict: "user_id" });
  if (error) throw new Error(`Could not save the Gmail connection: ${error.message}`);
  const { error: pErr } = await db.from("user_preferences").update({ gmail_connected: true }).eq("user_id", userId);
  if (pErr) throw new Error(`Could not update your settings: ${pErr.message}`);
}

export async function deleteConnection(db: Db, userId: string): Promise<void> {
  const { error } = await db.from("gmail_connections").delete().eq("user_id", userId);
  if (error) throw new Error(`Could not remove the Gmail connection: ${error.message}`);
  const { error: pErr } = await db.from("user_preferences").update({ gmail_connected: false }).eq("user_id", userId);
  if (pErr) throw new Error(`Could not update your settings: ${pErr.message}`);
}

function readToken(enc: string): string {
  try {
    return decryptToken(enc);
  } catch {
    // Happens if the encryption key changed: the stored token can't be used.
    throw new GoogleOAuthError("The saved Google access can't be read any more (the encryption key changed). Connect Gmail again.", true);
  }
}

/** Returns a valid access token, refreshing it when it has expired. */
export async function getAccessToken(db: Db, conn: GmailConnection): Promise<string> {
  if (conn.access_token_enc && conn.access_token_expires_at && Date.parse(conn.access_token_expires_at) > Date.now()) {
    return readToken(conn.access_token_enc);
  }
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new GoogleOAuthError("Gmail is not set up: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are missing.");
  let tokens: TokenResponse;
  try {
    tokens = await refreshAccessToken({ clientId, clientSecret }, readToken(conn.refresh_token_enc));
  } catch (e) {
    if (e instanceof GoogleOAuthError && e.needsReconnect) {
      await db
        .from("gmail_connections")
        .update({ last_error: "Google access expired or was removed. Connect Gmail again.", access_token_enc: null, access_token_expires_at: null })
        .eq("user_id", conn.user_id);
    }
    throw e;
  }
  if (tokens.scope && !hasComposeScope(tokens.scope)) throw new GoogleOAuthError("The Gmail permission was removed. Connect Gmail again and tick the drafts permission.", true);
  await db
    .from("gmail_connections")
    .update({
      access_token_enc: encryptToken(tokens.access_token),
      access_token_expires_at: new Date(Date.now() + Math.max(0, tokens.expires_in - 60) * 1000).toISOString(),
      ...(tokens.refresh_token ? { refresh_token_enc: encryptToken(tokens.refresh_token) } : {}),
      last_error: null,
    })
    .eq("user_id", conn.user_id);
  return tokens.access_token;
}

export class GmailApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "GmailApiError";
  }
}

async function gmailFetch(path: string, accessToken: string, init: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE()}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
  } catch (e) {
    throw new GmailApiError(`Could not reach Gmail: ${(e as Error).message}`, 0);
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const msg = (json as { error?: { message?: string } } | null)?.error?.message ?? text.slice(0, 160);
    if (res.status === 401) throw new GmailApiError("Gmail refused the sign-in (HTTP 401). Connect Gmail again.", 401);
    if (res.status === 403) throw new GmailApiError(`Gmail refused the request (HTTP 403): ${msg}. Check that the Gmail API is enabled in Google Cloud and the drafts permission was granted.`, 403);
    throw new GmailApiError(`Gmail answered HTTP ${res.status}: ${msg}`, res.status);
  }
  return json;
}

/** The connected Gmail address. gmail.compose allows users.getProfile. */
export async function fetchGmailAddress(accessToken: string): Promise<string | null> {
  try {
    const json = (await gmailFetch("/gmail/v1/users/me/profile", accessToken, { method: "GET" })) as { emailAddress?: string };
    return typeof json?.emailAddress === "string" ? json.emailAddress : null;
  } catch {
    return null; // Only used for display; the connection works without it.
  }
}

/**
 * Creates a draft from a full RFC 822 message using the media upload
 * endpoint (handles attachments up to Gmail's message size limit).
 */
export async function createDraft(accessToken: string, mime: string): Promise<{ draftId: string; messageId: string | null }> {
  const json = (await gmailFetch("/upload/gmail/v1/users/me/drafts?uploadType=media", accessToken, {
    method: "POST",
    headers: { "Content-Type": "message/rfc822" },
    body: mime,
  })) as { id?: string; message?: { id?: string } };
  if (!json?.id) throw new GmailApiError("Gmail did not return a draft id.", 200);
  return { draftId: json.id, messageId: json.message?.id ?? null };
}

export function gmailDraftsUrl(email: string | null): string {
  return email ? `https://mail.google.com/mail/u/${encodeURIComponent(email)}/#drafts` : "https://mail.google.com/mail/#drafts";
}

export { GMAIL_READONLY_SCOPE };

export function hasReadScope(scope: string | null | undefined): boolean {
  return (scope ?? "").split(/\s+/).includes(GMAIL_READONLY_SCOPE);
}

interface GmailPart {
  mimeType?: string;
  body?: { data?: string; size?: number };
  parts?: GmailPart[];
  headers?: { name?: string; value?: string }[];
}

/** Message ids matching a Gmail search (users.messages.list). */
export async function listMessageIds(accessToken: string, q: string, max = 30): Promise<string[]> {
  const params = new URLSearchParams({ q, maxResults: String(Math.min(100, max)) });
  const json = (await gmailFetch(`/gmail/v1/users/me/messages?${params.toString()}`, accessToken, { method: "GET" })) as { messages?: { id?: string }[] };
  return (json?.messages ?? []).map((m) => m.id).filter((id): id is string => typeof id === "string" && /^[0-9a-f]+$/i.test(id));
}

/** One message's HTML and text bodies, date and sender (users.messages.get, format=full). */
export async function getMessageBodies(accessToken: string, id: string): Promise<{ html: string | null; text: string | null; date: string | null; from: string | null }> {
  const json = (await gmailFetch(`/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`, accessToken, { method: "GET" })) as { internalDate?: string; payload?: GmailPart };
  let html: string | null = null;
  let text: string | null = null;
  const walk = (p: GmailPart | undefined) => {
    if (!p) return;
    const data = p.body?.data ? Buffer.from(p.body.data, "base64url").toString("utf8") : null;
    if (data && p.mimeType === "text/html" && html === null) html = data;
    if (data && p.mimeType === "text/plain" && text === null) text = data;
    p.parts?.forEach(walk);
  };
  walk(json?.payload);
  const ms = Number(json?.internalDate);
  const from = json?.payload?.headers?.find((h) => h.name?.toLowerCase() === "from")?.value ?? null;
  return { html, text, date: Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null, from };
}
