"use client";

import { useState } from "react";
import { notFound, useParams } from "next/navigation";
import { CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";
import { BudgetSimulator } from "@/components/BudgetSimulator";
import { EntityBreakdown } from "@/components/EntityBreakdown";
import { PerformancePanel } from "@/components/PerformancePanel";
import { RecommendationCard } from "@/components/RecommendationCard";
import { SearchVisibility } from "@/components/SearchVisibility";
import { PageHeader, PlatformBadge } from "@/components/ui";
import { diagnose, type Level } from "@/lib/diagnostics";
import { money, OBJECTIVE_LABEL, OBJECTIVE_METRICS } from "@/lib/metrics";
import { useData } from "@/components/DataProvider";
import { useStore } from "@/lib/store";

const LEVEL: Record<Level, { Icon: typeof CircleCheck; cls: string; label: string }> = {
  good: { Icon: CircleCheck, cls: "text-good", label: "Healthy" },
  warn: { Icon: TriangleAlert, cls: "text-warn", label: "Watch" },
  bad: { Icon: CircleAlert, cls: "text-bad", label: "Problem" },
};

export default function CampaignPage() {
  const { clientId, campaignId } = useParams<{ clientId: string; campaignId: string }>();
  const { statuses } = useStore();
  const { getClient, getCampaign, recommendations } = useData();
  const [level, setLevel] = useState<Level | "all">("all");
  const client = getClient(clientId);
  const campaign = getCampaign(campaignId);
  if (!client || !campaign || campaign.clientId !== client.id) notFound();

  const recs = recommendations.filter((r) => r.campaignId === campaign.id);
  const openCount = recs.filter((r) => !statuses[r.id]).length;
  const checks = diagnose(campaign);
  const order: Level[] = ["bad", "warn", "good"];
  checks.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));

  // If any open recommendation proposes a budget for this campaign, mark it on the simulator.
  const recommendedBudget = recommendations
    .filter((r) => !statuses[r.id])
    .flatMap((r) => r.changes)
    .find((ch) => ch.op?.type === "budget" && ch.op.campaignId === campaign.id)?.op;

  const facts = [
    ["Objective", OBJECTIVE_LABEL[campaign.objective]],
    ["Type", campaign.channel],
    ["Bidding", campaign.bidStrategy],
    ["Budget", `${money(campaign.dailyBudget)}/day`],
    ...(campaign.target
      ? [[campaign.target.kind === "roas" ? "Target ROAS" : "Target CPA", campaign.target.kind === "roas" ? `${campaign.target.value.toFixed(1)}x` : money(campaign.target.value)]]
      : []),
    ["Status", campaign.status],
  ];

  return (
    <>
      <PageHeader
        title={campaign.name}
        crumbs={[
          { label: "All clients", href: "/" },
          { label: client.name, href: `/clients/${client.id}` },
        ]}
        subtitle={<PlatformBadge platform={campaign.platform} />}
      />

      <dl className="card mb-6 flex flex-wrap gap-x-10 gap-y-3 px-5 py-4">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="text-[12px] text-ink-2">{k}</dt>
            <dd className="num mt-0.5 text-[13.5px] font-medium">{v}</dd>
          </div>
        ))}
      </dl>

      <section className="mb-8">
        <h2 className="text-[15px] font-semibold">What to change</h2>
        <p className="mb-3 mt-0.5 text-[13px] text-ink-2">
          {recs.length === 0
            ? `Nothing to change. This campaign is doing what a ${OBJECTIVE_LABEL[campaign.objective].toLowerCase()} campaign should.`
            : `${openCount} open, each with the exact edits to make · written for a ${OBJECTIVE_LABEL[campaign.objective].toLowerCase()} objective on ${campaign.platform === "google" ? "Google Ads" : "Meta Ads"}.`}
        </p>
        <div className="space-y-3">
          {recs.map((r, i) => <RecommendationCard key={r.id} rec={r} defaultOpen={!statuses[r.id] && i < 3} showContext={false} />)}
        </div>
      </section>

      <PerformancePanel campaigns={[campaign]} metrics={OBJECTIVE_METRICS[campaign.objective]} split="previous" />

      <SearchVisibility campaign={campaign} />


      <div className="mt-6">
        <BudgetSimulator key={campaign.id} campaign={campaign} recommended={recommendedBudget?.type === "budget" ? recommendedBudget.amount : undefined} />
      </div>

      <div className="mt-6">
        <EntityBreakdown campaign={campaign} />
      </div>

      <section className="card mt-6 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold">Health checks</h2>
            <p className="mt-0.5 text-[12px] text-ink-2">The signals behind the recommendations, worst first.</p>
          </div>
          <div className="flex gap-2">
            {(["all", "bad", "warn", "good"] as const).map((l) => {
              const n = l === "all" ? checks.length : checks.filter((d) => d.level === l).length;
              return (
                <button
                  key={l}
                  onClick={() => setLevel(l)}
                  aria-pressed={level === l}
                  disabled={n === 0}
                  className={`rounded-full border px-3 py-1 text-[13px] font-medium disabled:opacity-40 ${level === l ? "border-brand bg-brand-soft text-brand" : "border-line-strong text-ink-2 hover:bg-page"}`}
                >
                  {l === "all" ? "All" : LEVEL[l].label} <span className="num font-normal">{n}</span>
                </button>
              );
            })}
          </div>
        </div>
        <ul className="grid sm:grid-cols-2 xl:grid-cols-3">
          {checks.filter((d) => level === "all" || d.level === level).map((d) => {
            const { Icon, cls, label } = LEVEL[d.level];
            return (
              <li key={d.label} className="flex gap-3 border-b border-line px-5 py-3.5 sm:border-r">
                <Icon size={18} className={`mt-0.5 shrink-0 ${cls}`} aria-label={label} />
                <div className="min-w-0">
                  <div className="text-[12.5px] text-ink-2">{d.label}</div>
                  <div className="num text-[15px] font-semibold">{d.value}</div>
                  <div className="text-[12px] text-ink-2">{d.note}</div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
