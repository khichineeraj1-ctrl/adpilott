"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Search } from "lucide-react";
import { BubbleMap, HEALTH_GROUPS, type MapPoint } from "@/components/BubbleMap";
import { useData, useOpenRecs, useWindow } from "@/components/DataProvider";
import { PerformancePanel } from "@/components/PerformancePanel";
import { RecommendationCard } from "@/components/RecommendationCard";
import { Delta, HealthBadge, PacingBar, PageHeader, PlatformBadge, Sparkline } from "@/components/ui";
import { change, dailySeries, formatMetric, metric, METRICS, money, pacing, PRIMARY_METRIC, targetIndex, totals } from "@/lib/metrics";
import { healthScore, SEVERITY_LABEL } from "@/lib/recommendations";
import type { Severity } from "@/lib/types";

type SortKey = "name" | "health" | "spend" | "trend" | "pacing" | "actions";
type Filter = "all" | "risk" | "pace" | "critical";

const SEVERITY_BAR: Record<Severity, string> = { critical: "bg-bad", high: "bg-warn", medium: "bg-ink-3", opportunity: "bg-good" };
const SEVERITIES: Severity[] = ["critical", "high", "medium", "opportunity"];

export default function PortfolioPage() {
  const { range, offset } = useWindow();
  const { clients, campaigns, campaignsFor, viewer } = useData();
  const open = useOpenRecs();

  const [hovered, setHovered] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "health", dir: 1 });
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  // Everything the table and the map need, worked out once per client.
  const rows = useMemo(
    () =>
      clients.map((client) => {
        const list = campaignsFor(client.id);
        // Judge the client on campaigns that share its north-star objective.
        const core = list.filter((c) => c.objective === client.northStar);
        const key = PRIMARY_METRIC[client.northStar];
        const kpi = metric(totals(core, range, offset), key);
        const kpiChange = change(kpi, metric(totals(core, range, offset + range), key));
        const recs = open.filter((r) => r.clientId === client.id);
        return {
          client,
          key,
          kpi,
          kpiChange,
          // Positive means the key metric moved the right way, whichever way that is.
          trendScore: kpiChange === null ? 0 : METRICS[key].higherIsBetter ? kpiChange : -kpiChange,
          trend: dailySeries(core, range, offset).map((d) => metric(d, key)),
          spend: totals(list, range, offset).spend,
          recs,
          critical: recs.filter((r) => r.severity === "critical").length,
          health: healthScore(recs),
          pace: pacing(list, client.monthlyBudget),
          index: targetIndex(list, range, offset),
          platforms: [...new Set(list.map((c) => c.platform))].sort(),
        };
      }),
    [clients, campaignsFor, open, range, offset],
  );

  const offPace = (p: number) => p > 106 || p < 90;
  const counts: Record<Filter, number> = {
    all: rows.length,
    risk: rows.filter((r) => r.health < 60).length,
    pace: rows.filter((r) => offPace(r.pace.projectedPct)).length,
    critical: rows.filter((r) => r.critical > 0).length,
  };

  const visible = rows
    .filter((r) => (filter === "risk" ? r.health < 60 : filter === "pace" ? offPace(r.pace.projectedPct) : filter === "critical" ? r.critical > 0 : true))
    .filter((r) => r.client.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => {
      const by: Record<SortKey, number> = {
        name: a.client.name.localeCompare(b.client.name),
        health: a.health - b.health,
        spend: a.spend - b.spend,
        trend: a.trendScore - b.trendScore,
        pacing: Math.abs(a.pace.projectedPct - 100) - Math.abs(b.pace.projectedPct - 100),
        actions: a.recs.length - b.recs.length,
      };
      return by[sort.key] * sort.dir;
    });

  const points: MapPoint[] = visible
    .filter((r) => r.index !== null && r.spend > 0)
    .map((r) => ({
      id: r.client.id,
      name: r.client.name,
      href: `/clients/${r.client.id}`,
      spend: r.spend,
      index: r.index!,
      count: r.recs.length,
      group: r.health >= 80 ? "good" : r.health >= 60 ? "warn" : "bad",
      detail: [["Health", String(r.health)], ["Open actions", String(r.recs.length)]],
    }));

  // First click on a column shows the rows that most need attention.
  const firstDir: Record<SortKey, 1 | -1> = { name: 1, health: 1, spend: -1, trend: 1, pacing: -1, actions: -1 };
  const header = (key: SortKey, label: string, align: "left" | "right" = "left") => {
    const on = sort.key === key;
    const Icon = sort.dir === 1 ? ArrowUp : ArrowDown;
    return (
      <th className={`px-3 py-2.5 font-medium ${align === "right" ? "text-right" : ""}`} aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
        <button
          onClick={() => setSort(on ? { key, dir: sort.dir === 1 ? -1 : 1 } : { key, dir: firstDir[key] })}
          className={`inline-flex items-center gap-1 rounded hover:text-ink ${on ? "text-ink" : ""}`}
        >
          {label}
          <Icon size={12} className={on ? "opacity-100" : "opacity-0"} />
        </button>
      </th>
    );
  };

  const chip = (value: Filter, label: string) => (
    <button
      key={value}
      onClick={() => setFilter(value)}
      aria-pressed={filter === value}
      disabled={value !== "all" && counts[value] === 0}
      className={`rounded-full border px-3 py-1 text-[13px] font-medium transition-colors disabled:opacity-40 ${
        filter === value ? "border-brand bg-brand-soft text-brand" : "border-line-strong text-ink-2 hover:bg-page"
      }`}
    >
      {label} <span className="num font-normal">{counts[value]}</span>
    </button>
  );

  if (clients.length === 0) {
    return (
      <>
        <PageHeader title="Welcome" showRange={false} />
        <div className="card px-6 py-12 text-center">
          {viewer?.role === "manager" ? (
            <>
              <h2 className="text-[18px] font-medium">No clients are assigned to you yet</h2>
              <p className="mx-auto mt-2 max-w-md text-[14px] text-ink-2">Ask an admin to assign clients to you in the Admin panel. They will appear here with their campaigns and recommendations.</p>
            </>
          ) : (
            <>
              <h2 className="text-[18px] font-medium">Your Google Ads accounts are not imported yet</h2>
              <p className="mx-auto mt-2 max-w-md text-[14px] text-ink-2">Import them and your campaigns, performance and recommendations appear here.</p>
              <Link href="/connections" className="mt-5 inline-block rounded-full bg-brand px-5 py-2.5 text-[14px] font-medium text-white hover:brightness-95">Import my accounts</Link>
            </>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={viewer?.role === "client" ? "Overview" : "All clients"}
        subtitle={`${clients.length} client${clients.length === 1 ? "" : "s"} · ${campaigns.length} campaign${campaigns.length === 1 ? "" : "s"} across Google Ads and Meta Ads`}
      />

      <PerformancePanel campaigns={campaigns} metrics={["spend", "revenue", "roas", "conversions"]} split="platform" />

      {/* Open recommendations by urgency; each segment opens that slice of the inbox. */}
      <section className="card mt-6 px-5 py-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold">
            <span className="num">{open.length}</span> open recommendations
          </h2>
          <Link href="/recommendations" className="text-[13px] font-medium text-brand hover:underline">Review all</Link>
        </div>
        {open.length > 0 && (
          <>
            <div className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full">
              {SEVERITIES.map((s) => {
                const n = open.filter((r) => r.severity === s).length;
                return n === 0 ? null : (
                  <Link
                    key={s}
                    href={`/recommendations?severity=${s}`}
                    title={`${n} ${SEVERITY_LABEL[s].toLowerCase()}`}
                    aria-label={`${n} ${SEVERITY_LABEL[s].toLowerCase()} recommendations`}
                    className={`${SEVERITY_BAR[s]} transition-opacity hover:opacity-75`}
                    style={{ flexGrow: n }}
                  />
                );
              })}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1">
              {SEVERITIES.map((s) => {
                const n = open.filter((r) => r.severity === s).length;
                return (
                  <Link key={s} href={`/recommendations?severity=${s}`} className="flex items-center gap-1.5 text-[12.5px] text-ink-2 hover:text-ink">
                    <span className={`h-2.5 w-2.5 rounded-sm ${SEVERITY_BAR[s]}`} />
                    {SEVERITY_LABEL[s]} <span className="num font-medium text-ink">{n}</span>
                  </Link>
                );
              })}
            </div>
          </>
        )}
      </section>

      <div className="mt-6">
        <BubbleMap
          title="Where to look first"
          hint="Spend against performance versus target. Bigger bubbles have more open actions. Click one to open the client."
          groups={HEALTH_GROUPS}
          points={points}
          active={hovered}
          onHover={setHovered}
        />
      </div>

      <section className="card mt-6 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 className="text-[15px] font-semibold">Clients</h2>
          <div className="flex flex-wrap items-center gap-2">
            {chip("all", "All")}
            {chip("risk", "At risk")}
            {chip("pace", "Off pace")}
            {chip("critical", "Critical issues")}
            <label className="relative ml-1">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a client"
                aria-label="Find a client"
                className="w-40 rounded-full border border-line-strong bg-surface py-1.5 pl-8 pr-2 text-[13px] placeholder:text-ink-3"
              />
            </label>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-ink-2">
                <th className="py-2.5 pl-5 pr-3 font-medium" aria-sort={sort.key === "name" ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                  <button onClick={() => setSort({ key: "name", dir: sort.key === "name" && sort.dir === 1 ? -1 : 1 })} className={`hover:text-ink ${sort.key === "name" ? "text-ink" : ""}`}>
                    Client
                  </button>
                </th>
                {header("health", "Health")}
                {header("spend", "Spend", "right")}
                {header("trend", "Key metric", "right")}
                <th className="px-3 py-2.5 font-medium">Trend</th>
                {header("pacing", "Monthly budget pacing")}
                {header("actions", "Open actions", "right")}
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr
                  key={r.client.id}
                  onMouseEnter={() => setHovered(r.client.id)}
                  onMouseLeave={() => setHovered(null)}
                  className={`group relative border-b border-line transition-colors last:border-b-0 ${hovered === r.client.id ? "bg-brand-soft/40" : ""}`}
                >
                  <td className="py-3.5 pl-5 pr-3">
                    <Link href={`/clients/${r.client.id}`} className="font-medium after:absolute after:inset-0 group-hover:text-brand">
                      {r.client.name}
                    </Link>
                    <div className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-2">
                      <span>{r.client.industry} · {r.client.tier}</span>
                      {r.platforms.map((pl) => <PlatformBadge key={pl} platform={pl} short />)}
                    </div>
                  </td>
                  <td className="px-3 py-3.5"><HealthBadge score={r.health} /></td>
                  <td className="num px-3 py-3.5 text-right">{money(r.spend)}</td>
                  <td className="px-3 py-3.5 text-right">
                    <div className="num font-medium">
                      {formatMetric(r.key, r.kpi)} <span className="font-normal text-ink-3">{r.key === "cpa" ? "per lead" : METRICS[r.key].label}</span>
                    </div>
                    <Delta value={r.kpiChange} higherIsBetter={METRICS[r.key].higherIsBetter} />
                  </td>
                  <td className="px-3 py-3.5">
                    <Sparkline values={r.trend} color={r.trendScore < -2 ? "var(--color-bad)" : r.trendScore > 2 ? "var(--color-good)" : "var(--color-ink-3)"} />
                  </td>
                  <td className="px-3 py-3.5">
                    <PacingBar compact spentPct={r.pace.spentPct} expectedPct={r.pace.expectedPct} projectedPct={r.pace.projectedPct} />
                  </td>
                  <td className="num px-3 py-3.5 text-right">
                    {r.recs.length}
                    {r.critical > 0 && <span className="ml-2 rounded-full bg-bad-soft px-2 py-0.5 text-[12px] font-medium text-bad">{r.critical} critical</span>}
                  </td>
                  <td className="pr-3 text-ink-3"><ChevronRight size={16} className="transition-transform group-hover:translate-x-0.5" /></td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-5 py-8 text-center text-ink-2">No clients match. Clear the filter or search.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-8">
        <div className="mb-3 flex items-end justify-between">
          <div>
            <h2 className="text-[15px] font-semibold">Start here today</h2>
            <p className="mt-0.5 text-[13px] text-ink-2">The five highest-priority actions across every client, ranked by urgency and estimated impact.</p>
          </div>
          <Link href="/recommendations" className="text-[13px] font-medium text-brand hover:underline">View all {open.length}</Link>
        </div>
        <div className="space-y-3">
          {open.slice(0, 5).map((r) => <RecommendationCard key={r.id} rec={r} />)}
          {open.length === 0 && <div className="card px-5 py-8 text-center text-ink-2">Nothing open. Every recommendation has been actioned.</div>}
        </div>
      </section>
    </>
  );
}
