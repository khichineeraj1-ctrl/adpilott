import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { BillingPanel, type ClientBilling } from "@/components/BillingPanel";
import { billingSummary } from "@/lib/billing";
import { getUser, getViewer } from "@/lib/server/auth";
import { authEnabled, listSignups, userDataset } from "@/lib/server/google-ads";
import { gatewayReady, paymentsFor } from "@/lib/server/payments";
import { payuMode } from "@/lib/server/payu";

async function Status() {
  await connection();
  const viewer = authEnabled() ? await getViewer() : null;
  if (viewer?.role === "manager") redirect("/"); // billing is for admins and the client themselves

  const payments = viewer ? await paymentsFor(viewer) : [];

  // Admin: one row per client login, with what they owe.
  let clients: ClientBilling[] = [];
  if (viewer?.role === "admin") {
    clients = (await listSignups())
      .filter((s) => s.role === "client")
      .map((s) => ({
        id: s.id,
        name: s.name ?? s.email,
        email: s.email,
        plan: s.plan,
        paymentMethod: s.paymentMethod,
        paymentStatus: s.paymentStatus,
        accounts: s.accounts.length,
        summary: s.plan ? billingSummary(s.plan, s.campaigns) : null,
      }))
      // Attach the latest payment for the month being collected, if any.
      .map((c) => ({ ...c, payment: payments.find((p) => p.userId === c.id && p.month === c.summary?.previousMonthKey) ?? null }));
  }

  const [user, own] = await Promise.all([viewer ? getUser(viewer.id) : undefined, viewer ? userDataset(viewer.id) : null]);
  const spend = own ? billingSummary("managed", own.campaigns) : null;

  return (
    <BillingPanel
      me={{
        plan: user?.plan ?? null,
        paymentMethod: user?.paymentMethod ?? null,
        paymentStatus: user?.paymentStatus ?? null,
        summary: user?.plan && own ? billingSummary(user.plan, own.campaigns) : null,
        monthlySpend: spend ? Math.max(spend.projectedSpend, spend.previousSpend) : null,
        hasAccounts: Boolean(own),
        phone: user?.phone ?? "",
        mandateCap: user?.mandateCap ?? null,
      }}
      clients={clients}
      payments={viewer?.role === "client" ? payments : []}
      gatewayReady={gatewayReady()}
      gatewayMode={payuMode()}
    />
  );
}

export default function BillingPage() {
  return (
    <Suspense>
      <Status />
    </Suspense>
  );
}
