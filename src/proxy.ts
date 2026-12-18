import { NextResponse, type NextRequest } from "next/server";
import { getAuth, isAuthConfigured } from "@/lib/auth/server";

// /api/cron authenticates itself with CRON_SECRET; /api/auth is Neon Auth's own proxy.
const PUBLIC_PATHS = ["/login", "/signup", "/setup", "/manifest.webmanifest", "/icon.svg", "/api/cron"];

type Middleware = (request: NextRequest) => Promise<Response>;
let middleware: Middleware | null = null;

/**
 * Refreshes the Neon Auth session and sends signed-out visitors to /login.
 * This is an optimistic check only: every page and server action also
 * verifies the user, and Row Level Security protects the data.
 */
export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"));

  if (!isAuthConfigured() || !(process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL)) {
    if (isPublic || path.startsWith("/api/auth")) return NextResponse.next();
    return NextResponse.redirect(new URL("/setup", request.url));
  }

  middleware ??= getAuth().middleware({ loginUrl: "/login", publicRoutes: PUBLIC_PATHS }) as Middleware;
  const response = await middleware(request);
  // Remember where the visitor was going so sign-in can return them there.
  const location = response.headers.get("location");
  if (location && path !== "/" && response.status >= 300 && response.status < 400) {
    const to = new URL(location, request.url);
    if (to.origin === request.nextUrl.origin && to.pathname === "/login" && !to.searchParams.has("next")) {
      to.searchParams.set("next", path);
      response.headers.set("location", to.toString());
    }
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
