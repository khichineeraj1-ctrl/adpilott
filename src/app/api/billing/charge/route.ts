import { getViewer } from "@/lib/server/auth";
import { collect, refreshPayment } from "@/lib/server/payments";

/** Admin: collect last month's fee from a client (`userId`), or check a pending debit (`txnid`). */
export async function POST(request: Request) {
  const viewer = await getViewer();
  if (!viewer) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { userId?: unknown; txnid?: unknown } | null;
  try {
    if (typeof body?.txnid === "string") return Response.json({ payment: await refreshPayment(viewer, body.txnid) });
    if (typeof body?.userId === "string") return Response.json({ payment: await collect(viewer, body.userId) });
    return Response.json({ error: "Nothing to do." }, { status: 400 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
