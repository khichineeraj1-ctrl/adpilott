import { metric, money, pct, totals } from "./metrics";
import type { Campaign } from "./types";

export type Level = "good" | "warn" | "bad";
export interface Diagnostic {
  label: string;
  value: string;
  level: Level;
  note: string;
}

/** Lower is better: good below `a`, warning below `b`, otherwise bad. */
const low = (v: number, a: number, b: number): Level => (v < a ? "good" : v < b ? "warn" : "bad");
/** Higher is better. */
const high = (v: number, a: number, b: number): Level => (v >= a ? "good" : v >= b ? "warn" : "bad");

/** The health checks a marketer would run on this campaign, given its platform and objective. */
export function diagnose(c: Campaign): Diagnostic[] {
  const s = c.signals;
  const out: Diagnostic[] = [];
  const t7 = totals([c], 7);
  const util = (t7.spend / 7 / c.dailyBudget) * 100;

  if (c.dailyBudget > 0) out.push({
    label: "Budget used",
    value: pct(util, 0),
    level: util >= 85 ? "good" : util >= 70 ? "warn" : "bad",
    note: util >= 85 ? "Spending its daily budget" : "Under-delivering against budget",
  });

  if (c.target) {
    const t30 = totals([c], 30);
    const actual = c.target.kind === "roas" ? metric(t30, "roas") : metric(t30, "cpa");
    const ratio = c.target.kind === "roas" ? actual / c.target.value : c.target.value / actual;
    const show = (v: number) => (c.target!.kind === "roas" ? `${v.toFixed(2)}x` : money(v));
    out.push({
      label: c.target.kind === "roas" ? "ROAS vs target" : "Cost per lead vs target",
      value: `${show(actual)} / ${show(c.target.value)}`,
      level: high(ratio, 1, 0.85),
      note: ratio >= 1 ? "Beating target (30 days)" : `${pct((1 - ratio) * 100, 0)} off target (30 days)`,
    });
  }

  if (s.lostIsBudget !== undefined)
    out.push({ label: "Lost impression share (budget)", value: `${s.lostIsBudget}%`, level: low(s.lostIsBudget, 10, 20), note: "Auctions missed because the budget ran out" });
  if (s.lostIsRank !== undefined)
    out.push({ label: "Lost impression share (rank)", value: `${s.lostIsRank}%`, level: low(s.lostIsRank, 20, 35), note: "Auctions lost on bid × quality" });
  if (s.qualityScore !== undefined)
    out.push({ label: "Quality score", value: `${s.qualityScore}/10`, level: high(s.qualityScore, 7, 5), note: "Spend-weighted across keywords" });
  if (s.wastedSearchPct !== undefined)
    out.push({ label: "Non-converting search terms", value: `${s.wastedSearchPct}% of spend`, level: low(s.wastedSearchPct, 10, 15), note: "Spend on queries with zero conversions" });
  if (s.brandSharePct !== undefined)
    out.push({ label: "Brand share of conversions", value: `${s.brandSharePct}%`, level: low(s.brandSharePct, 25, 35), note: "High share inflates reported ROAS" });

  if (s.frequency7d !== undefined) {
    const f = s.frequency7d;
    const retargeting = /Retargeting/i.test(c.name);
    const level: Level =
      c.objective === "awareness"
        ? f >= 6 || f < 1.3 ? "bad" : f > 4 || f < 1.8 ? "warn" : "good"
        : retargeting ? low(f, 6, 8) : low(f, 3, 3.5);
    out.push({
      label: "Frequency (7 days)",
      value: f.toFixed(1),
      level,
      note: c.objective === "awareness" ? "Aim for 2–3 a week" : retargeting ? "Higher is normal for retargeting" : "Above ~3 fatigue sets in",
    });
  }
  if (s.weeklyConvPerAdSet !== undefined)
    out.push({ label: "Weekly results per ad set", value: `${s.weeklyConvPerAdSet} × ${s.adSets} ad set${s.adSets === 1 ? "" : "s"}`, level: high(s.weeklyConvPerAdSet, 50, 25), note: "About 50 needed to exit learning" });
  if (s.audienceOverlapPct !== undefined)
    out.push({ label: "Audience overlap", value: `${s.audienceOverlapPct}%`, level: low(s.audienceOverlapPct, 20, 30), note: "Ad sets competing for the same people" });
  if (s.activeCreatives !== undefined)
    out.push({ label: "Active creatives", value: String(s.activeCreatives), level: high(s.activeCreatives, 4, 3), note: "4–6 distinct concepts is healthy" });
  if (s.creativeAgeDays !== undefined)
    out.push({ label: "Newest creative", value: `${s.creativeAgeDays} days old`, level: low(s.creativeAgeDays, 30, 45), note: "Refresh every 2–3 weeks at scale" });
  if (s.qualifiedLeadRate !== undefined)
    out.push({ label: "Qualified lead rate", value: `${s.qualifiedLeadRate}%`, level: high(s.qualifiedLeadRate, 30, 25), note: "Leads accepted by the sales team" });
  if (s.hookRate !== undefined)
    out.push({ label: "Hook rate (3 seconds)", value: `${s.hookRate}%`, level: high(s.hookRate, 30, 25), note: "Viewers who watch past 3s" });
  if (s.lpvRate !== undefined)
    out.push({ label: "Landing page view rate", value: pct(s.lpvRate * 100, 0), level: high(s.lpvRate, 0.8, 0.7), note: "Clicks that actually load the page" });
  if (s.pageSpeedSec !== undefined)
    out.push({ label: "Mobile load time", value: `${s.pageSpeedSec}s`, level: low(s.pageSpeedSec, 2.6, 4), note: "Under 2.5s is the bar" });

  return out;
}
