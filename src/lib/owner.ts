import "server-only";
import { createOwnerDb } from "@/lib/db/server";

/**
 * This is a personal app: one owner. The owner is whoever OWNER_EMAILS
 * names (comma-separated, set in the hosting env, never in the repo). If it
 * is not set, the first account that ever signed in is the owner, and no one
 * else can create an account or use the app.
 */
export function ownerEmailsFromEnv(): string[] {
  return (process.env.OWNER_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** Pure rule, for tests: is this email allowed, given the configured list and the existing owner? */
export function isAllowedEmail(email: string, configured: string[], existingOwnerEmail: string | null): boolean {
  const e = email.trim().toLowerCase();
  if (configured.length > 0) return configured.includes(e);
  return existingOwnerEmail === null || existingOwnerEmail === e;
}

let cachedOwner: { email: string | null } | null = null;

/** Email of the first profile ever created (the owner when OWNER_EMAILS is unset). */
async function firstProfileEmail(): Promise<string | null> {
  if (cachedOwner?.email) return cachedOwner.email;
  const { data, error } = await createOwnerDb()
    .from("profiles")
    .select("email")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle<{ email: string | null }>();
  if (error) throw new Error(`Could not check the app owner: ${error.message}`);
  const email = data?.email?.toLowerCase() ?? null;
  cachedOwner = { email };
  return email;
}

export async function isOwnerEmail(email: string | null | undefined): Promise<boolean> {
  if (!email) return false;
  const configured = ownerEmailsFromEnv();
  if (configured.length > 0) return isAllowedEmail(email, configured, null);
  return isAllowedEmail(email, [], await firstProfileEmail());
}

/** True once every owner account exists, so the sign-up page can close. */
export async function ownerExists(): Promise<boolean> {
  const configured = ownerEmailsFromEnv();
  if (configured.length === 0) return (await firstProfileEmail()) !== null;
  if (ownerSeen) return true;
  const { data, error } = await createOwnerDb().from("profiles").select("email").in("email", configured);
  if (error) throw new Error(`Could not check the app owner: ${error.message}`);
  const have = new Set((data ?? []).map((r) => String(r.email).toLowerCase()));
  ownerSeen = configured.every((e) => have.has(e));
  return ownerSeen;
}

let ownerSeen = false;
