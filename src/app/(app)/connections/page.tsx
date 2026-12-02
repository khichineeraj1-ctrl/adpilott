import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ConnectionsPanel } from "@/components/ConnectionsPanel";
import { getUser, getViewer } from "@/lib/server/auth";
import { authEnabled, listSignups, missingEnv, redirectUri, userDataset } from "@/lib/server/google-ads";

/** Connection status is read per request, so it streams in behind its own boundary. */
async function Status() {
  await connection();
  const viewer = authEnabled() ? await getViewer() : null;
  if (viewer?.role === "manager") redirect("/"); // managers have no accounts of their own to connect
  const [user, own, signups] = await Promise.all([
    viewer ? getUser(viewer.id) : undefined,
    viewer ? userDataset(viewer.id) : null,
    viewer?.role === "admin" ? listSignups() : [],
  ]);
  return (
    <ConnectionsPanel
      google={{
        missingEnv: missingEnv(),
        redirectUri: redirectUri(),
        signupUrl: redirectUri().replace("/api/google/callback", "/login"),
        connectedAt: user?.refreshToken ? user.createdAt : null,
        syncedAt: own?.syncedAt ?? null,
        syncedIds: own?.clients.map((c) => c.id.replace(/^g-/, "")) ?? [],
      }}
      signups={signups.filter((s) => s.id !== viewer?.id)}
    />
  );
}

export default function ConnectionsPage() {
  return (
    <Suspense>
      <Status />
    </Suspense>
  );
}
