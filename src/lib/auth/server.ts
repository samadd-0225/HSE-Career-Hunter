import "server-only";
import { createNeonAuth } from "@neon/auth/next/server";

type NeonAuth = ReturnType<typeof createNeonAuth>;

export function isAuthConfigured(): boolean {
  return !!process.env.NEON_AUTH_BASE_URL?.trim() && (process.env.NEON_AUTH_COOKIE_SECRET?.trim().length ?? 0) >= 32;
}

const globalForAuth = globalThis as unknown as { __hseNeonAuth?: NeonAuth };

/**
 * Neon Auth (managed Better Auth). Created on first use rather than at
 * import, so `next build` works before the secrets are set; pages send
 * visitors to /setup until they are.
 */
export function getAuth(): NeonAuth {
  if (!isAuthConfigured()) throw new Error("Neon Auth is not configured: set NEON_AUTH_BASE_URL and NEON_AUTH_COOKIE_SECRET (32+ characters).");
  if (!globalForAuth.__hseNeonAuth) {
    globalForAuth.__hseNeonAuth = createNeonAuth({
      baseUrl: process.env.NEON_AUTH_BASE_URL!.trim().replace(/\/$/, ""),
      cookies: { secret: process.env.NEON_AUTH_COOKIE_SECRET!.trim() },
    });
  }
  return globalForAuth.__hseNeonAuth;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
}

/** The signed-in user, or null. Never throws for a missing session. */
export async function getSessionUser(): Promise<SessionUser | null> {
  if (!isAuthConfigured()) return null;
  const { data } = await getAuth().getSession();
  const user = data?.user;
  if (!user?.id) return null;
  return { id: user.id, email: user.email, name: user.name ?? null };
}
