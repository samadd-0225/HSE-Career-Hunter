import "server-only";
import { createClient } from "@supabase/supabase-js";

export function isServiceRoleConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

/**
 * Service-role client for the scheduled collector only. It bypasses RLS, so
 * every query made with it must filter by user_id explicitly. Never import
 * this from a page or a server action that a user can call.
 */
export function createAdminClient() {
  if (!isServiceRoleConfigured()) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set.");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
