import type { Campaign, Objective } from "./types";

export interface Totals {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
}

export type MetricKey =
  | "spend"
  | "revenue"
  | "conversions"
  | "impressions"
  | "clicks"
  | "roas"
  | "cpa"
  | "ctr"
  | "cpc"
  | "cpm"
  | "cvr";

const zero = (): Totals => ({ spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0 });

function add(a: Totals, b: Totals) {
  a.spend += b.spend;
  a.impressions += b.impressions;
  a.clicks += b.clicks;
  a.conversions += b.conversions;
  a.revenue += b.revenue;
}

/** Totals for `days` days, ending `offset` days before the last day of data. */
export function totals(list: Campaign[], days: number, offset = 0): Totals {
  const t = zero();
  for (const c of list) {
    const end = c.daily.length - offset;
    // A window that starts before the data does would be a partial total and
    // make comparisons lie, so it counts as "no data" instead.
    if (end - days < 0) continue;
    for (let i = end - days; i < end; i++) add(t, c.daily[i]);
  }
  return t;
}

/** One Totals per day across the given campaigns. */
export function dailySeries(list: Campaign[], days: number, offset = 0): (Totals & { date: string })[] {
  if (!list.length) return [];
  const end = list[0].daily.length - offset;
  const out: (Totals & { date: string })[] = [];
  if (end - days < 0) return out;
  for (let i = end - days; i < end; i++) {
    const t = { ...zero(), date: list[0].daily[i].date };
    for (const c of list) add(t, c.daily[i]);
    out.push(t);
  }
  return out;
}

const div = (a: number, b: number) => (b > 0 ? a / b : 0);

export function metric(t: Totals, key: MetricKey): number {
  switch (key) {
    case "roas": return div(t.revenue, t.spend);
    case "cpa": return div(t.spend, t.conversions);
    case "ctr": return div(t.clicks, t.impressions);
    case "cpc": return div(t.spend, t.clicks);
    case "cpm": return div(t.spend, t.impressions) * 1000;
    case "cvr": return div(t.conversions, t.clicks);
    default: return t[key];
  }
}

export const METRICS: Record<MetricKey, { label: string; higherIsBetter: boolean | null; kind: "money" | "num" | "pct" | "x" }> = {
  spend: { label: "Spend", higherIsBetter: null, kind: "money" },
  revenue: { label: "Revenue", higherIsBetter: true, kind: "money" },
  conversions: { label: "Conversions", higherIsBetter: true, kind: "num" },
  impressions: { label: "Impressions", higherIsBetter: true, kind: "num" },
  clicks: { label: "Clicks", higherIsBetter: true, kind: "num" },
  roas: { label: "ROAS", higherIsBetter: true, kind: "x" },
  cpa: { label: "Cost / conv.", higherIsBetter: false, kind: "money" },
  ctr: { label: "CTR", higherIsBetter: true, kind: "pct" },
  cpc: { label: "Avg. CPC", higherIsBetter: false, kind: "money" },
  cpm: { label: "CPM", higherIsBetter: false, kind: "money" },
  cvr: { label: "Conv. rate", higherIsBetter: true, kind: "pct" },
};

/** The scorecards a marketer checks first, by campaign objective. */
export const OBJECTIVE_METRICS: Record<Objective, MetricKey[]> = {
  sales: ["roas", "revenue", "spend", "conversions"],
  leads: ["cpa", "conversions", "spend", "cvr"],
  traffic: ["cpc", "clicks", "ctr", "spend"],
  awareness: ["cpm", "impressions", "spend", "ctr"],
};

export const OBJECTIVE_LABEL: Record<Objective, string> = {
  sales: "Sales",
  leads: "Leads",
  traffic: "Traffic",
  awareness: "Awareness",
};

export const PRIMARY_METRIC: Record<Objective, MetricKey> = {
  sales: "roas",
  leads: "cpa",
  traffic: "cpc",
  awareness: "cpm",
};

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const inrCompact = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", notation: "compact", maximumFractionDigits: 1 });
const inr2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const num = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const numCompact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });

export function money(n: number) {
  if (Math.abs(n) >= 100_000) return inrCompact.format(n);
  if (n === 0) return "₹0";
  if (Math.abs(n) < 100) return inr2.format(n);
  return inr.format(n);
}
export function count(n: number) {
  return Math.abs(n) >= 100_000 ? numCompact.format(n) : num.format(n);
}
export const pct = (n: number, digits = 1) => `${n.toFixed(digits)}%`;

export function formatMetric(key: MetricKey, v: number) {
  switch (METRICS[key].kind) {
    case "money": return money(v);
    case "pct": return pct(v * 100, 2);
    case "x": return `${v.toFixed(2)}x`;
    default: return count(v);
  }
}

/** Percentage change, or null when there is nothing to compare against. */
export function change(now: number, before: number) {
  return before > 0 ? ((now - before) / before) * 100 : null;
}

export function shortDate(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** Month-to-date pacing against a monthly budget, as of the last day of data. */
export function pacing(list: Campaign[], monthlyBudget: number) {
  const lastDay = list[0]?.daily.at(-1)?.date ?? new Date().toISOString().slice(0, 10);
  const end = new Date(lastDay + "T00:00:00Z");
  const elapsed = end.getUTCDate();
  const daysInMonth = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  const mtd = totals(list, elapsed).spend;
  const runRate = totals(list, 7).spend / 7;
  const projected = mtd + runRate * (daysInMonth - elapsed);
  return {
    mtd,
    projected,
    elapsed,
    daysInMonth,
    expectedPct: (elapsed / daysInMonth) * 100,
    spentPct: monthlyBudget > 0 ? (mtd / monthlyBudget) * 100 : 0,
    projectedPct: monthlyBudget > 0 ? (projected / monthlyBudget) * 100 : 100,
  };
}

/**
 * How a set of campaigns is doing against their own targets, as a single
 * spend-weighted percentage: 100 is exactly on target, above is better.
 * Lets clients judged on ROAS and clients judged on cost per lead share a scale.
 */
export function targetIndex(list: Campaign[], days: number, offset = 0): number | null {
  let weighted = 0;
  let spend = 0;
  for (const c of list) {
    if (!c.target) continue;
    const t = totals([c], days, offset);
    if (t.spend <= 0 || t.conversions <= 0) continue;
    const ratio = c.target.kind === "roas" ? metric(t, "roas") / c.target.value : c.target.value / metric(t, "cpa");
    weighted += ratio * t.spend;
    spend += t.spend;
  }
  return spend > 0 ? (weighted / spend) * 100 : null;
}
