"use client";

import Link from "next/link";
import { money, pct } from "@/lib/metrics";

export interface MapPoint {
  id: string;
  name: string;
  href: string;
  spend: number;
  /** Performance against target; 100 is on target. */
  index: number;
  /** Number shown inside the bubble; also sets its size. */
  count: number;
  /** Key into the legend, which decides the bubble's colour. */
  group: string;
  /** Extra lines for the hover card. */
  detail?: [string, string][];
}

export interface MapGroup {
  key: string;
  label: string;
  color: string;
  soft: string;
}

const W = 760;
const H = 300;
const PAD = { top: 18, right: 24, bottom: 38, left: 52 };

/** Round spend ticks (1, 2, 5 × 10ⁿ) inside the data's range, for the log axis. */
function spendTicks(min: number, max: number) {
  const out: number[] = [];
  for (let p = Math.floor(Math.log10(min)); p <= Math.ceil(Math.log10(max)); p++) {
    for (const m of [1, 2, 5]) {
      const v = m * 10 ** p;
      if (v >= min && v <= max) out.push(v);
    }
  }
  return out.length > 6 ? out.filter((_, i) => i % 2 === 0) : out;
}

/**
 * Spend (across) against performance versus target (up), one bubble per
 * client or campaign. Big spenders below the line are where attention pays
 * off most. Hovering links to the table beside it; clicking opens the item.
 */
