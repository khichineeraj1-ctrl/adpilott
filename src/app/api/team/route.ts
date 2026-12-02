import { getUsers, getViewer, ownerEmails, removeTeamMember, saveTeamMember } from "@/lib/server/auth";

/** Admin: add or update a team member, or remove one. */
export async function POST(request: Request) {
  const viewer = await getViewer();
  if (viewer?.role !== "admin") return Response.json({ error: "Only an admin can manage the team." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { action?: unknown; email?: unknown; role?: unknown; clients?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return Response.json({ error: "Enter a valid email address." }, { status: 400 });
  if (ownerEmails().includes(email)) return Response.json({ error: "This person is an owner set in configuration and cannot be changed here." }, { status: 400 });

  if (body?.action === "remove") {
    if (email === viewer.email) return Response.json({ error: "You cannot remove yourself." }, { status: 400 });
    await removeTeamMember(email);
    return Response.json({ ok: true });
  }

  if (body?.role !== "admin" && body?.role !== "manager") return Response.json({ error: "Choose a role." }, { status: 400 });
  // Only real client logins can be assigned.
  const known = new Set((await getUsers()).map((u) => u.id));
  const clients = body.clients === "all" ? "all" : Array.isArray(body.clients) ? body.clients.filter((c): c is string => typeof c === "string" && known.has(c)) : [];
  await saveTeamMember({ email, role: body.role, clients: body.role === "admin" ? "all" : clients, addedAt: new Date().toISOString(), addedBy: viewer.email });
  return Response.json({ ok: true });
}
