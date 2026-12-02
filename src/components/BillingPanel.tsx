"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, CircleAlert, CreditCard, Landmark, LoaderCircle } from "lucide-react";
import { BREAKEVEN_SPEND, feeFor, PLANS, type BillingSummary, type Fee, type PaymentMethod, type Plan } from "@/lib/billing";
import { money, pct } from "@/lib/metrics";
import { useData } from "./DataProvider";
import { PageHeader } from "./ui";

export interface ClientBilling {
  id: string;
  name: string;
  email: string;
  plan: Plan | null;
  paymentMethod: PaymentMethod | null;
  paymentStatus: "pending" | "active" | null;
  accounts: number;
  summary: BillingSummary | null;
  /** The payment for the month now being collected, if one has been started. */
  payment?: PaymentRow | null;
}

export interface PaymentRow {
  txnid: string;
  userId: string;
  month: string;
  monthLabel: string;
  amount: number;
  status: "notified" | "pending" | "captured" | "failed";
  debitDate?: string;
  at: string;
  message?: string;
}

const PAYMENT_STATUS: Record<PaymentRow["status"], { label: string; cls: string }> = {
  captured: { label: "Paid", cls: "bg-good-soft text-good" },
  pending: { label: "Processing", cls: "bg-warn-soft text-warn" },
  notified: { label: "Bank notified", cls: "bg-warn-soft text-warn" },
  failed: { label: "Failed", cls: "bg-bad-soft text-bad" },
};

const RETURN_NOTE: Record<string, { ok: boolean; text: string }> = {
  success: { ok: true, text: "Auto-pay is set up. Your monthly fee will be collected automatically." },
  failed: { ok: false, text: "Auto-pay setup did not complete. Nothing has been set up; you can try again." },
  unverified: { ok: false, text: "We could not verify the response from PayU, so auto-pay was not activated. Please try again." },
};

interface Me {
  plan: Plan | null;
  paymentMethod: PaymentMethod | null;
  paymentStatus: "pending" | "active" | null;
  summary: BillingSummary | null;
  /** A representative month of this client's spend, to pre-fill the estimator. */
  monthlySpend: number | null;
  hasAccounts: boolean;
  phone: string;
  /** The most one automatic debit may be, once auto-pay is active. */
  mandateCap: number | null;
}

const BASIS: Record<Fee["basis"], string> = {
  fixed: "Fixed monthly fee",
  minimum: `Minimum fee applies (10% of spend is under ${money(PLANS.managed.minimum)})`,
  percent: "10% of ad spend",
};

const METHOD: Record<PaymentMethod, { label: string; note: string; Icon: typeof CreditCard }> = {
  card: { label: "Credit card", note: "Charged automatically each month", Icon: CreditCard },
  nach: { label: "NACH mandate", note: "Auto-debit from your bank account each month", Icon: Landmark },
};

