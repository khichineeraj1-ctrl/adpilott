"use client";

import { useState } from "react";
import { formatMetric, metric, METRICS, money, pct, PRIMARY_METRIC, totals, type MetricKey, type Totals } from "@/lib/metrics";
import type { Campaign, Objective } from "@/lib/types";
import { Delta } from "./ui";

/** What "more" means for each objective. */
const VOLUME: Record<Objective, MetricKey> = { sales: "revenue", leads: "conversions", traffic: "clicks", awareness: "impressions" };

const W = 560;
const H = 170;
const PAD = { top: 14, right: 16, bottom: 28, left: 12 };

/**
 * "What if I change the budget?" A slider over the daily budget with the
 * projected month alongside. The projection is a simple diminishing-returns
 * curve, not a forecast from the ad platform: results grow more slowly than
 * spend, and how much more slowly depends on what is limiting the campaign.
 */
export function BudgetSimulator({ campaign: c, recommended }: { campaign: Campaign; recommended?: number }) {
  const base = totals([c], 30);
  const [budget, setBudget] = useState(c.dailyBudget);
  if (c.dailyBudget <= 0 || base.spend <= 0) return null;

  const s = c.signals;
  const dailySpend = base.spend / 30;
  const used = Math.min(1, dailySpend / c.dailyBudget);
  // A campaign that cannot spend what it has will not spend more because the budget grew.
  const throttled = used < 0.7;

  // How strongly results follow spend. 1 would be proportional.
  const [elasticity, reason] =
    c.platform === "google" && (s.lostIsBudget ?? 0) >= 15
      ? [0.9, `it is losing ${s.lostIsBudget}% of impressions to budget, so extra spend buys demand that already exists`]
      : c.platform === "meta" && (s.frequency7d ?? 0) >= 3.2
        ? [0.55, `frequency is already ${s.frequency7d!.toFixed(1)}, so extra spend mostly reaches the same people again`]
        : [0.75, "extra spend reaches less ready-to-buy people than the current spend does"];

  const project = (b: number): Totals => {
    const spend = (throttled ? Math.min(b, dailySpend) : b * used) * 30;
    const f = Math.pow(spend / base.spend, elasticity);
    return { spend, impressions: base.impressions * f, clicks: base.clicks * f, conversions: base.conversions * f, revenue: base.revenue * f };
  };

  const volume = VOLUME[c.objective];
  const efficiency = PRIMARY_METRIC[c.objective];
  const now = project(c.dailyBudget);
  const next = project(budget);
  const min = Math.round((c.dailyBudget * 0.5) / 100) * 100;
  const max = Math.round((c.dailyBudget * 2) / 100) * 100;
  const step = Math.max(50, Math.round((c.dailyBudget * 0.05) / 50) * 50);

  const top = metric(project(max), volume) * 1.08;
  const x = (b: number) => PAD.left + ((b - min) / (max - min)) * (W - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + (1 - v / top) * (H - PAD.top - PAD.bottom);
  const curve = Array.from({ length: 41 }, (_, i) => {
    const b = min + ((max - min) * i) / 40;
    return `${i ? "L" : "M"}${x(b).toFixed(1)},${y(metric(project(b), volume)).toFixed(1)}`;
  }).join(" ");

  const eff = metric(next, efficiency);
  const target = c.target?.value;
  const onTarget = target === undefined ? null : c.target!.kind === "roas" ? eff >= target : eff <= target;
  const changed = budget !== c.dailyBudget;

  const tiles: { label: string; key: MetricKey }[] = [
    { label: "Monthly spend", key: "spend" },
    { label: `Monthly ${METRICS[volume].label.toLowerCase()}`, key: volume },
    { label: METRICS[efficiency].label, key: efficiency },
  ];

  return (
    <section className="card px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">Budget simulator</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-2">Drag to see what a different daily budget would probably do over a month.</p>
        </div>
        <div className="flex gap-2">
          {recommended !== undefined && recommended !== budget && (
            <button onClick={() => setBudget(recommended)} className="rounded-full border border-brand bg-brand-soft px-3 py-1 text-[12.5px] font-medium text-brand">
              Try recommended {money(recommended)}
            </button>
          )}
          {changed && (
            <button onClick={() => setBudget(c.dailyBudget)} className="rounded-full border border-line-strong px-3 py-1 text-[12.5px] font-medium text-ink-2 hover:bg-page">
              Reset
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_300px]">
        <div>
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Projected ${METRICS[volume].label.toLowerCase()} by daily budget`}>
            <line x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} stroke="var(--color-line-strong)" />
            <path d={curve} fill="none" stroke="var(--color-ink-3)" strokeWidth={2} />
            {/* Today */}
            <line x1={x(c.dailyBudget)} x2={x(c.dailyBudget)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--color-line-strong)" strokeDasharray="3 3" />
            <text x={x(c.dailyBudget)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--color-ink-2)">Today {money(c.dailyBudget)}</text>
            <circle cx={x(c.dailyBudget)} cy={y(metric(now, volume))} r={4} fill="var(--color-surface)" stroke="var(--color-ink-2)" strokeWidth={2} />
            {recommended !== undefined && recommended >= min && recommended <= max && (
              <g>
                <line x1={x(recommended)} x2={x(recommended)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--color-brand)" strokeDasharray="3 3" opacity={0.6} />
                <text x={x(recommended)} y={PAD.top - 3} textAnchor="middle" fontSize="11" fill="var(--color-brand)">Recommended</text>
              </g>
            )}
            {changed && (
              <g>
                <line x1={x(budget)} x2={x(budget)} y1={y(metric(next, volume))} y2={H - PAD.bottom} stroke="var(--color-brand)" />
                <circle cx={x(budget)} cy={y(metric(next, volume))} r={6} fill="var(--color-brand)" stroke="var(--color-surface)" strokeWidth={2} />
              </g>
            )}
          </svg>
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={budget}
            onChange={(e) => setBudget(Number(e.target.value))}
            aria-label="Daily budget"
            className="mt-1 w-full accent-[var(--color-brand)]"
            style={{ paddingLeft: `${(PAD.left / W) * 100}%`, paddingRight: `${(PAD.right / W) * 100}%` }}
          />
          <div className="num mt-1 flex items-baseline justify-between text-[12px] text-ink-2">
            <span>{money(min)}</span>
            <span className="text-[15px] font-semibold text-ink">
              {money(budget)}/day
              {changed && <span className={`ml-2 text-[12px] font-medium ${budget > c.dailyBudget ? "text-brand" : "text-ink-2"}`}>{budget > c.dailyBudget ? "+" : "−"}{pct(Math.abs(budget / c.dailyBudget - 1) * 100, 0)}</span>}
            </span>
            <span>{money(max)}</span>
          </div>
        </div>

        <div className="space-y-3">
          {tiles.map(({ label, key }) => {
            const v = metric(next, key);
            const was = metric(now, key);
            return (
              <div key={key} className="flex items-baseline justify-between gap-3 border-b border-line pb-2.5 last:border-b-0">
                <span className="text-[12.5px] text-ink-2">{label}</span>
                <span className="text-right">
                  <span className="num text-[17px] font-semibold tracking-tight">{formatMetric(key, v)}</span>
                  {changed && (
                    <span className="ml-2">
                      <Delta value={was > 0 ? ((v - was) / was) * 100 : null} higherIsBetter={METRICS[key].higherIsBetter} />
                    </span>
                  )}
                </span>
              </div>
            );
          })}
          {onTarget !== null && (
            <p className={`text-[12.5px] font-medium ${onTarget ? "text-good" : "text-bad"}`}>
              {onTarget ? "Still meets" : "Misses"} the {c.target!.kind === "roas" ? `${target!.toFixed(1)}x ROAS` : `${money(target!)} CPA`} target at this budget.
            </p>
          )}
        </div>
      </div>

      <p className="mt-3 border-t border-line pt-3 text-[12px] leading-relaxed text-ink-2">
        {throttled ? (
          <>
            <b className="font-medium text-ink">Raising the budget will not help here.</b> The campaign only spends {pct(used * 100, 0)} of what it has, so the limit is the bid target, not money. Loosen the target first.
          </>
        ) : (
          <>
            An estimate, not a platform forecast. It assumes results grow at about {Math.round(elasticity * 100)}% of the rate of spend, because {reason}.
          </>
        )}
      </p>
    </section>
  );
}
