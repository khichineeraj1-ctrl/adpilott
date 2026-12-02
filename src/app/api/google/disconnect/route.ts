import { endSession, getViewer } from "@/lib/server/auth";
import { disconnect } from "@/lib/server/google-ads";

/** Remove the signed-in person's Google access and imported data, and sign them out. Does not revoke the grant at Google. */
export async function POST() {
  const viewer = await getViewer();
  if (!viewer) return Response.json({ error: "Sign in first." }, { status: 401 });
  await disconnect(viewer.id);
  await endSession();
  return Response.json({ ok: true });
}
