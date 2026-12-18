import { NextResponse } from "next/server";
import { getAuth } from "@/lib/auth/server";
import { isOwnerEmail } from "@/lib/owner";

type Ctx = { params: Promise<{ path: string[] }> };

// Proxies the browser's auth requests to Neon Auth.
export const GET = (req: Request, ctx: Ctx) => getAuth().handler().GET(req, ctx);

export async function POST(req: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  // Personal app: a sign-up straight to the auth API is refused unless it is the owner's email.
  if (path[0] === "sign-up") {
    let email: unknown = null;
    try {
      email = ((await req.clone().json()) as { email?: unknown })?.email;
    } catch {
      email = null;
    }
    if (typeof email !== "string" || !(await isOwnerEmail(email))) {
      return NextResponse.json({ code: "SIGN_UP_CLOSED", message: "This is a private app. Sign-up is closed." }, { status: 403 });
    }
  }
  return getAuth().handler().POST(req, ctx);
}