export function BillingPanel({ me, clients, payments, gatewayReady, gatewayMode }: { me: Me; clients: ClientBilling[]; payments: PaymentRow[]; gatewayReady: boolean; gatewayMode: "test" | "live" }) {
  const router = useRouter();
  const { viewer } = useData();
  const isAdmin = viewer?.role === "admin";
  const isClient = viewer?.role === "client";

  const [spend, setSpend] = useState(me.monthlySpend ? Math.min(5_000_000, Math.round(me.monthlySpend / 50_000) * 50_000) : 800_000);
  const returned = RETURN_NOTE[useSearchParams().get("payment") ?? ""];
  const [phone, setPhone] = useState(me.phone);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function post(url: string, body: unknown, label: string) {
    setBusy(label);
    setError(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      return data;
    } catch (e) {
      setError((e as Error).message || "Something went wrong.");
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function collect(body: { userId?: string; txnid?: string }, label: string) {
    const data = await post("/api/billing/charge", body, label);
    if (data) router.refresh();
  }

  async function choosePlan(plan: Plan, userId?: string) {
    const ok = await post("/api/billing/plan", { plan, userId }, userId ?? plan);
    if (!ok) return;
    // A brand-new client goes on to import their accounts.
    if (!userId && !me.hasAccounts) router.push("/connections");
    else router.refresh();
  }

  async function choosePayment(method: PaymentMethod) {
    const data = await post("/api/billing/payment-method", { method, phone }, method);
    if (!data) return;
    if (data.form) {
      // Hand over to PayU's page, where the card or bank details are entered.
      const form = document.createElement("form");
      form.method = "POST";
      form.action = data.form.action;
      for (const [name, value] of Object.entries(data.form.fields as Record<string, string>)) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.appendChild(input);
      }
      document.body.appendChild(form);
      form.submit();
    } else {
      setNotice(`Saved: you will pay by ${METHOD[method].label.toLowerCase()}. We will ask for the details when online payments open; nothing is charged until then.`);
      router.refresh();
    }
  }

  const managed = feeFor("managed", spend);
  const self = feeFor("self", spend);
  const sliderMax = 5_000_000;

  return (
    <>
      <PageHeader
        title="Billing"
        subtitle={isAdmin ? "What each client is on and what they owe this month." : "Your plan, this month's charge and how you pay."}
        showRange={false}
      />

      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-bad/30 bg-bad-soft px-4 py-3 text-[13px] text-bad">
          <CircleAlert size={16} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}
      {notice && <div role="status" className="mb-4 rounded-xl border border-good/30 bg-good-soft px-4 py-3 text-[13px] text-good">{notice}</div>}
      {returned && !notice && !error && (
        <div role="status" className={`mb-4 rounded-xl border px-4 py-3 text-[13px] ${returned.ok ? "border-good/30 bg-good-soft text-good" : "border-bad/30 bg-bad-soft text-bad"}`}>{returned.text}</div>
      )}
      {!viewer && (
        <div className="mb-4 rounded-xl border border-line bg-page px-4 py-3 text-[13px] text-ink-2">
          Preview. Sign-in is not set up yet, so plans cannot be chosen here; this is what a client will see.
        </div>
      )}

      {isAdmin && <AdminTable clients={clients} busy={busy} onPlan={choosePlan} onCollect={collect} gatewayReady={gatewayReady} gatewayMode={gatewayMode} />}

      {isClient && me.plan && me.summary && (
        <section className="card mb-6 grid gap-6 px-5 py-5 lg:grid-cols-2">
          <div>
            <div className="text-[13px] text-ink-2">Estimated charge for {me.summary.month}</div>
            <div className="num mt-1 text-[34px] font-medium leading-none tracking-tight">{money(me.summary.projectedFee.amount)}</div>
            <div className="mt-2 text-[13px] text-ink-2">{BASIS[me.summary.projectedFee.basis]} · before tax</div>
            {me.plan === "managed" && (
              <FeeBar spend={me.summary.projectedSpend} />
            )}
          </div>
          <dl className="space-y-2.5 text-[13.5px]">
            <Line label="Plan" value={PLANS[me.plan].name} />
            {me.plan === "managed" && (
              <>
                <Line label={`Ad spend so far (day ${me.summary.daysElapsed} of ${me.summary.daysInMonth})`} value={money(me.summary.spendToDate)} />
                <Line label="Projected ad spend this month" value={money(me.summary.projectedSpend)} />
                <Line label="10% of projected spend" value={money(me.summary.projectedSpend * 0.1)} />
              </>
            )}
            <Line label={`${me.summary.previousMonth} charge`} value={`${money(me.summary.previousFee.amount)}${me.plan === "managed" ? ` on ${money(me.summary.previousSpend)} spend` : ""}`} />
          </dl>
        </section>
      )}
      {isClient && me.plan && !me.summary && (
        <div className="card mb-6 px-5 py-5 text-[13.5px] text-ink-2">
          You are on <b className="font-medium text-ink">{PLANS[me.plan].name}</b>. Your charge appears here once your Google Ads accounts are imported.
        </div>
      )}

      {!isAdmin && (
        <>
          <h2 className="mb-3 text-[15px] font-semibold">{me.plan ? "Your plan" : "Choose how you want to work with us"}</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {(["managed", "self"] as const).map((key) => {
              const plan = PLANS[key];
              const current = me.plan === key;
              return (
                <section key={key} className={`card flex flex-col px-6 py-6 ${current ? "ring-2 ring-brand" : ""}`}>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[18px] font-medium">{plan.name}</h3>
                    {current && <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[12px] font-medium text-brand">Current plan</span>}
                  </div>
                  <p className="mt-1 text-[13.5px] text-ink-2">{plan.tagline}</p>
                  <div className="mt-4">
                    <span className="num text-[26px] font-medium tracking-tight">{plan.price}</span>
                    <div className="text-[13px] text-ink-2">{plan.priceNote}</div>
                  </div>
                  <ul className="mt-4 flex-1 space-y-2">
                    {plan.features.map((f) => (
                      <li key={f} className="flex gap-2 text-[13.5px]">
                        <Check size={16} className="mt-0.5 shrink-0 text-good" /> {f}
                      </li>
                    ))}
                  </ul>
                  {isClient && !current && (
                    <button
                      onClick={() => choosePlan(key)}
                      disabled={busy !== null}
                      className="mt-5 inline-flex items-center justify-center gap-2 rounded-full bg-brand px-5 py-2.5 text-[14px] font-medium text-white hover:brightness-95 disabled:opacity-50"
                    >
                      {busy === key && <LoaderCircle size={15} className="animate-spin" />}
                      {me.plan ? `Switch to ${plan.name}` : `Choose ${plan.name}`}
                    </button>
                  )}
                </section>
              );
            })}
          </div>

          <section className="card mt-4 px-6 py-5">
            <h2 className="text-[15px] font-semibold">Estimate your monthly fee</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-2">Drag to your monthly ad spend{me.monthlySpend ? "; it starts at yours" : ""}.</p>
            <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_320px]">
              <div>
                <div className="num text-[22px] font-medium tracking-tight">{money(spend)} <span className="text-[13px] font-normal text-ink-2">ad spend a month</span></div>
                <input
                  type="range"
                  min={0}
                  max={sliderMax}
                  step={50_000}
                  value={spend}
                  onChange={(e) => setSpend(Number(e.target.value))}
                  aria-label="Monthly ad spend"
                  className="mt-3 w-full accent-[var(--color-brand)]"
                />
                <div className="relative mt-1 h-5 text-[12px] text-ink-2">
                  <span className="absolute left-0">₹0</span>
                  <span className="absolute -translate-x-1/2" style={{ left: `${(BREAKEVEN_SPEND / sliderMax) * 100}%` }}>
                    {money(BREAKEVEN_SPEND)}
                  </span>
                  <span className="absolute right-0">{money(sliderMax)}</span>
                </div>
                <p className="mt-2 text-[12.5px] text-ink-2">
                  Up to {money(BREAKEVEN_SPEND)} of spend, Campaign Assist costs the {money(PLANS.managed.minimum)} minimum. Above that it is 10% of spend.
                </p>
              </div>
              <div className="space-y-3">
                {([["managed", managed], ["self", self]] as const).map(([key, fee]) => (
                  <div key={key} className="flex items-baseline justify-between gap-3 border-b border-line pb-3 last:border-b-0">
                    <div>
                      <div className="text-[13.5px] font-medium">{PLANS[key].name}</div>
                      <div className="text-[12px] text-ink-2">
                        {fee.basis === "percent" ? "10% of spend" : fee.basis === "minimum" ? "Minimum fee" : "Fixed fee"}
                        {key === "managed" && spend > 0 && ` · ${pct((fee.amount / spend) * 100, 1)} of spend`}
                      </div>
                    </div>
                    <div className="num text-[20px] font-medium tracking-tight">{money(fee.amount)}</div>
                  </div>
                ))}
                <p className="text-[12px] text-ink-2">Per month, before tax.</p>
              </div>
            </div>
          </section>
        </>
      )}

      {isClient && me.plan && (
        <section className="card mt-4 px-6 py-5">
          <h2 className="text-[15px] font-semibold">How you pay</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-2">
            The fee is collected automatically once a month.
            {gatewayReady
              ? " You enter your card or bank details on PayU's secure page; we never see them. Setting up charges ₹1 once."
              : " Online payments are not open yet: choose your method now and we will ask for the details when they are. Nothing is charged until then."}
          </p>
          {me.plan === "managed" && (
            <p className="mt-2 rounded-xl bg-page px-3 py-2 text-[12.5px] text-ink-2">
              For Campaign Assist we recommend NACH. Banks ask for an OTP on every card auto-debit above ₹15,000, so card payments of this size cannot run unattended.
            </p>
          )}
          {gatewayReady && me.paymentStatus !== "active" && (
            <label className="mt-4 block max-w-xs text-[13px]">
              <span className="text-ink-2">Mobile number (your bank confirms the mandate on it)</span>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                inputMode="numeric"
                autoComplete="tel-national"
                placeholder="10-digit mobile number"
                className="mt-1 w-full rounded-full border border-line-strong bg-surface px-4 py-2 text-[14px]"
              />
            </label>
          )}
          {me.paymentStatus === "active" && me.mandateCap && (
            <p className="mt-2 text-[12.5px] text-ink-2">You have authorised automatic debits of up to {money(me.mandateCap)} a month.</p>
          )}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {(Object.keys(METHOD) as PaymentMethod[]).map((m) => {
              const { label, note, Icon } = METHOD[m];
              const chosen = me.paymentMethod === m;
              return (
                <button
                  key={m}
                  onClick={() => choosePayment(m)}
                  disabled={busy !== null}
                  aria-pressed={chosen}
                  className={`flex items-center gap-3 rounded-2xl border px-4 py-3.5 text-left transition-colors disabled:opacity-60 ${chosen ? "border-brand bg-brand-soft/50 ring-1 ring-brand" : "border-line-strong hover:bg-page"}`}
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
                    {busy === m ? <LoaderCircle size={18} className="animate-spin" /> : <Icon size={18} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium">{label}</span>
                    <span className="block text-[12.5px] text-ink-2">{note}</span>
                  </span>
                  {chosen && (
                    <span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${me.paymentStatus === "active" ? "bg-good-soft text-good" : "bg-warn-soft text-warn"}`}>
                      {me.paymentStatus === "active" ? "Active" : "Details pending"}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {isClient && payments.length > 0 && (
        <section className="card mt-4 overflow-x-auto">
          <h2 className="border-b border-line px-6 py-3.5 text-[15px] font-semibold">Payments</h2>
          <table className="w-full text-[13px]">
            <tbody>
              {payments.map((p) => (
                <tr key={p.txnid} className="border-b border-line last:border-b-0">
                  <td className="py-3 pl-6 pr-3 font-medium">{p.monthLabel} fee</td>
                  <td className="num px-3 py-3 text-right">{money(p.amount)}</td>
                  <td className="px-3 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${PAYMENT_STATUS[p.status].cls}`}>{PAYMENT_STATUS[p.status].label}</span>
                    {p.status === "notified" && p.debitDate && <span className="ml-2 text-[12px] text-ink-2">debit on or after {p.debitDate}</span>}
                  </td>
                  <td className="num py-3 pl-3 pr-6 text-right text-ink-2">{new Date(p.at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line pb-2.5 last:border-b-0">
      <dt className="text-ink-2">{label}</dt>
      <dd className="num text-right font-medium">{value}</dd>
    </div>
  );
}

/** Where this month's spend sits against the point at which 10% overtakes the minimum. */
function FeeBar({ spend }: { spend: number }) {
  const max = Math.max(BREAKEVEN_SPEND * 2, spend * 1.15);
  return (
    <div className="mt-5">
      <div className="relative h-2 rounded-full bg-line">
        <div className="h-2 rounded-full bg-brand" style={{ width: `${Math.min(100, (spend / max) * 100)}%` }} />
        <div className="absolute -top-1 h-4 w-0.5 rounded bg-ink" style={{ left: `${(BREAKEVEN_SPEND / max) * 100}%` }} />
      </div>
      <div className="relative mt-1.5 h-4 text-[12px] text-ink-2">
        <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${(BREAKEVEN_SPEND / max) * 100}%` }}>
          10% takes over at {money(BREAKEVEN_SPEND)} spend
        </span>
      </div>
    </div>
  );
}

function AdminTable({
  clients,
  busy,
  onPlan,
  onCollect,
  gatewayReady,
  gatewayMode,
}: {
  clients: ClientBilling[];
  busy: string | null;
  onPlan: (plan: Plan, userId: string) => void;
  onCollect: (body: { userId?: string; txnid?: string }, label: string) => void;
  gatewayReady: boolean;
  gatewayMode: "test" | "live";
}) {
  const billed = clients.filter((c) => c.summary);
  const thisMonth = billed.reduce((a, c) => a + c.summary!.projectedFee.amount, 0);
  const lastMonth = billed.reduce((a, c) => a + c.summary!.previousFee.amount, 0);
  const noPlan = clients.filter((c) => !c.plan).length;
  const noPayment = clients.filter((c) => c.plan && c.paymentStatus !== "active").length;

  return (
    <>
      <section className="card mb-6 grid grid-cols-2 divide-line md:grid-cols-4 md:divide-x">
        {[
          ["Projected fees this month", money(thisMonth), "before tax"],
          ["Fees last month", money(lastMonth), "before tax"],
          ["Clients without a plan", String(noPlan), noPlan ? "cannot be billed yet" : "all set"],
          ["Payment not set up", String(noPayment), noPayment ? "card or NACH not active" : "all set"],
        ].map(([label, value, note]) => (
          <div key={label} className="px-5 py-4">
            <div className="text-[13px] text-ink-2">{label}</div>
            <div className="num mt-1 text-[24px] font-medium leading-tight tracking-tight">{value}</div>
            <div className="mt-1 text-[12px] text-ink-3">{note}</div>
          </div>
        ))}
      </section>

      <p className="mb-3 text-[12.5px] text-ink-2">
        {gatewayReady
          ? `PayU is connected in ${gatewayMode} mode${gatewayMode === "test" ? ": no real money moves" : ""}. Collecting is manual: use the button on each client once last month has closed.`
          : "PayU is not connected yet (PAYU_KEY and PAYU_SALT are not set), so fees cannot be collected from here."}
      </p>
      <section className="card overflow-x-auto">
        {clients.length === 0 ? (
          <p className="px-5 py-8 text-center text-[13px] text-ink-2">No clients have signed up yet. Billing appears here as they do.</p>
        ) : (
          <table className="w-full min-w-[1100px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-ink-2">
                <th className="py-2.5 pl-5 pr-3 font-medium">Client</th>
                <th className="px-3 py-2.5 font-medium">Plan</th>
                <th className="px-3 py-2.5 text-right font-medium">Projected spend</th>
                <th className="px-3 py-2.5 text-right font-medium">Fee this month</th>
                <th className="px-3 py-2.5 text-right font-medium">Fee last month</th>
                <th className="px-3 py-2.5 font-medium">Auto-pay</th>
                <th className="py-2.5 pl-3 pr-5 text-right font-medium">Collect last month</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((c) => (
                <tr key={c.id} className="border-b border-line last:border-b-0">
                  <td className="py-3 pl-5 pr-3">
                    <div className="font-medium">{c.name}</div>
                    <div className="text-[12px] text-ink-2">{c.email} · {c.accounts} account{c.accounts === 1 ? "" : "s"}</div>
                  </td>
                  <td className="px-3 py-3">
                    <select
                      aria-label={`Plan for ${c.name}`}
                      value={c.plan ?? ""}
                      disabled={busy !== null}
                      onChange={(e) => onPlan(e.target.value as Plan, c.id)}
                      className="rounded-full border border-line-strong bg-surface px-3 py-1.5 text-[13px]"
                    >
                      {!c.plan && <option value="">Not chosen</option>}
                      <option value="managed">{PLANS.managed.name}</option>
                      <option value="self">{PLANS.self.name}</option>
                    </select>
                  </td>
                  <td className="num px-3 py-3 text-right">{c.summary ? money(c.summary.projectedSpend) : "–"}</td>
                  <td className="px-3 py-3 text-right">
                    {c.summary ? (
                      <>
                        <div className="num font-medium">{money(c.summary.projectedFee.amount)}</div>
                        <div className="text-[12px] text-ink-2">{c.summary.projectedFee.basis === "percent" ? "10% of spend" : c.summary.projectedFee.basis === "minimum" ? "Minimum" : "Fixed"}</div>
                      </>
                    ) : "–"}
                  </td>
                  <td className="num px-3 py-3 text-right">{c.summary ? money(c.summary.previousFee.amount) : "–"}</td>
                  <td className="px-3 py-3">
                    {c.paymentMethod ? (
                      <span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${c.paymentStatus === "active" ? "bg-good-soft text-good" : "bg-warn-soft text-warn"}`}>
                        {METHOD[c.paymentMethod].label} · {c.paymentStatus === "active" ? "active" : "details pending"}
                      </span>
                    ) : (
                      <span className="text-[12px] text-ink-3">Not chosen</span>
                    )}
                  </td>
                  <td className="py-3 pl-3 pr-5 text-right">
                    {c.payment && (
                      <span className={`mr-2 rounded-full px-2 py-0.5 text-[12px] font-medium ${PAYMENT_STATUS[c.payment.status].cls}`} title={c.payment.message}>
                        {PAYMENT_STATUS[c.payment.status].label}
                        {c.payment.status === "notified" && c.payment.debitDate ? ` · from ${c.payment.debitDate}` : ""}
                      </span>
                    )}
                    {c.payment?.status === "pending" ? (
                      <button onClick={() => onCollect({ txnid: c.payment!.txnid }, `c-${c.id}`)} disabled={busy !== null} className="rounded-full border border-line-strong px-3 py-1.5 text-[12.5px] font-medium hover:bg-page disabled:opacity-50">
                        Check status
                      </button>
                    ) : c.payment?.status === "captured" ? null : (
                      <button
                        onClick={() => {
                          if (!c.summary) return;
                          const step = c.paymentMethod === "card" && c.payment?.status !== "notified" ? "Notify the client's bank of a debit of" : "Debit";
                          if (window.confirm(`${step} ${money(c.summary.previousFee.amount)} for ${c.summary.previousMonth} from ${c.name}?`)) onCollect({ userId: c.id }, `c-${c.id}`);
                        }}
                        disabled={busy !== null || !gatewayReady || c.paymentStatus !== "active" || !c.summary}
                        title={c.paymentStatus !== "active" ? "The client has not finished setting up auto-pay" : undefined}
                        className="inline-flex items-center gap-1.5 rounded-full bg-brand px-3.5 py-1.5 text-[12.5px] font-medium text-white hover:brightness-95 disabled:opacity-40"
                      >
                        {busy === `c-${c.id}` && <LoaderCircle size={13} className="animate-spin" />}
                        {c.payment?.status === "failed" ? "Retry" : c.paymentMethod === "card" && c.payment?.status !== "notified" ? "Notify bank" : "Collect"}
                        {c.summary ? ` ${money(c.summary.previousFee.amount)}` : ""}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
