import { NextResponse } from "next/server";
import { completeSetup } from "@/lib/server/payments";

/**
 * PayU posts the customer back here after mandate registration, successful or
 * not. The post comes from PayU's site so there is no session to rely on: the
 * result is trusted only if its signature and transaction id check out.
 */
export async function POST(request: Request) {
  const form = await request.formData();
  const fields: Record<string, string> = {};
  for (const [k, v] of form) if (typeof v === "string") fields[k] = v;

  let outcome = "failed";
  try {
    const result = await completeSetup(fields);
    outcome = result.ok ? "success" : result.reason === "signature" ? "unverified" : "failed";
  } catch {
    outcome = "failed";
  }
  // 303 so the browser follows with a GET.
  return NextResponse.redirect(new URL(`/billing?payment=${outcome}`, process.env.APP_URL ?? request.url), 303);
}
