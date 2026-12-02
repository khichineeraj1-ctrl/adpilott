import { getViewer } from "@/lib/server/auth";
import { applyRecommendation } from "@/lib/server/google-ads";

/** Push the selected changes of one recommendation to Google Ads. */
export async function POST(request: Request) {
  const viewer = await getViewer();
  if (!viewer) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { recId?: unknown; indexes?: unknown } | null;
  const indexes = Array.isArray(body?.indexes) ? body.indexes.filter((n): n is number => Number.isInteger(n)) : [];
  if (typeof body?.recId !== "string" || !indexes.length) {
    return Response.json({ error: "Choose at least one change to apply." }, { status: 400 });
  }
  try {
    return Response.json(await applyRecommendation(viewer, body.recId, indexes));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
