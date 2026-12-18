/**
 * Google redirects here after consent. Checks the state, exchanges the code,
 * checks the drafts permission was granted, and stores the tokens encrypted.
 * Tokens are never logged or shown.
 */
import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/data";
import { fetchGmailAddress, getConnection, saveConnection } from "@/lib/gmail/client";
import { exchangeCode, googleConfig, GoogleOAuthError, hasComposeScope } from "@/lib/gmail/oauth";
import { STATE_COOKIE, stateMatches } from "../state";

export async function GET(request: NextRequest) {
  const { db, user } = await requireUser();
  const origin = request.nextUrl.origin;
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`/gmail?${q}`, origin));
    res.headers.set("Cache-Control", "no-store");
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/gmail" });
    return res;
  };
  const fail = (msg: string) => back(`error=${encodeURIComponent(msg)}`);

  const params = request.nextUrl.searchParams;
  if (!stateMatches(params.get("state"), request.cookies.get(STATE_COOKIE)?.value, user.id)) {
    return fail("The Gmail sign-in could not be verified (it expired or came from another browser). Please try again.");
  }
  const googleError = params.get("error");
  if (googleError) {
    return fail(googleError === "access_denied" ? "You cancelled the Gmail permission, so nothing was connected." : `Google returned an error: ${googleError.slice(0, 80)}.`);
  }
  const code = params.get("code");
  if (!code || code.length > 2048) return fail("Google did not return an authorisation code.");

  try {
    const tokens = await exchangeCode(googleConfig(origin), code);
    if (!hasComposeScope(tokens.scope)) {
      return fail("The drafts permission was not ticked on Google's screen. Connect again and allow \"Manage drafts and send emails\" (the app only creates drafts).");
    }
    const existing = await getConnection(db, user.id);
    const email = await fetchGmailAddress(tokens.access_token);
    await saveConnection(db, user.id, tokens, email, existing);
  } catch (e) {
    const msg = e instanceof GoogleOAuthError ? e.message : "Could not finish connecting Gmail.";
    if (!(e instanceof GoogleOAuthError)) console.error("Gmail callback failed:", (e as Error).message);
    return fail(msg);
  }
  return back("connected=1");
}
