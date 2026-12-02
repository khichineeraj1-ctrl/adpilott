"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Circle, CircleAlert, CircleCheck, Copy, LoaderCircle, RefreshCw } from "lucide-react";
import { PLANS, type PaymentMethod, type Plan } from "@/lib/billing";
import { money } from "@/lib/metrics";
import { HealthBadge, PageHeader } from "./ui";

export interface AdminClient {
  id: string;
  name: string;
  email: string;
  plan: Plan | null;
  accounts: string[];
  firstClientId: string | null;
  campaigns: number;
  openActions: number;
  critical: number;
  health: number | null;
  projectedSpend: number | null;
  projectedFee: number | null;
  connected: boolean;
  paymentMethod: PaymentMethod | null;
  paymentStatus: "pending" | "active" | null;
  lastPayment: "notified" | "pending" | "captured" | "failed" | null;
  joinedAt: string;
  syncedAt: string | null;
}

interface Setup {
  googleMissing: string[];
  payuMissing: string[];
  payuMode: "test" | "live";
  adminsListed: boolean;
  signupUrl: string;
  teamSignInUrl: string;
}

export interface TeamRow {
  email: string;
  name: string | null;
  role: "admin" | "manager";
  clients: string[] | "all";
  signedIn: boolean;
  /** Set in configuration; cannot be edited here. */
  fixed: boolean;
}

