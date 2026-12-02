"use client";

import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { change, dailySeries, formatMetric, metric, METRICS, shortDate, totals, type MetricKey } from "@/lib/metrics";
import { useWindow } from "./DataProvider";
import type { Campaign } from "@/lib/types";
import { Delta } from "./ui";

interface Series {
  key: string;
  name: string;
  color: string;
  dashed?: boolean;
}

const GOOGLE: Series = { key: "google", name: "Google Ads", color: "var(--color-google)" };
const META: Series = { key: "meta", name: "Meta Ads", color: "var(--color-meta)" };

/**
 * Scorecards that double as the chart's metric picker, the way Google Ads'
 * overview works. `split` decides what the lines compare: the two platforms,
 * or this period against the one before it.
 */
export function PerformancePanel({
  campaigns,
  metrics,
  split,
}: {
  campaigns: Campaign[];
  metrics: MetricKey[];
  /** What the lines compare to begin with. With more than one platform present, the viewer can switch. */
  split: "platform" | "previous";
}) {
  const { range, offset, label, custom } = useWindow();
  const [picked, setPicked] = useState<MetricKey>(metrics[0]);
  const selected = metrics.includes(picked) ? picked : metrics[0];
  const [mode, setMode] = useState(split);
  const canSwitch = new Set(campaigns.map((c) => c.platform)).size > 1;

  const now = totals(campaigns, range, offset);
  const before = totals(campaigns, range, offset + range);

  let series: Series[];
  let rows: Record<string, number | string>[];

  if (mode === "platform") {
    const g = campaigns.filter((c) => c.platform === "google");
    const m = campaigns.filter((c) => c.platform === "meta");
    series = [...(g.length ? [GOOGLE] : []), ...(m.length ? [META] : [])];
    const gs = dailySeries(g, range, offset);
    const ms = dailySeries(m, range, offset);
    rows = (gs.length ? gs : ms).map((d, i) => ({
      label: shortDate(d.date),
      ...(gs[i] ? { google: metric(gs[i], selected) } : {}),
      ...(ms[i] ? { meta: metric(ms[i], selected) } : {}),
    }));
  } else {
    const color = canSwitch ? "var(--color-ink)" : campaigns[0]?.platform === "meta" ? META.color : GOOGLE.color;
    series = [
      { key: "current", name: label, color },
      { key: "previous", name: custom ? `${range} days before` : `Previous ${range} days`, color: "var(--color-ink-3)", dashed: true },
    ];
    const cur = dailySeries(campaigns, range, offset);
    const prev = dailySeries(campaigns, range, offset + range);
    rows = cur.map((d, i) => ({
      label: shortDate(d.date),
      current: metric(d, selected),
      ...(prev[i] ? { previous: metric(prev[i], selected), previousLabel: shortDate(prev[i].date) } : {}),
    }));
  }

  return (
    <section className="card overflow-hidden">
      <div className="grid grid-cols-2 border-b border-line md:grid-cols-4">
        {metrics.map((key) => {
          const v = metric(now, key);
          const active = key === selected;
          return (
            <button
              key={key}
              onClick={() => setPicked(key)}
              aria-pressed={active}
              className={`relative border-line px-5 py-4 text-left transition-colors md:border-r md:last:border-r-0 ${
                active ? "bg-brand-soft/50" : "hover:bg-page"
              }`}
            >
              {active && <span className="absolute inset-x-0 top-0 h-[3px] bg-brand" />}
              <div className={`text-[13px] ${active ? "font-medium text-brand" : "text-ink-2"}`}>{METRICS[key].label}</div>
              <div className="num mt-1 text-[24px] font-semibold leading-tight tracking-tight">{formatMetric(key, v)}</div>
              <div className="mt-1 flex items-center gap-1.5">
                <Delta value={change(v, metric(before, key))} higherIsBetter={METRICS[key].higherIsBetter} />
                <span className="text-[12px] text-ink-3">vs prior period</span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="px-5 pb-4 pt-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[13px] font-medium">{METRICS[selected].label} by day</h2>
          <div className="flex flex-wrap items-center gap-4">
            {canSwitch && (
              <div className="flex rounded-full border border-line-strong p-0.5" role="group" aria-label="Compare">
                {(["platform", "previous"] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setMode(m)}
                    aria-pressed={mode === m}
                    className={`rounded-full px-2.5 py-1 text-[12px] font-medium ${mode === m ? "bg-brand-soft text-brand" : "text-ink-2 hover:bg-page"}`}
                  >
                    {m === "platform" ? "By platform" : "vs previous period"}
                  </button>
                ))}
              </div>
            )}
            {series.map((s) => (
              <span key={s.key} className="flex items-center gap-1.5 text-[12px] text-ink-2">
                <svg width="18" height="6" aria-hidden>
                  <line x1="0" y1="3" x2="18" y2="3" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? "4 3" : undefined} />
                </svg>
                {s.name}
              </span>
            ))}
          </div>
        </div>
        <div className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--color-line)" vertical={false} />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={{ stroke: "var(--color-line-strong)" }}
                tick={{ fontSize: 12, fill: "var(--color-ink-2)" }}
                minTickGap={40}
              />
              <YAxis
                width={64}
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 12, fill: "var(--color-ink-2)" }}
                tickFormatter={(v: number) => formatMetric(selected, v)}
                domain={[0, "auto"]}
              />
              <Tooltip
                cursor={{ stroke: "var(--color-ink-3)", strokeWidth: 1 }}
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0].payload as Record<string, string | number>;
                  return (
                    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[12px] shadow-md">
                      <div className="mb-1 font-medium">{label}</div>
                      {series.map((s) =>
                        row[s.key] === undefined ? null : (
                          <div key={s.key} className="flex items-center justify-between gap-5 py-0.5">
                            <span className="flex items-center gap-1.5 text-ink-2">
                              <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                              {s.key === "previous" ? `${row.previousLabel}` : s.name}
                            </span>
                            <span className="num font-medium">{formatMetric(selected, Number(row[s.key]))}</span>
                          </div>
                        ),
                      )}
                    </div>
                  );
                }}
              />
              {series.map((s) => (
                <Line
                  key={s.key}
                  dataKey={s.key}
                  type="monotone"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeDasharray={s.dashed ? "4 3" : undefined}
                  dot={false}
                  activeDot={{ r: 4, stroke: "var(--color-surface)", strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
