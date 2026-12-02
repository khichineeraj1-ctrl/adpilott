import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AdminPanel, type AdminClient } from "@/components/AdminPanel";
import { billingSummary } from "@/lib/billing";
import { buildRecommendations, healthScore } from "@/lib/recommendations";
import { getTeam, getViewer, ownerEmails } from "@/lib/server/auth";
import { activityFor, authEnabled, listSignups, missingEnv } from "@/lib/server/google-ads";
import { paymentsFor } from "@/lib/server/payments";
import { payuMissingEnv, payuMode } from "@/lib/server/payu";

/** The agency's control room: setup status, every client login, the team, and recent changes. Admins only. */
async function Panel() {
  await connection();
  const enabled = authEnabled();
  const viewer = enabled ? await getViewer() : null;
  if (enabled && viewer?.role !== "admin") redirect("/");

  const signups = viewer ? await listSignups() : [];
  const [activity, payments] = viewer ? await Promise.all([activityFor(viewer), paymentsFor(viewer)]) : [[], []];

  const clients: AdminClient[] = signups
    .filter((s) => s.role === "client")
    .map((s) => {
      // Recommendations are recomputed from each client's own synced data.
      const clientIds = [...new Set(s.campaigns.map((c) => c.clientId))];
      const recs = buildRecommendations({
        clients: clientIds.map((id) => ({ id, name: id, industry: "", tier: "Small business" as const, monthlyBudget: 0, northStar: "sales" as const })),
        campaigns: s.campaigns,
      });
      const summary = s.plan ? billingSummary(s.plan, s.campaigns) : billingSummary("managed", s.campaigns);
      return {
        id: s.id,
        name: s.name ?? s.email,
        email: s.email,
        plan: s.plan,
        accounts: s.accounts,
        firstClientId: clientIds[0] ?? null,
        campaigns: s.campaigns.length,
        openActions: recs.length,
        critical: recs.filter((r) => r.severity === "critical").length,
        health: s.campaigns.length ? healthScore(recs) : null,
        projectedSpend: summary?.projectedSpend ?? null,
        projectedFee: s.plan && summary ? summary.projectedFee.amount : null,
        connected: s.connected,
        paymentMethod: s.paymentMethod,
        paymentStatus: s.paymentStatus,
        lastPayment: payments.find((p) => p.userId === s.id)?.status ?? null,
        joinedAt: s.joinedAt,
        syncedAt: s.syncedAt,
      };
    });

  // The team: owners from configuration, people added here, and anyone else who currently holds a staff role.
  const owners = ownerEmails();
  const members = viewer ? await getTeam() : [];
  const staff = signups.filter((s) => s.role !== "client");
  const emails = [...new Set([...owners, ...members.map((m) => m.email), ...staff.map((s) => s.email)])];
  const team = emails.map((email) => {
    const member = members.find((m) => m.email === email);
    const account = signups.find((s) => s.email === email);
    const fixed = owners.includes(email) || !member; // set in configuration, or the first-ever sign-in
    return {
      email,
      name: account?.name ?? null,
      role: fixed ? ("admin" as const) : member!.role,
      clients: fixed ? ("all" as const) : member!.clients,
      signedIn: Boolean(account),
      fixed,
    };
  });

  return (
    <AdminPanel
      setup={{
        googleMissing: missingEnv(),
        payuMissing: payuMissingEnv(),
        payuMode: payuMode(),
        adminsListed: owners.length > 0,
        teamSignInUrl: `${process.env.APP_URL ?? "http://localhost:3000"}/login`,
        signupUrl: `${process.env.APP_URL ?? "http://localhost:3000"}/login`,
      }}
      clients={clients}
      team={team}
      canEdit={Boolean(viewer)}
      activity={activity.slice(0, 8).map((a) => ({ at: a.at, by: a.by, client: a.client, campaign: a.campaign, text: `${a.action} ${a.item}`, from: a.from, to: a.to, ok: a.ok }))}
    />
  );
}

export default function AdminPage() {
  return (
    <Suspense>
      <Panel />
    </Suspense>
  );
}
