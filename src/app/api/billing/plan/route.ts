import { getViewer, updateUser } from "@/lib/server/auth";

/** Choose or change a plan. Clients set their own; an admin can set a client's by passing `userId`. */
export async function POST(request: Request) {
  const viewer = await getViewer();
  if (!viewer) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { plan?: unknown; userId?: unknown } | null;
  if (body?.plan !== "managed" && body?.plan !== "self") return Response.json({ error: "Unknown plan." }, { status: 400 });

  let target = viewer.id;
  if (typeof body.userId === "string" && body.userId !== viewer.id) {
    if (viewer.role !== "admin") return Response.json({ error: "Not allowed." }, { status: 403 });
    target = body.userId;
  }
  await updateUser(target, { plan: body.plan, planSince: new Date().toISOString() });
  return Response.json({ ok: true });
}
