import { canSee, getViewer } from "@/lib/server/auth";
import { syncAccounts, userDataset } from "@/lib/server/google-ads";

/**
 * Import accounts. A user syncs their own: chosen `accountIds`, or `all`.
 * An admin, or a manager for their assigned clients, can pass `userId` to refresh a client's existing accounts.
 */
export async function POST(request: Request) {
  const viewer = await getViewer();
  if (!viewer) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { accountIds?: unknown; all?: unknown; userId?: unknown } | null;

  try {
    if (typeof body?.userId === "string" && body.userId !== viewer.id) {
      if (viewer.role === "client" || !canSee(viewer, body.userId)) return Response.json({ error: "Not allowed." }, { status: 403 });
      const current = (await userDataset(body.userId))?.clients.map((c) => c.id.replace(/^g-/, ""));
      return Response.json(await syncAccounts(body.userId, current?.length ? current : "all"));
    }
    if (body?.all === true) return Response.json(await syncAccounts(viewer.id, "all"));
    const ids = Array.isArray(body?.accountIds) ? body.accountIds.filter((x): x is string => typeof x === "string") : [];
    if (!ids.length) return Response.json({ error: "Choose at least one account." }, { status: 400 });
    return Response.json(await syncAccounts(viewer.id, ids));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
