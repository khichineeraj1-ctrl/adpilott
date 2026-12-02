import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { authUrl, missingEnv } from "@/lib/server/google-ads";

/** Start Google sign-in. `?team=1` is the staff door: identity only, no Google Ads access requested. The state cookie ties the callback to this browser. */
export async function GET(request: Request) {
  if (missingEnv().length) return NextResponse.redirect(new URL("/connections?error=not_configured", request.url));
  const team = new URL(request.url).searchParams.get("team") === "1";
  const state = randomBytes(16).toString("hex");
  const jar = await cookies();
  const options = { httpOnly: true, sameSite: "lax", maxAge: 600, path: "/" } as const;
  jar.set("google_oauth_state", state, options);
  // Remember which door they came through, for the callback.
  jar.set("google_oauth_mode", team ? "team" : "client", options);
  return NextResponse.redirect(authUrl(state, team));
}
