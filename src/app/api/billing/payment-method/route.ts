import { getViewer, updateUser } from "@/lib/server/auth";
import { gatewayReady, startSetup } from "@/lib/server/payments";

/**
 * Start card or NACH auto-pay setup. Returns a signed form for the browser to
 * post to PayU, where the client enters their card or bank details. Those
 * details never reach this app.
 */
export async function POST(request: Request) {
  const viewer = await getViewer();
  if (!viewer) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { method?: unknown; phone?: unknown } | null;
  if (body?.method !== "card" && body?.method !== "nach") return Response.json({ error: "Choose card or NACH." }, { status: 400 });

  if (!gatewayReady()) {
    await updateUser(viewer.id, { paymentMethod: body.method, paymentStatus: "pending" });
    return Response.json({ ok: true, gateway: false });
  }
  const phone = typeof body.phone === "string" ? body.phone.replace(/\D/g, "").slice(-10) : "";
  if (phone.length !== 10) return Response.json({ error: "Enter a 10-digit mobile number. Your bank uses it to confirm the mandate." }, { status: 400 });
  try {
    return Response.json({ ok: true, gateway: true, form: await startSetup(viewer, body.method, phone) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
