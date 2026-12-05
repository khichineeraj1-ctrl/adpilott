"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RecommendationCard } from "@/components/RecommendationCard";
import { PageHeader, SeverityPill } from "@/components/ui";
import { useData } from "@/components/DataProvider";
import { useStore } from "@/lib/store";
import type { Category, Platform, Severity } from "@/lib/types";

const TABS = [
  { key: "open", label: "Open" },
  { key: "applied", label: "Applied" },
  { key: "dismissed", label: "Dismissed" },
] as const;

const SEVERITIES: Severity[] = ["critical", "high", "medium", "opportunity"];

function Inbox() {
  const params = useSearchParams();
  const { statuses } = useStore();
  const { clients, recommendations, getCampaign } = useData();
  const categories = [...new Set(recommendations.map((r) => r.category))].sort() as Category[];
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("open");
  const [client, setClient] = useState(params.get("client") ?? "all");
  const [platform, setPlatform] = useState<Platform | "all">("all");
  const [category, setCategory] = useState<Category | "all">("all");
  const [channel, setChannel] = useState("all");
  const channelOf = (r: (typeof recommendations)[number]) => r.channel ?? (r.campaignId ? getCampaign(r.campaignId)?.channel : undefined) ?? "Account-wide";
  const channels = [...new Set(recommendations.map(channelOf))].sort((a, b) => (a === "Account-wide" ? 1 : b === "Account-wide" ? -1 : a.localeCompare(b)));
  const fromUrl = params.get("severity") as Severity | null;
  const [severity, setSeverity] = useState<Severity | "all">(fromUrl && SEVERITIES.includes(fromUrl) ? fromUrl : "all");

  const inTab = (id: string) => (statuses[id] ?? "open") === tab;
  const scoped = recommendations.filter(
    (r) =>
      inTab(r.id) &&
      (client === "all" || r.clientId === client) &&
      (platform === "all" || r.platform === platform) &&
      (category === "all" || r.category === category) &&
      (channel === "all" || channelOf(r) === channel),
  );
  const list = scoped.filter((r) => severity === "all" || r.severity === severity);

  const select = "rounded-full border border-line-strong bg-surface px-3 py-1.5 text-[13px] text-ink";

  return (
    <>
      <PageHeader
        title="Recommendations"
        subtitle="Every open action across your clients, ranked by urgency and estimated impact."
        showRange={false}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex rounded-full border border-line-strong bg-surface p-0.5" role="tablist">
          {TABS.map((t) => {
            const n = recommendations.filter((r) => (statuses[r.id] ?? "open") === t.key).length;
            return (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`rounded-full px-3 py-1.5 text-[13px] font-medium ${tab === t.key ? "bg-brand-soft text-brand" : "text-ink-2 hover:bg-page"}`}
              >
                {t.label} <span className="num font-normal">{n}</span>
              </button>
            );
          })}
        </div>
        <select aria-label="Client" className={select} value={client} onChange={(e) => setClient(e.target.value)}>
          <option value="all">All clients</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select aria-label="Platform" className={select} value={platform} onChange={(e) => setPlatform(e.target.value as Platform | "all")}>
          <option value="all">All platforms</option>
          <option value="google">Google Ads</option>
          <option value="meta">Meta Ads</option>
        </select>
        <select aria-label="Campaign type" className={select} value={channel} onChange={(e) => setChannel(e.target.value)}>
          <option value="all">All campaign types</option>
          {channels.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select aria-label="Category" className={select} value={category} onChange={(e) => setCategory(e.target.value as Category | "all")}>
          <option value="all">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        {SEVERITIES.map((s) => {
          const n = scoped.filter((r) => r.severity === s).length;
          const active = severity === s;
          return (
            <button
              key={s}
              onClick={() => setSeverity(active ? "all" : s)}
              aria-pressed={active}
              className={`flex items-center gap-2 rounded-lg border bg-surface px-3 py-2 ${active ? "border-brand ring-1 ring-brand" : "border-line hover:border-line-strong"}`}
            >
              <SeverityPill severity={s} />
              <span className="num text-[15px] font-semibold">{n}</span>
            </button>
          );
        })}
      </div>

      <div className="space-y-3">
        {list.map((r) => <RecommendationCard key={r.id} rec={r} />)}
        {list.length === 0 && (
          <div className="card px-5 py-10 text-center text-ink-2">
            {tab === "open" ? "No open recommendations match these filters." : `Nothing ${tab} yet.`}
          </div>
        )}
      </div>
    </>
  );
}

export default function RecommendationsPage() {
  return (
    <Suspense>
      <Inbox />
    </Suspense>
  );
}
