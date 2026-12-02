import { getViewer } from "@/lib/server/auth";
import { listAccounts } from "@/lib/server/google-ads";

export async function GET() {
  const viewer = await getViewer();
  if (!viewer) return Response.json({ error: "Sign in first." }, { status: 401 });
  try {
    return Response.json(await listAccounts(viewer.id));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