interface ActivityRow {
  at: string;
  by: string;
  client: string;
  campaign: string;
  text: string;
  from?: string;
  to?: string;
  ok: boolean;
}

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export function AdminPanel({ setup, clients, team, canEdit, activity }: { setup: Setup; clients: AdminClient[]; team: TeamRow[]; canEdit: boolean; activity: ActivityRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Team form: used both to add someone and to edit an existing member.
  const [editing, setEditing] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "manager">("manager");
  const [scope, setScope] = useState<"all" | "some">("some");
  const [picked, setPicked] = useState<Set<string>>(new Set());

  function startEdit(t: TeamRow) {
    setEditing(t.email);
    setEmail(t.email);
    setRole(t.role);
    setScope(t.clients === "all" ? "all" : "some");
    setPicked(new Set(t.clients === "all" ? [] : t.clients));
  }
  function resetForm() {
    setEditing(null);
    setEmail("");
    setRole("manager");
    setScope("some");
    setPicked(new Set());
  }
  async function saveMember() {
    const ok = await post("/api/team", { action: "save", email, role, clients: scope === "all" ? "all" : [...picked] }, "team");
    if (ok) resetForm();
  }

  async function post(url: string, body: unknown, label: string) {
    setBusy(label);
    setError(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      router.refresh();
      return true;
    } catch (e) {
      setError((e as Error).message || "Something went wrong.");
      return false;
    } finally {
      setBusy(null);
    }
  }

  const googleReady = setup.googleMissing.length === 0;
  const payuReady = setup.payuMissing.length === 0;
  const steps = [
    { done: googleReady, title: "Register with Google", text: googleReady ? "Sign-in and Google Ads access are configured." : `Add to .env.local: ${setup.googleMissing.join(", ")}. Steps are on Connections.`, href: "/connections" },
    { done: setup.adminsListed, title: "Name the owner", text: setup.adminsListed ? "ADMIN_EMAILS is set. Add the rest of the team below." : "Set ADMIN_EMAILS to your own Google email. Until you do, the first person to sign in becomes the admin. Add everyone else under Team below.", href: null },
    { done: payuReady, title: "Connect PayU", text: payuReady ? `Connected in ${setup.payuMode} mode${setup.payuMode === "test" ? " (no real money moves)" : ""}.` : `Add to .env.local: ${setup.payuMissing.join(", ")}. Until then fees cannot be collected.`, href: "/billing" },
    { done: clients.length > 0, title: "Onboard your first client", text: clients.length > 0 ? `${clients.length} client login${clients.length === 1 ? "" : "s"} so far.` : "Send the sign-up link below. They sign in with Google and their accounts are imported.", href: null },
  ];
  const allDone = steps.every((s) => s.done);

  const fees = clients.reduce((a, c) => a + (c.projectedFee ?? 0), 0);
  const spend = clients.reduce((a, c) => a + (c.projectedSpend ?? 0), 0);
  const stats = [
    ["Clients", String(clients.length), ((n: number) => `${n} ad account${n === 1 ? "" : "s"}`)(clients.reduce((a, c) => a + c.accounts.length, 0))],
    ["Ad spend under management", money(spend), "projected this month"],
    ["Projected fees", money(fees), "this month, before tax"],
    ["Open recommendations", String(clients.reduce((a, c) => a + c.openActions, 0)), `${clients.reduce((a, c) => a + c.critical, 0)} critical`],
    ["Need attention", String(clients.filter((c) => !c.plan || c.paymentStatus !== "active" || !c.connected).length), "no plan, no auto-pay or disconnected"],
  ];

  return (
    <>
      <PageHeader title="Admin" subtitle="Setup, every client login, your team and recent changes in one place." showRange={false} />

      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-bad/30 bg-bad-soft px-4 py-3 text-[13px] text-bad">
          <CircleAlert size={16} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {!allDone && (
        <section className="card mb-6 px-5 py-4">
          <h2 className="text-[15px] font-semibold">Getting set up · {steps.filter((s) => s.done).length} of {steps.length} done</h2>
          <ol className="mt-3 grid gap-3 md:grid-cols-2">
            {steps.map((s) => (
              <li key={s.title} className={`flex gap-3 rounded-xl border px-4 py-3 ${s.done ? "border-line bg-page" : "border-warn/40 bg-warn-soft/40"}`}>
                {s.done ? <CircleCheck size={18} className="mt-0.5 shrink-0 text-good" aria-label="Done" /> : <Circle size={18} className="mt-0.5 shrink-0 text-warn" aria-label="To do" />}
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium">{s.title}</div>
                  <div className="break-words text-[12.5px] leading-relaxed text-ink-2">{s.text}</div>
                  {!s.done && s.href && <Link href={s.href} className="mt-1 inline-block text-[12.5px] font-medium text-brand hover:underline">Open</Link>}
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="card mb-6 grid grid-cols-2 divide-line md:grid-cols-5 md:divide-x">
        {stats.map(([label, value, note]) => (
          <div key={label} className="px-5 py-4">
            <div className="text-[13px] text-ink-2">{label}</div>
            <div className="num mt-1 text-[24px] font-medium leading-tight tracking-tight">{value}</div>
            <div className="mt-1 text-[12px] text-ink-3">{note}</div>
          </div>
        ))}
      </section>

      <section className="card mb-6 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 className="text-[15px] font-semibold">Clients</h2>
          <div className="flex items-center gap-2">
            <span className="text-[12.5px] text-ink-2">Sign-up link</span>
            <code className="rounded-full border border-line bg-page px-3 py-1.5 text-[12.5px]">{setup.signupUrl}</code>
            <button
              onClick={async () => {
                await navigator.clipboard.writeText(setup.signupUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-[13px] font-medium text-white hover:brightness-95"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
        {clients.length === 0 ? (
          <p className="px-5 py-10 text-center text-[13.5px] text-ink-2">
            No clients yet. When someone signs up with the link above, they appear here with their accounts, plan, health and payment status.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[12px] text-ink-2">
                  <th className="py-2.5 pl-5 pr-3 font-medium">Client login</th>
                  <th className="px-3 py-2.5 font-medium">Accounts</th>
                  <th className="px-3 py-2.5 font-medium">Health</th>
                  <th className="px-3 py-2.5 font-medium">Plan</th>
                  <th className="px-3 py-2.5 text-right font-medium">Spend · fee this month</th>
                  <th className="px-3 py-2.5 font-medium">Auto-pay</th>
                  <th className="px-3 py-2.5 font-medium">Last import</th>
                  <th className="py-2.5 pl-3 pr-5" />
                </tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.id} className="border-b border-line align-top last:border-b-0">
                    <td className="py-3 pl-5 pr-3">
                      <div className="font-medium">{c.name}</div>
                      <div className="text-[12px] text-ink-2">{c.email}</div>
                      <div className="text-[12px] text-ink-3">Joined {day(c.joinedAt)}</div>
                    </td>
                    <td className="px-3 py-3">
                      {c.accounts.length ? (
                        <>
                          <div>{c.accounts.slice(0, 2).join(", ")}{c.accounts.length > 2 ? ` +${c.accounts.length - 2}` : ""}</div>
                          <div className="text-[12px] text-ink-2">{c.campaigns} campaign{c.campaigns === 1 ? "" : "s"}</div>
                        </>
                      ) : (
                        <span className="text-ink-3">{c.connected ? "None imported" : "Disconnected"}</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {c.health === null ? <span className="text-ink-3">–</span> : <HealthBadge score={c.health} />}
                      {c.openActions > 0 && (
                        <div className="mt-1 text-[12px] text-ink-2">
                          {c.openActions} open{c.critical > 0 && <span className="font-medium text-bad"> · {c.critical} critical</span>}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <select
                        aria-label={`Plan for ${c.name}`}
                        value={c.plan ?? ""}
                        disabled={busy !== null}
                        onChange={(e) => post("/api/billing/plan", { plan: e.target.value, userId: c.id }, `p-${c.id}`)}
                        className="rounded-full border border-line-strong bg-surface px-3 py-1.5 text-[13px]"
                      >
                        {!c.plan && <option value="">Not chosen</option>}
                        <option value="managed">{PLANS.managed.name}</option>
                        <option value="self">{PLANS.self.name}</option>
                      </select>
                    </td>
                    <td className="num px-3 py-3 text-right">
                      <div>{c.projectedSpend === null ? "–" : money(c.projectedSpend)}</div>
                      <div className="text-[12px] font-medium">{c.projectedFee === null ? <span className="font-normal text-ink-3">no plan</span> : money(c.projectedFee)}</div>
                    </td>
                    <td className="px-3 py-3">
                      {c.paymentMethod ? (
                        <span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${c.paymentStatus === "active" ? "bg-good-soft text-good" : "bg-warn-soft text-warn"}`}>
                          {c.paymentMethod === "card" ? "Card" : "NACH"} · {c.paymentStatus === "active" ? "active" : "pending"}
                        </span>
                      ) : (
                        <span className="text-[12px] text-ink-3">Not set up</span>
                      )}
                      {c.lastPayment && <div className="mt-1 text-[12px] text-ink-2">Last payment: {c.lastPayment === "captured" ? "paid" : c.lastPayment}</div>}
                    </td>
                    <td className="num px-3 py-3 text-ink-2">{c.syncedAt ? when(c.syncedAt) : "–"}</td>
                    <td className="whitespace-nowrap py-3 pl-3 pr-5 text-right">
                      <button
                        onClick={() => post("/api/google/sync", { userId: c.id }, `s-${c.id}`)}
                        disabled={busy !== null || !c.connected}
                        title="Pull the latest data from this client's Google Ads accounts"
                        className="inline-flex items-center gap-1.5 rounded-full border border-line-strong px-3 py-1.5 text-[12.5px] font-medium hover:bg-page disabled:opacity-50"
                      >
                        {busy === `s-${c.id}` ? <LoaderCircle size={13} className="animate-spin" /> : <RefreshCw size={13} />} Refresh
                      </button>
                      {c.firstClientId && (
                        <Link href={`/clients/${c.firstClientId}`} className="ml-2 inline-flex items-center gap-1 rounded-full bg-brand px-3.5 py-1.5 text-[12.5px] font-medium text-white hover:brightness-95">
                          Open <ArrowRight size={13} />
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="space-y-6">
        <section className="card overflow-hidden">
          <div className="border-b border-line px-5 py-3.5">
            <h2 className="text-[15px] font-semibold">Team</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-2">
              Team members sign in at <code className="rounded bg-page px-1.5 py-0.5 text-[12px] text-ink">{setup.teamSignInUrl}</code> using &ldquo;Team member? Sign in here&rdquo; and their Google account. No invitation email is sent; tell them once you have added them.
            </p>
          </div>
          {team.length === 0 ? (
            <p className="px-5 py-5 text-[13px] text-ink-2">No one yet. The first person to sign in becomes the admin.</p>
          ) : (
            <ul>
              {team.map((t) => (
                <li key={t.email} className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-medium">{t.name ?? t.email}</div>
                    <div className="truncate text-[12px] text-ink-2">
                      {t.name ? `${t.email} · ` : ""}
                      {t.role === "admin"
                        ? "Admin · all clients, billing and team"
                        : t.clients === "all"
                          ? "Manager · all clients"
                          : t.clients.length === 0
                            ? "Manager · no clients assigned yet"
                            : `Manager · ${t.clients.map((id) => clients.find((c) => c.id === id)?.name ?? "removed client").join(", ")}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[12px] ${t.signedIn ? "bg-good-soft font-medium text-good" : "bg-page text-ink-2"}`}>{t.signedIn ? "Active" : "Not signed in yet"}</span>
                    {t.fixed ? (
                      <span className="text-[12px] text-ink-3">Owner</span>
                    ) : (
                      canEdit && (
                        <>
                          <button onClick={() => startEdit(t)} disabled={busy !== null} className="rounded-full border border-line-strong px-3 py-1 text-[12.5px] font-medium hover:bg-page disabled:opacity-50">Edit</button>
                          <button
                            onClick={() => window.confirm(`Remove ${t.email} from the team? They lose access straight away.`) && post("/api/team", { action: "remove", email: t.email }, "team")}
                            disabled={busy !== null}
                            className="rounded-full border border-line-strong px-3 py-1 text-[12.5px] font-medium text-bad hover:bg-bad-soft disabled:opacity-50"
                          >
                            Remove
                          </button>
                        </>
                      )
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="px-5 py-4">
            <h3 className="text-[13.5px] font-semibold">{editing ? `Edit ${editing}` : "Add a team member"}</h3>
            {!canEdit && <p className="mt-1 text-[12.5px] text-ink-2">Available once sign-in is set up.</p>}
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={!canEdit || editing !== null}
                placeholder="name@yourcompany.com (their Google account)"
                aria-label="Team member's Google email"
                className="rounded-full border border-line-strong bg-surface px-4 py-2 text-[13.5px] disabled:opacity-60"
              />
              <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value as "admin" | "manager")} disabled={!canEdit} className="rounded-full border border-line-strong bg-surface px-3 py-2 text-[13.5px]">
                <option value="manager">Manager</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <p className="mt-2 text-[12.5px] text-ink-2">
              {role === "admin" ? "Admins see every client and can manage billing and the team." : "Managers see and optimise only the clients you assign. They cannot see billing or the team."}
            </p>
            {role === "manager" && (
              <div className="mt-3">
                <div className="flex gap-2">
                  {(["some", "all"] as const).map((v) => (
                    <button key={v} onClick={() => setScope(v)} aria-pressed={scope === v} disabled={!canEdit} className={`rounded-full border px-3 py-1 text-[12.5px] font-medium ${scope === v ? "border-brand bg-brand-soft text-brand" : "border-line-strong text-ink-2 hover:bg-page"}`}>
                      {v === "some" ? "Selected clients" : "All clients, including future ones"}
                    </button>
                  ))}
                </div>
                {scope === "some" &&
                  (clients.length === 0 ? (
                    <p className="mt-2 text-[12.5px] text-ink-2">No clients have signed up yet. You can assign them later.</p>
                  ) : (
                    <ul className="mt-2 max-h-44 divide-y divide-line overflow-y-auto rounded-xl border border-line">
                      {clients.map((c) => (
                        <li key={c.id}>
                          <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-page">
                            <input
                              type="checkbox"
                              className="h-4 w-4 accent-[var(--color-brand)]"
                              checked={picked.has(c.id)}
                              onChange={() =>
                                setPicked((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(c.id)) next.delete(c.id);
                                  else next.add(c.id);
                                  return next;
                                })
                              }
                            />
                            <span className="min-w-0 flex-1 truncate text-[13px]">{c.name}</span>
                            <span className="truncate text-[12px] text-ink-2">{c.accounts.join(", ") || c.email}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  ))}
              </div>
            )}
            <div className="mt-4 flex gap-2">
              <button onClick={saveMember} disabled={!canEdit || busy !== null || !email.trim()} className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-[13px] font-medium text-white hover:brightness-95 disabled:opacity-50">
                {busy === "team" && <LoaderCircle size={14} className="animate-spin" />}
                {editing ? "Save changes" : "Add to team"}
              </button>
              {editing && <button onClick={resetForm} className="rounded-full border border-line-strong px-3 py-2 text-[13px] font-medium hover:bg-page">Cancel</button>}
            </div>
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <h2 className="text-[15px] font-semibold">Recent changes</h2>
            <Link href="/activity" className="text-[13px] font-medium text-brand hover:underline">All activity</Link>
          </div>
          {activity.length === 0 ? (
            <p className="px-5 py-6 text-[13px] text-ink-2">No changes have been applied to client accounts yet.</p>
          ) : (
            <ul>
              {activity.map((a, i) => (
                <li key={i} className="border-b border-line px-5 py-3 last:border-b-0">
                  <div className="flex items-start gap-1.5 text-[13px]">
                    {a.ok ? <CircleCheck size={15} className="mt-0.5 shrink-0 text-good" /> : <CircleAlert size={15} className="mt-0.5 shrink-0 text-bad" />}
                    <span>
                      <span className="font-medium">{a.text}</span>
                      {a.from && a.to && <span className="num text-ink-2"> · {a.from} → {a.to}</span>}
                    </span>
                  </div>
                  <div className="mt-0.5 pl-[21px] text-[12px] text-ink-2">{a.client} · {a.campaign} · {a.by} · {when(a.at)}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
