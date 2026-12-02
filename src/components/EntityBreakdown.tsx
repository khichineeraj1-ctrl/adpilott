"use client";

import { useState } from "react";
import { money, pct } from "@/lib/metrics";
import type { Campaign } from "@/lib/types";

type Tab = "searchTerms" | "keywords" | "ads" | "adSets";
const LABEL: Record<Tab, string> = { searchTerms: "Wasted search terms", keywords: "Low-quality keywords", ads: "Ads", adSets: "Ad sets" };

interface Row {
  name: string;
  /** Bar length, 0–1. */
  share: number;
  value: string;
  tone: "bad" | "warn" | "good" | "neutral";
  detail: string;
}

const BAR = { bad: "bg-bad", warn: "bg-warn", good: "bg-good", neutral: "bg-ink-3" };

/** The named items inside a campaign that the recommendations refer to, as ranked bars. */
export function EntityBreakdown({ campaign }: { campaign: Campaign }) {
  const e = campaign.entities ?? {};
  const tabs = (Object.keys(LABEL) as Tab[]).filter((t) => e[t]?.length);
  const [picked, setPicked] = useState<Tab | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  if (tabs.length === 0) return null;
  const tab = picked && tabs.includes(picked) ? picked : tabs[0];

  let rows: Row[] = [];
  let caption = "";
  if (tab === "searchTerms") {
    const list = [...e.searchTerms!].sort((a, b) => b.cost - a.cost);
    const max = list[0].cost;
    caption = "Search terms that spent in the last 30 days without converting, by cost.";
    rows = list.map((t) => ({ name: t.term, share: t.cost / max, value: money(t.cost), tone: "bad", detail: `${t.clicks} clicks · ${t.conversions} conversions` }));
  } else if (tab === "keywords") {
    const list = [...e.keywords!].sort((a, b) => b.cost - a.cost);
    const max = list[0].cost;
    caption = "Keywords with a quality score of 5 or lower, by cost.";
    rows = list.map((k) => ({ name: `${k.text} (${k.match.toLowerCase()})`, share: k.cost / max, value: money(k.cost), tone: k.qualityScore <= 3 ? "bad" : "warn", detail: `Quality score ${k.qualityScore}/10 · ${k.conversions} conversions` }));
  } else if (tab === "ads") {
    const list = [...e.ads!].sort((a, b) => b.spend - a.spend);
    const max = list[0].spend;
    const spend = list.reduce((a, b) => a + b.spend, 0);
    const avg = list.reduce((a, b) => a + b.ctr * b.spend, 0) / spend;
    caption = `Ads by spend. Colour shows click-through rate against the campaign average of ${pct(avg * 100, 2)}.`;
    rows = list.map((a) => ({
      name: a.name,
      share: a.spend / max,
      value: money(a.spend),
      tone: list.length === 1 ? "neutral" : a.ctr < avg * 0.75 ? "bad" : a.ctr > avg * 1.05 ? "good" : "neutral",
      detail: `${a.format} · CTR ${pct(a.ctr * 100, 2)} · ${a.ageDays} days old${a.hookRate !== undefined ? ` · hook rate ${a.hookRate}%` : ""}`,
    }));
  } else {
    const list = [...e.adSets!].sort((a, b) => b.weeklyResults - a.weeklyResults);
    const max = Math.max(50, list[0].weeklyResults);
    caption = "Ad sets by weekly results. About 50 a week are needed to leave the learning phase.";
    rows = list.map((a) => ({ name: a.name, share: a.weeklyResults / max, value: `${a.weeklyResults}/week`, tone: a.weeklyResults >= 50 ? "good" : a.weeklyResults >= 25 ? "warn" : "bad", detail: `${money(a.dailyBudget)}/day budget` }));
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <h2 className="text-[15px] font-semibold">Inside this campaign</h2>
        <div className="flex gap-2" role="tablist">
          {tabs.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setPicked(t)}
              className={`rounded-full border px-3 py-1 text-[13px] font-medium ${tab === t ? "border-brand bg-brand-soft text-brand" : "border-line-strong text-ink-2 hover:bg-page"}`}
            >
              {LABEL[t]} <span className="num font-normal">{e[t]!.length}</span>
            </button>
          ))}
        </div>
      </div>
      <p className="px-5 pt-3 text-[12.5px] text-ink-2">{caption}</p>
      <ul className="px-5 pb-4 pt-2">
        {rows.map((r) => (
          <li
            key={r.name}
            onMouseEnter={() => setFocus(r.name)}
            onMouseLeave={() => setFocus(null)}
            className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-4 rounded-lg px-2 py-2 transition-opacity"
            style={{ opacity: focus && focus !== r.name ? 0.45 : 1 }}
          >
            <div className="min-w-0">
              <div className="truncate text-[13px] font-medium">{r.name}</div>
              <div className="num truncate text-[12px] text-ink-2">{r.detail}</div>
            </div>
            <div className="h-2 rounded-full bg-line">
              <div className={`h-2 rounded-full ${BAR[r.tone]}`} style={{ width: `${Math.max(2, r.share * 100)}%` }} />
            </div>
            <div className="num w-20 text-right text-[13px] font-medium">{r.value}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
