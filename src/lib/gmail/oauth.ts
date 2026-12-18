import "server-only";
import { baseUrl } from "@/lib/sources/http";

/**
 * Google OAuth 2.0 for a web server app (authorization code flow).
 * Endpoints from https://developers.google.com/identity/protocols/oauth2/web-server
 * The only scope requested is gmail.compose: the app can create drafts but
 * cannot read the inbox, and it never sends.
 */
export const GMAIL_COMPOSE_SCOPE = "https://www.googleapis.com/auth/gmail.compose";

const AUTH_BASE = () => baseUrl("GOOGLE_OAUTH_AUTH_BASE_URL", "https://accounts.google.com");
const TOKEN_BASE = () => baseUrl("GOOGLE_OAUTH_TOKEN_BASE_URL", "https://oauth2.googleapis.com");

export class GoogleOAuthError extends Error {
  constructor(
    message: string,
    /** True when Google says the grant is gone, so the user must reconnect. */
    readonly needsReconnect = false,
  ) {
    super(message);
    this.name = "GoogleOAuthError";
  }
}

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

/** Reads the client settings. The redirect URI defaults to this site's /api/gmail/callback. */
export function googleConfig(origin: string): GoogleConfig {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new GoogleOAuthError("Gmail is not set up yet: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel and redeploy.");
  const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim() || `${origin.replace(/\/+$/, "")}/api/gmail/callback`;
  return { clientId, clientSecret, redirectUri };
}

/** Read-only Gmail access, asked for only when the user chooses LinkedIn job alerts. */
export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

export function buildAuthUrl(cfg: GoogleConfig, state: string, loginHint?: string | null, opts: { readAlerts?: boolean } = {}): string {
  const p = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: "code",
    scope: opts.readAlerts ? `${GMAIL_COMPOSE_SCOPE} ${GMAIL_READONLY_SCOPE}` : GMAIL_COMPOSE_SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  if (loginHint) p.set("login_hint", loginHint);
  return `${AUTH_BASE()}/o/oauth2/v2/auth?${p.toString()}`;
}

export interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
  id_token?: string;
}

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  let res: Response;
  try {
    res = await fetch(`${TOKEN_BASE()}/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch (e) {
    throw new GoogleOAuthError(`Could not reach Google: ${(e as Error).message}`);
  }
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* handled below */
  }
  if (!res.ok) {
    const code = typeof json.error === "string" ? json.error : `HTTP ${res.status}`;
    const desc = typeof json.error_description === "string" ? `: ${json.error_description}` : "";
    // invalid_grant: the refresh token was revoked or expired (Testing-mode apps: after 7 days).
    if (code === "invalid_grant") throw new GoogleOAuthError("Google access expired or was removed. Connect Gmail again.", true);
    throw new GoogleOAuthError(`Google refused the request (${code}${desc}).`);
  }
  if (typeof json.access_token !== "string") throw new GoogleOAuthError("Google's reply had no access token.");
  return json as unknown as TokenResponse;
}

export function exchangeCode(cfg: GoogleConfig, code: string): Promise<TokenResponse> {
  return tokenRequest({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri, grant_type: "authorization_code" });
}

export function refreshAccessToken(cfg: Pick<GoogleConfig, "clientId" | "clientSecret">, refreshToken: string): Promise<TokenResponse> {
  return tokenRequest({ client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" });
}

/** Revokes a token at Google. Failure is reported, not thrown, so disconnect still works offline. */
export async function revokeToken(token: string): Promise<string | null> {
  try {
    const res = await fetch(`${TOKEN_BASE()}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    return res.ok ? null : `Google answered HTTP ${res.status} when revoking access.`;
  } catch (e) {
    return `Could not reach Google to revoke access: ${(e as Error).message}`;
  }
}

export function hasComposeScope(scope: string | undefined | null): boolean {
  return (scope ?? "").split(/\s+/).includes(GMAIL_COMPOSE_SCOPE);
}
