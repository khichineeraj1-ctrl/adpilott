import { cookies } from "next/headers";

/**
 * Everything AdPilot keeps in the browser lives in one cookie named `__session`.
 * Firebase Hosting, which serves the app on its custom domain, strips every other
 * cookie before the request reaches Cloud Run.
 *
 * The cookie holds named entries, each with its own expiry (unix seconds).
 */
const NAME = "__session";

export type CookieBag = Record<string, { v: string; exp: number }>;

const now = () => Math.floor(Date.now() / 1000);

/** The unexpired entries in the browser's cookie. */
export async function readBrowserCookie(): Promise<CookieBag> {
  const raw = (await cookies()).get(NAME)?.value;
  if (!raw) return {};
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString()) as CookieBag;
    const t = now();
    return Object.fromEntries(
      Object.entries(parsed).filter(([, e]) => e && typeof e.v === "string" && typeof e.exp === "number" && e.exp > t),
    );
  } catch {
    return {};
  }
}

/** Replace the browser's cookie with these entries (or remove it when there are none). Route Handlers and Server Functions only. */
export async function writeBrowserCookie(bag: CookieBag) {
  const jar = await cookies();
  const t = now();
  const live = Object.fromEntries(Object.entries(bag).filter(([, e]) => e.exp > t));
  const exps = Object.values(live).map((e) => e.exp);
  if (!exps.length) {
    jar.delete(NAME);
    return;
  }
  jar.set(NAME, Buffer.from(JSON.stringify(live)).toString("base64url"), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: Math.max(...exps) - t,
    path: "/",
  });
}

/** An entry that expires `seconds` from now. */
export const entry = (v: string, seconds: number) => ({ v, exp: now() + seconds });
