"use client";

import { createContext, useContext, useMemo } from "react";
import type { Dataset } from "@/lib/data";
import { shortDate } from "@/lib/metrics";
import { buildRecommendations } from "@/lib/recommendations";
import { useStore } from "@/lib/store";
import type { Campaign, Client, Recommendation } from "@/lib/types";

/** The signed-in person as the browser needs to know them. Null while the app runs as an open demo. */
export interface ViewerInfo {
  email: string;
  name?: string;
  role: "admin" | "manager" | "client";
  plan?: "managed" | "self";
}

interface Data extends Dataset {
  viewer: ViewerInfo | null;
  recommendations: Recommendation[];
  /** Last day covered by the data, as YYYY-MM-DD. */
  lastDay?: string;
  getClient(id: string): Client | undefined;
  getCampaign(id: string): Campaign | undefined;
  campaignsFor(clientId: string): Campaign[];
}

const Ctx = createContext<Data | null>(null);

/** Holds whichever dataset the server loaded (sample or synced) and the recommendations derived from it. */
export function DataProvider({ dataset, viewer, children }: { dataset: Dataset; viewer: ViewerInfo | null; children: React.ReactNode }) {
  const value = useMemo<Data>(
    () => ({
      ...dataset,
      viewer,
      recommendations: buildRecommendations(dataset),
      lastDay: dataset.campaigns[0]?.daily.at(-1)?.date,
      getClient: (id) => dataset.clients.find((c) => c.id === id),
      getCampaign: (id) => dataset.campaigns.find((c) => c.id === id),
      campaignsFor: (clientId) => dataset.campaigns.filter((c) => c.clientId === clientId),
    }),
    [dataset, viewer],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useData() {
  const data = useContext(Ctx);
  if (!data) throw new Error("useData must be used inside <DataProvider>");
  return data;
}

/** Recommendations that have not been applied or dismissed. */
export function useOpenRecs() {
  const { recommendations } = useData();
  const { statuses } = useStore();
  return useMemo(() => recommendations.filter((r) => !statuses[r.id]), [recommendations, statuses]);
}

const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/**
 * The reporting window every screen reads: how many days, and how far back
 * from the latest data it ends. A preset is "the last N days"; a custom range
 * is clamped to the days the data actually covers.
 */
export function useWindow() {
  const { range, custom } = useStore();
  const { lastDay, campaigns } = useData();
  const firstDay = campaigns[0]?.daily[0]?.date;
  return useMemo(() => {
    if (custom && lastDay && firstDay) {
      const to = custom.to > lastDay ? lastDay : custom.to < firstDay ? firstDay : custom.to;
      const from = custom.from < firstDay ? firstDay : custom.from > to ? to : custom.from;
      return { range: daysBetween(from, to) + 1, offset: daysBetween(to, lastDay), custom: true, from, to, firstDay, lastDay, label: `${shortDate(from)} – ${shortDate(to)}` };
    }
    const to = lastDay ?? "";
    const from = lastDay ? new Date(Date.parse(lastDay) - (range - 1) * DAY).toISOString().slice(0, 10) : "";
    return { range, offset: 0, custom: false, from, to, firstDay, lastDay, label: `Last ${range} days` };
  }, [range, custom, lastDay, firstDay]);
}
