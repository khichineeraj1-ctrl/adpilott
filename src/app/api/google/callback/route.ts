import { NextResponse } from "next/server";
import { appUrl } from "@/lib/server/app-url";
import { startSession } from "@/lib/server/auth";
import { readBrowserCookie, writeBrowserCookie } from "@/lib/server/browser-cookie";
import { completeSignIn } from "@/lib/server/google-ads";

/** Google redirects here after the person approves (or declines). Signs them in and sends them on to import their accounts. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const fail = (error: string) => NextResponse.redirect(appUrl(`/login?error=${encodeURIComponent(error)}`, request));

  // Use up the handshake entries; startSession below replaces the whole cookie on success.
  const { oauthState, oauthMode, ...rest } = await readBrowserCookie();
  await writeBrowserCookie(rest);
  const expected = oauthState?.v;
  const team = oauthMode?.v === "team";

  if (url.searchParams.get("error")) return fail("declined");
  if (!expected || url.searchParams.get("state") !== expected) return fail("state");
  const code = url.searchParams.get("code");
  if (!code) return fail("declined");

  try {
    const user = await completeSignIn(code, team);
    await startSession(user.id);
    if (team) return NextResponse.redirect(appUrl("/", request));
    // New clients pick a plan first; everyone else goes straight to their accounts.
    return NextResponse.redirect(appUrl(user.plan ? "/connections" : "/billing", request));
  } catch (e) {
    return fail((e as Error).message);
  }
}
