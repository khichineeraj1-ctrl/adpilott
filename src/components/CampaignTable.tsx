"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowDown, ArrowUp, Pause, Search } from "lucide-react";
import { change, dailySeries, formatMetric, metric, METRICS, money, OBJECTIVE_LABEL, PRIMARY_METRIC, targetIndex, totals, type MetricKey } from "@/lib/metrics";
import type { Campaign, Objective, Platform } from "@/lib/types";
import { useOpenRecs, useWindow } from "./DataProvider";
import { Delta, PlatformBadge, Sparkline } from "./ui";

/** Status pill colours: running is green, limited is amber, paused is grey. */
const STATUS_TONE: Record<Campaign["status"], string> = {
  Active: "bg-good-soft text-good",
  Paused: "bg-page text-ink-3 ring-1 ring-inset ring-line-strong",
  "Learning limited": "bg-warn-soft text-warn",
  "Limited by budget": "bg-warn-soft text-warn",
  "Limited by target": "bg-warn-soft text-warn",
};

function StatusPill({ status }: { status: Campaign["status"] }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-px text-[11px] font-medium ${STATUS_TONE[status]}`}>
      {status === "Paused" ? <Pause className="h-2.5 w-2.5" fill="currentColor" strokeWidth={0} /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {status}
    </span>
  );
}

type SortKey = "name" | "budget" | "spend" | "target" | "actions" | "is" | MetricKey;

/** The numbers every campaign row shows, in order. Cost / conv. and ROAS follow the campaign's objective. */
const COLUMNS: { key: MetricKey; label: string }[] = [
  { key: "impressions", label: "Impr." },
  { key: "clicks", label: "Clicks" },
  { key: "ctr", label: "CTR" },
  { key: "cpc", label: "Avg. CPC" },
  { key: "conversions", label: "Conv." },
  { key: "cvr", label: "Conv. rate" },
  { key: "cpa", label: "Cost / conv." },
];

/**
 * Campaign list with platform and objective filters, search and sortable
 * columns. The platform filter and hovered row are owned by the page so the
 * platform mix and the campaign map stay in step with the table.
 */
export function CampaignTable({
  campaigns,
  platform,
  onPlatform,
  hovered,
  onHover,
}: {
  campaigns: Campaign[];
  platform: Platform | "all";
  onPlatform: (p: Platform | "all") => void;
  hovered: string | null;
  onHover: (id: string | null) => void;
}) {
  const { range, offset } = useWindow();
  const open = useOpenRecs();
  const [objective, setObjective] = useState<Objective | "all">("all");
  // Open on enabled campaigns, as Google Ads does; fall back to all when everything is paused.
  const [state, setState] = useState<"all" | "running" | "paused">(() => (campaigns.some((c) => c.status !== "Paused") ? "running" : "all"));
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "spend", dir: -1 });

  const objectives = [...new Set(campaigns.map((c) => c.objective))];
  // Status counts follow the platform filter so the chips match what the table can show.
  const inPlatform = campaigns.filter((c) => platform === "all" || c.platform === platform);
  const pausedCount = inPlatform.filter((c) => c.status === "Paused").length;
  const runningCount = inPlatform.length - pausedCount;
  const rows = campaigns
    .filter((c) => platform === "all" || c.platform === platform)
    .filter((c) => objective === "all" || c.objective === objective)
    .filter((c) => state === "all" || (state === "paused") === (c.status === "Paused"))
    .filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()))
    .map((c) => ({
      c,
      now: totals([c], range, offset),
      before: totals([c], range, offset + range),
      index: targetIndex([c], range, offset),
      recs: open.filter((r) => r.campaignId === c.id),
    }))
    .sort((a, b) => {
      const k = sort.key;
      const by =
        k === "name" ? a.c.name.localeCompare(b.c.name)
        : k === "budget" ? a.c.dailyBudget - b.c.dailyBudget
        // Campaigns without a target sort as if exactly on it.
        : k === "target" ? (a.index ?? 100) - (b.index ?? 100)
        : k === "actions" ? a.recs.length - b.recs.length
        : k === "is" ? (a.c.signals.impressionShare ?? -1) - (b.c.signals.impressionShare ?? -1)
        : metric(a.now, k) - metric(b.now, k);
      return by * sort.dir;
    });

  const firstDir = (key: SortKey): 1 | -1 => (key === "name" || key === "target" || key === "cpa" || key === "cpc" ? 1 : -1);
  const hasTarget = rows.some((r) => r.c.target);
  const hasSales = rows.some((r) => r.c.objective === "sales");
  const hasIs = rows.some((r) => r.c.signals.impressionShare !== undefined);
  const header = (key: SortKey, label: string, cls = "px-3 text-right") => {
    const on = sort.key === key;
    const Icon = sort.dir === 1 ? ArrowUp : ArrowDown;
    return (
      <th key={key} className={`whitespace-nowrap py-2.5 font-medium ${cls}`} aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
        <button
          onClick={() => setSort(on ? { key, dir: sort.dir === 1 ? -1 : 1 } : { key, dir: firstDir(key) })}
          className={`inline-flex items-center gap-1 hover:text-ink ${on ? "text-ink" : ""}`}
        >
          {label}
          <Icon size={12} className={on ? "opacity-100" : "opacity-0"} />
        </button>
      </th>
    );
  };

  const chip = (active: boolean, label: string, onClick: () => void, count?: number) => (
    <button
      key={label}
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-3 py-1 text-[13px] font-medium transition-colors ${
        active ? "border-brand bg-brand-soft text-brand" : "border-line-strong text-ink-2 hover:bg-page"
      }`}
    >
      {label}
      {count !== undefined && <span className="num ml-1 font-normal opacity-70">{count}</span>}
    </button>
  );

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <h2 className="text-[15px] font-semibold">
          Campaigns <span className="num font-normal text-ink-2">{rows.length}</span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {chip(platform === "all", "All platforms", () => onPlatform("all"))}
          {chip(platform === "google", "Google Ads", () => onPlatform("google"))}
          {chip(platform === "meta", "Meta Ads", () => onPlatform("meta"))}
          <span className="mx-1 h-5 w-px bg-line" />
          {chip(objective === "all", "All objectives", () => setObjective("all"))}
          {objectives.map((o) => chip(objective === o, OBJECTIVE_LABEL[o], () => setObjective(objective === o ? "all" : o)))}
          <span className="mx-1 h-5 w-px bg-line" />
          {chip(state === "all", "All statuses", () => setState("all"))}
          {chip(state === "running", "Enabled", () => setState(state === "running" ? "all" : "running"), runningCount)}
          {chip(state === "paused", "Paused", () => setState(state === "paused" ? "all" : "paused"), pausedCount)}
          <label className="relative ml-1">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a campaign"
              aria-label="Find a campaign"
              className="w-44 rounded-full border border-line-strong bg-surface py-1.5 pl-8 pr-3 text-[13px] placeholder:text-ink-3"
            />
          </label>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1280px] text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[12px] text-ink-2">
              {header("name", "Campaign", "sticky left-0 z-10 bg-surface pl-5 pr-3")}
              <th className="px-3 py-2.5 font-medium">Objective</th>
              {header("budget", "Budget")}
              {header("spend", "Spend")}
              {COLUMNS.map((col) => header(col.key, col.label))}
              {hasSales && header("roas", "ROAS")}
              {hasIs && header("is", "Impr. share")}
              {hasTarget && header("target", "Versus target", "px-3")}
              <th className="px-3 py-2.5 font-medium">Trend</th>
              {header("actions", "Actions", "pl-3 pr-5 text-right")}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ c, now, before, index, recs }) => {
              const key = PRIMARY_METRIC[c.objective];
              const v = metric(now, key);
              const delta = change(v, metric(before, key));
              const urgent = recs.some((r) => r.severity === "critical");
              const trend = dailySeries([c], range, offset).map((d) => metric(d, key));
              const good = delta === null ? 0 : METRICS[key].higherIsBetter ? delta : -delta;
              return (
                <tr
                  key={c.id}
                  onMouseEnter={() => onHover(c.id)}
                  onMouseLeave={() => onHover(null)}
                  className={`group relative border-b border-line transition-colors last:border-b-0 ${hovered === c.id ? "bg-brand-soft/40" : ""} ${c.status === "Paused" ? "text-ink-3" : ""}`}
                >
                  <td className={`sticky left-0 z-10 min-w-[280px] py-3 pl-5 pr-3 transition-colors ${hovered === c.id ? "bg-[#f3f7fe]" : "bg-surface"}`}>
                    <Link href={`/clients/${c.clientId}/campaigns/${c.id}`} className={`font-medium after:absolute ${c.status === "Paused" ? "text-ink-2" : "text-ink"} after:inset-0 group-hover:text-brand`}>
                      {c.name}
                    </Link>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-ink-2">
                      <PlatformBadge platform={c.platform} short />
                      <span className="whitespace-nowrap">· {c.channel}</span>
                      <StatusPill status={c.status} />
                    </div>
                  </td>
                  <td className="px-3 py-3 text-ink-2">{OBJECTIVE_LABEL[c.objective]}</td>
                  <td className="num px-3 py-3 text-right text-ink-2">{c.dailyBudget > 0 ? `${money(c.dailyBudget)}/day` : "Shared"}</td>
                  <td className="num px-3 py-3 text-right">{money(now.spend)}</td>
                  {COLUMNS.map((col) => {
                    const val = metric(now, col.key);
                    const empty = (col.key === "cpa" && now.conversions === 0) || ((col.key === "ctr" || col.key === "cpc") && now.clicks === 0 && now.impressions === 0) || (col.key === "cvr" && now.clicks === 0);
                    return (
                      <td key={col.key} className={`num whitespace-nowrap px-3 py-3 text-right ${col.key === key ? "font-semibold" : ""}`}>
                        {empty ? <span className="text-ink-3">–</span> : formatMetric(col.key, val)}
                        {col.key === key && !empty && delta !== null && <Delta value={delta} higherIsBetter={METRICS[key].higherIsBetter} />}
                      </td>
                    );
                  })}
                  {hasSales && (
                    <td className="num whitespace-nowrap px-3 py-3 text-right">{now.revenue > 0 ? formatMetric("roas", metric(now, "roas")) : <span className="text-ink-3">–</span>}</td>
                  )}
                  {hasIs && (
                    <td className="num whitespace-nowrap px-3 py-3 text-right">
                      {c.signals.impressionShare === undefined ? (
                        <span className="text-ink-3">–</span>
                      ) : (
                        <ShareBar
                          value={c.signals.impressionShare}
                          detail={`Top ${c.signals.topImpressionShare ?? "–"}% · Abs. top ${c.signals.absTopImpressionShare ?? "–"}% · Lost to budget ${c.signals.lostIsBudget ?? "–"}% · Lost to rank ${c.signals.lostIsRank ?? "–"}% (last 30 days)`}
                        />
                      )}
                    </td>
                  )}
                  {hasTarget && (
                    <td className="px-3 py-3">
                      {index === null || !c.target ? (
                        <span className="text-[12px] text-ink-3">No target</span>
                      ) : (
                        <TargetMeter index={index} label={c.target.kind === "roas" ? `${c.target.value.toFixed(1)}x` : money(c.target.value)} />
                      )}
                    </td>
                  )}
                  <td className="px-3 py-3">
                    <Sparkline values={trend} color={good < -2 ? "var(--color-bad)" : good > 2 ? "var(--color-good)" : "var(--color-ink-3)"} />
                  </td>
                  <td className="py-3 pl-3 pr-5 text-right">
                    {recs.length > 0 ? (
                      <span className={`num inline-block rounded-full px-2 py-0.5 text-[12px] font-medium ${urgent ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn"}`}>
                        {recs.length} to review
                      </span>
                    ) : (
                      <span className="text-[12px] text-ink-3">None</span>
                    )}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={20} className="px-5 py-8 text-center text-ink-2">No campaigns match these filters.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** A bar that fills to 100% at target and keeps going, capped at 150%, so over- and under-delivery read at a glance. */
function TargetMeter({ index, label }: { index: number; label: string }) {
  const tone = index >= 100 ? "bg-good" : index >= 85 ? "bg-warn" : "bg-bad";
  const text = index >= 100 ? "text-good" : index >= 85 ? "text-warn" : "text-bad";
  return (
    <div className="w-32" title={`${index.toFixed(0)}% of the ${label} target`}>
      <div className="relative h-1.5 rounded-full bg-line">
        <div className={`h-1.5 rounded-full ${tone}`} style={{ width: `${Math.min(100, (index / 150) * 100)}%` }} />
        <div className="absolute -top-1 h-3.5 w-0.5 rounded bg-ink" style={{ left: `${(100 / 150) * 100}%` }} />
      </div>
      <div className={`num mt-1 text-[12px] ${text}`}>
        {index.toFixed(0)}% <span className="text-ink-3">of {label}</span>
      </div>
    </div>
  );
}

/** Impression share as a number with a small bar; the breakdown shows on hover. */
function ShareBar({ value, detail }: { value: number; detail: string }) {
  return (
    <div title={detail} className="ml-auto w-20 cursor-help">
      <div>{value}%</div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
        <div className={`h-full rounded-full ${value >= 60 ? "bg-good" : value >= 30 ? "bg-warn" : "bg-bad"}`} style={{ width: `${Math.min(100, value)}%` }} />
      </div>
    </div>
  );
}
