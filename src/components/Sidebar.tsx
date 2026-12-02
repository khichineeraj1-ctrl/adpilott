"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CreditCard, History, LayoutDashboard, Lightbulb, LogOut, Plug, Settings2 } from "lucide-react";
import { shortDate } from "@/lib/metrics";
import { healthScore } from "@/lib/recommendations";
import { useData, useOpenRecs } from "./DataProvider";

export function Sidebar() {
  const path = usePathname();
  const open = useOpenRecs();
  const { clients, source, syncedAt, lastDay, viewer } = useData();

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign(new URL("/login", window.location.origin)); // full reload on purpose, to drop everything held in memory
  }

  const item = (active: boolean) =>
    `flex items-center gap-2.5 rounded-full px-4 py-2 text-[14px] font-medium transition-colors ${
      active ? "bg-brand-soft text-brand" : "text-ink hover:bg-page"
    }`;

  return (
    <aside className="border-b border-line bg-surface lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:shrink-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
      <div className="flex items-center gap-2 px-5 py-4">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-brand text-[13px] font-bold text-white">A</span>
        <span className="text-[18px] font-medium tracking-tight">AdPilot</span>
      </div>

      <nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:block lg:space-y-0.5 lg:overflow-visible">
        <Link href="/" className={item(path === "/")}>
          <LayoutDashboard size={17} />
          <span className="whitespace-nowrap">{viewer?.role === "client" ? "Overview" : "All clients"}</span>
        </Link>
        <Link href="/recommendations" className={item(path.startsWith("/recommendations"))}>
          <Lightbulb size={17} />
          <span className="whitespace-nowrap">Recommendations</span>
          {open.length > 0 && (
            <span className="num ml-auto rounded-full bg-brand px-1.5 text-[11px] font-semibold leading-[18px] text-white">{open.length}</span>
          )}
        </Link>
        {viewer?.role !== "manager" && <Link href="/connections" className={item(path.startsWith("/connections"))}>
          <Plug size={17} />
          <span className="whitespace-nowrap">{viewer?.role === "client" ? "My accounts" : "Connections"}</span>
        </Link>}
        <Link href="/activity" className={item(path.startsWith("/activity"))}>
          <History size={17} />
          <span className="whitespace-nowrap">Activity</span>
        </Link>
        {viewer?.role !== "manager" && <Link href="/billing" className={item(path.startsWith("/billing"))}>
          <CreditCard size={17} />
          <span className="whitespace-nowrap">Billing</span>
          {viewer?.role === "client" && !viewer.plan && <span className="ml-auto rounded-full bg-warn-soft px-1.5 text-[11px] font-medium leading-[18px] text-warn">Choose plan</span>}
        </Link>}

        {(!viewer || viewer.role === "admin") && (
          <Link href="/admin" className={item(path.startsWith("/admin"))}>
            <Settings2 size={17} />
            <span className="whitespace-nowrap">Admin</span>
          </Link>
        )}

        <div className="hidden px-3 pb-1.5 pt-5 text-[11px] font-semibold uppercase tracking-wider text-ink-3 lg:block">{viewer?.role === "client" ? "Accounts" : "Clients"}</div>
        {clients.map((c) => {
          const score = healthScore(open.filter((r) => r.clientId === c.id));
          const dot = score >= 80 ? "bg-good" : score >= 60 ? "bg-warn" : "bg-bad";
          return (
            <Link key={c.id} href={`/clients/${c.id}`} className={item(path.startsWith(`/clients/${c.id}`))}>
              <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} title={`Health ${score}`} />
              <span className="truncate whitespace-nowrap font-normal">{c.name}</span>
            </Link>
          );
        })}
      </nav>

      <div className="mx-3 mb-4 mt-4 hidden rounded-lg border border-line bg-page p-3 text-[12px] leading-relaxed text-ink-2 lg:block">
        {source === "live" ? (
          <>
            <div className="font-medium text-ink">Live Google Ads data</div>
            Through {lastDay ? shortDate(lastDay) : "–"}
            {syncedAt && <> · synced {shortDate(syncedAt.slice(0, 10))}</>}
          </>
        ) : (
          <>
            <div className="font-medium text-ink">Sample data</div>
            Figures are generated{lastDay && <>, through {shortDate(lastDay)}</>}.{" "}
            <Link href="/connections" className="font-medium text-brand hover:underline">Connect an account</Link>
          </>
        )}
      </div>
      {viewer && (
        <div className="mx-3 mb-4 hidden items-center gap-2 rounded-xl border border-line px-3 py-2.5 lg:flex">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12.5px] font-medium">{viewer.name ?? viewer.email}</div>
            <div className="truncate text-[11.5px] text-ink-2">{viewer.role === "admin" ? "Admin" : viewer.role === "manager" ? "Team" : "Client"} · {viewer.email}</div>
          </div>
          <button onClick={signOut} title="Sign out" aria-label="Sign out" className="rounded-full p-1.5 text-ink-2 hover:bg-page hover:text-ink">
            <LogOut size={15} />
          </button>
        </div>
      )}
    </aside>
  );
}
