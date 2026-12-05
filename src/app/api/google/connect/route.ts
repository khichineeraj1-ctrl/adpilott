import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { appUrl } from "@/lib/server/app-url";
import { entry, readBrowserCookie, writeBrowserCookie } from "@/lib/server/browser-cookie";
import { authUrl, missingEnv } from "@/lib/server/google-ads";

/** Start Google sign-in. `?team=1` is the staff door: identity only, no Google Ads access requested. The state entry in the cookie ties the callback to this browser. */
export async function GET(request: Request) {
  if (missingEnv().length) return NextResponse.redirect(appUrl("/connections?error=not_configured", request));
  const team = new URL(request.url).searchParams.get("team") === "1";
  const state = randomBytes(16).toString("hex");
  await writeBrowserCookie({
    ...(await readBrowserCookie()),
    oauthState: entry(state, 600),
    // Remember which door they came through, for the callback.
    oauthMode: entry(team ? "team" : "client", 600),
  });
  return NextResponse.redirect(authUrl(state, team));
}
