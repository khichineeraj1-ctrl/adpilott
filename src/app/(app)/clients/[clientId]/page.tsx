"use client";

import Link from "next/link";
import { useState } from "react";
import { notFound, useParams } from "next/navigation";
import { BubbleMap, PLATFORM_GROUPS, type MapPoint } from "@/components/BubbleMap";
import { CampaignTable } from "@/components/CampaignTable";
import { PerformancePanel } from "@/components/PerformancePanel";
import { RecommendationCard } from "@/components/RecommendationCard";
import { HealthBadge, PacingBar, PageHeader, PlatformBadge } from "@/components/ui";
import { formatMetric, metric, money, pacing, pct, PRIMARY_METRIC, METRICS, targetIndex, totals, type MetricKey } from "@/lib/metrics";
import { healthScore } from "@/lib/recommendations";
import { useData, useOpenRecs, useWindow } from "@/components/DataProvider";
import type { Platform } from "@/lib/types";

const CLIENT_METRICS: Record<string, MetricKey[]> = {
  sales: ["revenue", "roas", "spend", "conversions"],
  leads: ["conversions", "cpa", "spend", "cvr"],
};

export default function ClientPage() {
  const { clientId } = useParams<{ clientId: string }>();
  const { range, offset, label } = useWindow();
  const { getClient, campaignsFor } = useData();
  const open = useOpenRecs();
  const [platform, setPlatform] = useState<Platform | "all">("all");
  const [hovered, setHovered] = useState<string | null>(null);
  const client = getClient(clientId);
  if (!client) notFound();

  const list = campaignsFor(client.id);
  const recs = open.filter((r) => r.clientId === client.id);
  const p = pacing(list, client.monthlyBudget);
  const total = totals(list, range, offset);
  const key = PRIMARY_METRIC[client.northStar];

  const platforms = (["google", "meta"] as Platform[])
    .map((platform) => {
      const all = list.filter((c) => c.platform === platform);
      const core = all.filter((c) => c.objective === client.northStar);
      return { platform, spend: totals(all, range, offset).spend, kpi: metric(totals(core, range, offset), key), n: all.length };
    })
    .filter((x) => x.n > 0);

  // One bubble per campaign that has a target to be measured against.
  const points: MapPoint[] = list
    .filter((c) => platform === "all" || c.platform === platform)
    .flatMap((c) => {
      const index = targetIndex([c], range, offset);
      const spend = totals([c], range, offset).spend;
      if (index === null || spend <= 0) return [];
      const t = totals([c], range, offset);
      return [{
        id: c.id,
        name: c.name,
        href: `/clients/${client.id}/campaigns/${c.id}`,
        spend,
        index,
        count: recs.filter((r) => r.campaignId === c.id).length,
        group: c.platform,
        detail: [
          [c.target!.kind === "roas" ? "ROAS / target" : "CPA / target", c.target!.kind === "roas" ? `${metric(t, "roas").toFixed(2)}x / ${c.target!.value.toFixed(1)}x` : `${money(metric(t, "cpa"))} / ${money(c.target!.value)}`],
          ["Open actions", String(recs.filter((r) => r.campaignId === c.id).length)],
        ] as [string, string][],
      }];
    });
  const untargeted = list.filter((c) => !c.target).length;

  return (
    <>
      <PageHeader
        title={client.name}
        crumbs={[{ label: "All clients", href: "/" }]}
        subtitle={
          <span className="flex flex-wrap items-center gap-3">
            <span>{client.industry} · {client.tier}</span>
            <HealthBadge score={healthScore(recs)} />
          </span>
        }
      />

      <PerformancePanel campaigns={list} metrics={CLIENT_METRICS[client.northStar] ?? CLIENT_METRICS.sales} split="platform" />

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="card px-5 py-4">
          <h2 className="text-[15px] font-semibold">Monthly budget</h2>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="num text-[24px] font-semibold tracking-tight">{money(p.mtd)}</span>
            <span className="text-ink-2">of {money(client.monthlyBudget)} · day {p.elapsed} of {p.daysInMonth}</span>
          </div>
          <div className="mt-4">
            <PacingBar spentPct={p.spentPct} expectedPct={p.expectedPct} projectedPct={p.projectedPct} />
          </div>
          <p className="mt-2 text-[13px] text-ink-2">
            At the last 7 days&apos; run rate the month closes at <span className="num font-medium text-ink">{money(p.projected)}</span>. The tick marks where spend should be today.
          </p>
        </section>

        <section className="card px-5 py-4">
          <h2 className="text-[15px] font-semibold">Platform mix</h2>
          <p className="mt-0.5 text-[12px] text-ink-2">Click a platform to filter the campaigns below · share of spend, {label.toLowerCase()} · {key === "cpa" ? "cost per lead" : METRICS[key].label} on {client.northStar} campaigns</p>
          <div className="-mx-3 mt-3 space-y-1">
            {platforms.map((x) => {
              const share = total.spend > 0 ? (x.spend / total.spend) * 100 : 0;
              return (
                <button
                  key={x.platform}
                  onClick={() => setPlatform(platform === x.platform ? "all" : x.platform)}
                  aria-pressed={platform === x.platform}
                  title={`Show only ${x.platform === "google" ? "Google Ads" : "Meta Ads"} campaigns below`}
                  className={`block w-full rounded-xl px-3 py-2 text-left transition-colors ${platform === x.platform ? "bg-brand-soft/60 ring-1 ring-brand" : "hover:bg-page"} ${platform !== "all" && platform !== x.platform ? "opacity-50" : ""}`}
                >
                  <div className="flex items-center justify-between text-[13px]">
                    <PlatformBadge platform={x.platform} />
                    <span className="num">
                      <span className="font-medium">{money(x.spend)}</span>
                      <span className="text-ink-2"> · {pct(share, 0)} · {formatMetric(key, x.kpi)}</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-line">
                    <div className={`h-2 rounded-full ${x.platform === "google" ? "bg-google" : "bg-meta"}`} style={{ width: `${share}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      <section className="mt-8">
        <div className="mb-3 flex items-end justify-between">
          <div>
            <h2 className="text-[15px] font-semibold">Recommended actions</h2>
            <p className="mt-0.5 text-[13px] text-ink-2">{recs.length} open for this client, most urgent first.</p>
          </div>
          {recs.length > 4 && (
            <Link href={`/recommendations?client=${client.id}`} className="text-[13px] font-medium text-brand hover:underline">View all {recs.length}</Link>
          )}
        </div>
        <div className="space-y-3">
          {recs.slice(0, 4).map((r) => <RecommendationCard key={r.id} rec={r} />)}
          {recs.length === 0 && <div className="card px-5 py-8 text-center text-ink-2">No open recommendations for this client.</div>}
        </div>
      </section>

      <div className="mt-8">
        <BubbleMap
          title="Campaigns at a glance"
          hint={`Spend against performance versus each campaign's own target. Bubble size is open actions.${untargeted ? ` ${untargeted} campaign${untargeted === 1 ? "" : "s"} without a target ${untargeted === 1 ? "is" : "are"} not shown.` : ""}`}
          groups={PLATFORM_GROUPS.filter((g) => list.some((c) => c.platform === g.key))}
          points={points}
          active={hovered}
          onHover={setHovered}
        />
      </div>

      <div className="mt-6">
        <CampaignTable campaigns={list} platform={platform} onPlatform={setPlatform} hovered={hovered} onHover={setHovered} />
      </div>
    </>
  );
}
