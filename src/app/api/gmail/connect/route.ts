/**
 * Starts the Gmail connection: sends the signed-in owner to Google's consent
 * screen asking for gmail.compose (create drafts), plus gmail.readonly when
 * the user chose "Allow LinkedIn job alerts" (?alerts=1).
 */
import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/data";
import { buildAuthUrl, googleConfig, GoogleOAuthError } from "@/lib/gmail/oauth";
import { newState, STATE_COOKIE, STATE_MAX_AGE } from "../state";

export async function GET(request: NextRequest) {
  const { user } = await requireUser();
  let url: string;
  const state = newState(user.id);
  try {
    url = buildAuthUrl(googleConfig(request.nextUrl.origin), state, user.email, { readAlerts: request.nextUrl.searchParams.get("alerts") === "1" });
  } catch (e) {
    const msg = e instanceof GoogleOAuthError ? e.message : "Could not start the Gmail connection.";
    return NextResponse.redirect(new URL(`/gmail?error=${encodeURIComponent(msg)}`, request.nextUrl.origin));
  }
  const res = NextResponse.redirect(url);
  res.headers.set("Cache-Control", "no-store");
  res.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/api/gmail",
    maxAge: STATE_MAX_AGE,
  });
  return res;
}
