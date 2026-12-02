import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { startSession } from "@/lib/server/auth";
import { completeSignIn } from "@/lib/server/google-ads";

/** Google redirects here after the person approves (or declines). Signs them in and sends them on to import their accounts. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const fail = (error: string) => NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(error)}`, request.url));

  const jar = await cookies();
  const expected = jar.get("google_oauth_state")?.value;
  jar.delete("google_oauth_state");
  const team = jar.get("google_oauth_mode")?.value === "team";
  jar.delete("google_oauth_mode");

  if (url.searchParams.get("error")) return fail("declined");
  if (!expected || url.searchParams.get("state") !== expected) return fail("state");
  const code = url.searchParams.get("code");
  if (!code) return fail("declined");

  try {
    const user = await completeSignIn(code, team);
    await startSession(user.id);
    if (team) return NextResponse.redirect(new URL("/", request.url));
    // New clients pick a plan first; everyone else goes straight to their accounts.
    return NextResponse.redirect(new URL(user.plan ? "/connections" : "/billing", request.url));
  } catch (e) {
    return fail((e as Error).message);
  }
}
