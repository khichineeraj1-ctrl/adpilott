"use client";

import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, CalendarDays, ChevronRight, Info, OctagonAlert, TrendingUp, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { setCustomRange, setRange } from "@/lib/store";
import { useWindow } from "./DataProvider";
import { money, pct, shortDate } from "@/lib/metrics";
import { SEVERITY_LABEL } from "@/lib/recommendations";
import type { Platform, Severity } from "@/lib/types";

export function PageHeader({
  title,
  subtitle,
  crumbs = [],
  showRange = true,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  crumbs?: { label: string; href: string }[];
  showRange?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <header className="mb-6">
      {crumbs.length > 0 && (
        <nav className="mb-2 flex flex-wrap items-center gap-1 text-[13px] text-ink-2" aria-label="Breadcrumb">
          {crumbs.map((c) => (
            <span key={c.href} className="flex items-center gap-1">
              <Link href={c.href} className="hover:text-brand hover:underline">{c.label}</Link>
              <ChevronRight size={14} className="text-ink-3" />
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[28px] font-medium leading-tight tracking-tight">{title}</h1>
          {subtitle && <div className="mt-1.5 text-ink-2">{subtitle}</div>}
        </div>
        <div className="flex items-center gap-3">
          {children}
          {showRange && <DateRange />}
        </div>
      </div>
    </header>
  );
}

const RANGES = [7, 14, 30, 60];

/** Preset lengths plus a custom from–to picker, limited to the days the data covers. */
export function DateRange() {
  const w = useWindow();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(w.from);
  const [to, setTo] = useState(w.to);
  const valid = Boolean(from && to && from <= to);

  const pill = (active: boolean) =>
    `rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors ${active ? "bg-brand-soft text-brand" : "text-ink-2 hover:bg-page"}`;

  return (
    <div className="relative">
      <div className="flex rounded-full border border-line-strong bg-surface p-0.5" role="group" aria-label="Date range">
        {RANGES.map((d) => (
          <button
            key={d}
            onClick={() => {
              setRange(d);
              setOpen(false);
            }}
            aria-pressed={!w.custom && w.range === d}
            className={pill(!w.custom && w.range === d)}
          >
            {d} days
          </button>
        ))}
        <button
          onClick={() => {
            // Start the picker from whatever is on screen now.
            setFrom(w.from);
            setTo(w.to);
            setOpen(!open);
          }}
          aria-pressed={w.custom}
          aria-expanded={open}
          className={`${pill(w.custom)} inline-flex items-center gap-1.5 whitespace-nowrap`}
        >
          <CalendarDays size={14} />
          {w.custom ? w.label : "Custom"}
        </button>
      </div>

      {open && (
        <div className="absolute right-0 z-20 mt-2 w-[300px] rounded-2xl border border-line bg-surface p-4 shadow-lg">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-[12px] text-ink-2">
              From
              <input type="date" value={from} min={w.firstDay} max={to || w.lastDay} onChange={(e) => setFrom(e.target.value)} className="mt-1 w-full rounded-lg border border-line-strong px-2 py-1.5 text-[13px] text-ink" />
            </label>
            <label className="text-[12px] text-ink-2">
              To
              <input type="date" value={to} min={from || w.firstDay} max={w.lastDay} onChange={(e) => setTo(e.target.value)} className="mt-1 w-full rounded-lg border border-line-strong px-2 py-1.5 text-[13px] text-ink" />
            </label>
          </div>
          {w.firstDay && w.lastDay && (
            <p className="mt-2 text-[12px] text-ink-2">
              Data is available from {shortDate(w.firstDay)} to {shortDate(w.lastDay)}.
            </p>
          )}
          <div className="mt-3 flex justify-end gap-2">
            <button onClick={() => setOpen(false)} className="rounded-full border border-line-strong px-3 py-1.5 text-[13px] font-medium hover:bg-page">Cancel</button>
            <button
              onClick={() => {
                setCustomRange(from, to);
                setOpen(false);
              }}
              disabled={!valid}
              className="rounded-full bg-brand px-4 py-1.5 text-[13px] font-medium text-white hover:brightness-95 disabled:opacity-50"
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function PlatformBadge({ platform, short = false }: { platform: Platform; short?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-ink-2 ${short ? "" : "text-[13px]"}`}>
      <span className={`h-2 w-2 rounded-full ${platform === "google" ? "bg-google" : "bg-meta"}`} />
      {platform === "google" ? (short ? "Google" : "Google Ads") : short ? "Meta" : "Meta Ads"}
    </span>
  );
}

/** Period-over-period change. `higherIsBetter: null` renders neutral (e.g. spend). */
export function Delta({ value, higherIsBetter }: { value: number | null; higherIsBetter: boolean | null }) {
  if (value === null) return <span className="text-[12px] text-ink-3">–</span>;
  const up = value >= 0;
  const good = higherIsBetter === null || Math.abs(value) < 0.5 ? null : up === higherIsBetter;
  const tone = good === null ? "text-ink-2" : good ? "text-good" : "text-bad";
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`num inline-flex items-center gap-0.5 text-[12px] font-medium ${tone}`}>
      <Icon size={13} strokeWidth={2.25} />
      {pct(Math.abs(value), 1)}
    </span>
  );
}

const SEVERITY_STYLE: Record<Severity, { cls: string; Icon: typeof Info }> = {
  critical: { cls: "bg-bad-soft text-bad", Icon: OctagonAlert },
  high: { cls: "bg-warn-soft text-warn", Icon: TriangleAlert },
  medium: { cls: "bg-page text-ink-2 border border-line", Icon: Info },
  opportunity: { cls: "bg-good-soft text-good", Icon: TrendingUp },
};

export function SeverityPill({ severity }: { severity: Severity }) {
  const { cls, Icon } = SEVERITY_STYLE[severity];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium ${cls}`}>
      <Icon size={12} strokeWidth={2.25} />
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

export function HealthBadge({ score }: { score: number }) {
  const tone = score >= 80 ? "text-good bg-good-soft" : score >= 60 ? "text-warn bg-warn-soft" : "text-bad bg-bad-soft";
  const label = score >= 80 ? "Healthy" : score >= 60 ? "Needs work" : "At risk";
  return (
    <span className={`num inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium ${tone}`}>
      {score}
      <span className="font-normal">{label}</span>
    </span>
  );
}

/** Month-to-date spend against budget, with a tick where spend should be today. */
export function PacingBar({ spentPct, expectedPct, projectedPct, compact = false }: { spentPct: number; expectedPct: number; projectedPct: number; compact?: boolean }) {
  const tone = projectedPct > 106 ? "bg-bad" : projectedPct < 90 ? "bg-warn" : "bg-good";
  const text = projectedPct > 106 ? "text-bad" : projectedPct < 90 ? "text-warn" : "text-good";
  return (
    <div className={compact ? "w-36" : "w-full"}>
      <div className="relative h-1.5 rounded-full bg-line">
        <div className={`h-1.5 rounded-full ${tone}`} style={{ width: `${Math.min(100, spentPct)}%` }} />
        <div className="absolute -top-1 h-3.5 w-0.5 rounded bg-ink" style={{ left: `${expectedPct}%` }} title="Where spend should be today" />
      </div>
      <div className={`num mt-1 text-[12px] ${text}`}>
        {projectedPct > 106 ? "Overpacing" : projectedPct < 90 ? "Underpacing" : "On pace"} · {pct(projectedPct, 0)} projected
      </div>
    </div>
  );
}

export function Sparkline({ values, color = "var(--color-ink-3)" }: { values: number[]; color?: string }) {
  if (values.length < 2) return null;
  const w = 72, h = 22;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 2 - ((v - min) / span) * (h - 4)}`).join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div>
      <div className="text-[12px] text-ink-2">{label}</div>
      <div className="num mt-0.5 text-[20px] font-semibold tracking-tight">{value}</div>
      {sub && <div className="mt-0.5 text-[12px] text-ink-2">{sub}</div>}
    </div>
  );
}

export const budgetLabel = (n: number) => `${money(n)}/day`;