export function BubbleMap({
  title,
  hint,
  groups,
  points,
  active,
  onHover,
}: {
  title: string;
  hint: string;
  groups: MapGroup[];
  points: MapPoint[];
  active: string | null;
  onHover: (id: string | null) => void;
}) {
  if (points.length === 0) return null;
  const group = (key: string) => groups.find((g) => g.key === key) ?? groups[0];

  const spends = points.map((p) => p.spend);
  const minX = Math.min(...spends) * 0.7;
  const maxX = Math.max(...spends) * 1.4;
  const lo = Math.max(0, Math.min(70, ...points.map((p) => p.index)) - 8);
  const hi = Math.min(260, Math.max(130, ...points.map((p) => p.index)) + 8);

  const x = (v: number) => PAD.left + ((Math.log10(v) - Math.log10(minX)) / (Math.log10(maxX) - Math.log10(minX))) * (W - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + (1 - (Math.min(hi, v) - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom);
  const r = (n: number) => Math.min(26, 9 + n * 2.6);
  const yTicks = [25, 50, 75, 100, 125, 150, 175, 200, 225, 250].filter((t) => t > lo && t < hi);
  const ticks = yTicks.length > 6 ? yTicks.filter((t) => t % 50 === 0) : yTicks;

  // Put each name above its bubble, or below when that would collide with a name already placed.
  const placed: { x1: number; x2: number; y: number }[] = [];
  const labelY = new Map<string, number>();
  for (const p of [...points].sort((a, b) => a.spend - b.spend)) {
    const half = p.name.length * 3.3;
    const cx = x(p.spend);
    const above = y(p.index) - r(p.count) - 7;
    const below = y(p.index) + r(p.count) + 15;
    const clash = (ly: number) => placed.some((l) => Math.abs(l.y - ly) < 13 && cx - half < l.x2 && cx + half > l.x1);
    const ly = clash(above) && !clash(below) ? below : above;
    placed.push({ x1: cx - half, x2: cx + half, y: ly });
    labelY.set(p.id, ly);
  }

  const hovered = points.find((p) => p.id === active);
  // Draw the hovered bubble last so it sits on top of its neighbours.
  const ordered = [...points].sort((a, b) => Number(a.id === active) - Number(b.id === active) || b.count - a.count);

  return (
    <section className="card px-5 pb-3 pt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-2">{hint}</p>
        </div>
        <div className="flex items-center gap-4 text-[12px] text-ink-2">
          {groups.map((g) => (
            <span key={g.key} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: g.color }} />
              {g.label}
            </span>
          ))}
        </div>
      </div>

      <div className="relative mt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={title}>
          {/* Below-target band, so the zone that needs attention reads at a glance. */}
          <rect x={PAD.left} y={y(100)} width={W - PAD.left - PAD.right} height={H - PAD.bottom - y(100)} fill="var(--color-bad-soft)" opacity={0.35} />
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 100 ? "var(--color-ink-3)" : "var(--color-line)"} strokeDasharray={t === 100 ? "4 3" : undefined} />
              <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--color-ink-2)">{t}%</text>
            </g>
          ))}
          <text x={W - PAD.right} y={y(100) - 6} textAnchor="end" fontSize="11" fill="var(--color-ink-2)">On target</text>
          <text x={W - PAD.right} y={H - PAD.bottom - 8} textAnchor="end" fontSize="11" fill="var(--color-bad)">Below target</text>
          {spendTicks(minX, maxX).map((t) => (
            <text key={t} x={x(t)} y={H - PAD.bottom + 16} textAnchor="middle" fontSize="11" fill="var(--color-ink-2)">{money(t)}</text>
          ))}
          <line x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} stroke="var(--color-line-strong)" />
          <text x={(PAD.left + W - PAD.right) / 2} y={H - 4} textAnchor="middle" fontSize="11" fill="var(--color-ink-3)">Spend in period (log scale)</text>

          {ordered.map((p) => {
            const g = group(p.group);
            const on = p.id === active;
            const dim = active !== null && !on;
            return (
              <Link
                key={p.id}
                href={p.href}
                aria-label={`${p.name}: ${money(p.spend)} spend, ${pct(p.index, 0)} of target`}
                className="cursor-pointer outline-none"
                style={{ opacity: dim ? 0.35 : 1, transition: "opacity 150ms" }}
                onMouseEnter={() => onHover(p.id)}
                onMouseLeave={() => onHover(null)}
                onFocus={() => onHover(p.id)}
                onBlur={() => onHover(null)}
              >
                <circle
                  cx={x(p.spend)}
                  cy={y(p.index)}
                  r={r(p.count) + (on ? 3 : 0)}
                  fill={g.soft}
                  stroke={g.color}
                  strokeWidth={on ? 2.5 : 1.5}
                  style={{ transition: "r 150ms, stroke-width 150ms" }}
                />
                <text x={x(p.spend)} y={y(p.index) + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--color-ink)">{p.count}</text>
                {(points.length <= 8 || on) && (
                  <text x={x(p.spend)} y={labelY.get(p.id)} textAnchor="middle" fontSize="11.5" fontWeight={on ? 600 : 400} fill="var(--color-ink)">
                    {p.name.length > 30 ? `${p.name.slice(0, 29)}…` : p.name}
                  </text>
                )}
              </Link>
            );
          })}
        </svg>

        {hovered && (
          <div
            className="pointer-events-none absolute z-10 w-56 rounded-xl border border-line bg-surface px-3 py-2 text-[12px] shadow-md"
            style={{
              left: `${(x(hovered.spend) / W) * 100}%`,
              top: `${((y(hovered.index) + r(hovered.count) + 8) / H) * 100}%`,
              transform: `translateX(${x(hovered.spend) > W * 0.7 ? "-90%" : x(hovered.spend) < W * 0.25 ? "-10%" : "-50%"})`,
            }}
          >
            <div className="font-medium">{hovered.name}</div>
            <dl className="num mt-1 space-y-0.5 text-ink-2">
              <div className="flex justify-between"><dt>Spend</dt><dd className="font-medium text-ink">{money(hovered.spend)}</dd></div>
              <div className="flex justify-between"><dt>Versus target</dt><dd className="font-medium text-ink">{pct(hovered.index, 0)}</dd></div>
              {hovered.detail?.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3"><dt>{k}</dt><dd className="text-right font-medium text-ink">{v}</dd></div>
              ))}
            </dl>
          </div>
        )}
      </div>
    </section>
  );
}

export const HEALTH_GROUPS: MapGroup[] = [
  { key: "good", label: "Healthy", color: "var(--color-good)", soft: "var(--color-good-soft)" },
  { key: "warn", label: "Needs work", color: "var(--color-warn)", soft: "var(--color-warn-soft)" },
  { key: "bad", label: "At risk", color: "var(--color-bad)", soft: "var(--color-bad-soft)" },
];

export const PLATFORM_GROUPS: MapGroup[] = [
  { key: "google", label: "Google Ads", color: "var(--color-google)", soft: "#e8f0fe" },
  { key: "meta", label: "Meta Ads", color: "var(--color-meta)", soft: "#fdefe2" },
];
