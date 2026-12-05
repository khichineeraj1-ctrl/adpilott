import type { Campaign } from "@/lib/types";

const BARS: { key: keyof Campaign["signals"]; label: string; lost?: boolean }[] = [
  { key: "impressionShare", label: "Impression share" },
  { key: "topImpressionShare", label: "Top of page" },
  { key: "absTopImpressionShare", label: "Absolute top (position 1)" },
  { key: "lostIsBudget", label: "Lost to budget", lost: true },
  { key: "lostIsRank", label: "Lost to ad rank", lost: true },
];

/** How often a Search or Shopping campaign shows when it could, and who it competes with. */
export function SearchVisibility({ campaign }: { campaign: Campaign }) {
  const s = campaign.signals;
  if (campaign.platform !== "google" || s.impressionShare === undefined) return null;
  const rivals = campaign.entities?.competitors ?? [];

  return (
    <section className="card mt-6 overflow-hidden">
      <div className="border-b border-line px-5 py-3.5">
        <h2 className="text-[15px] font-semibold">Search visibility</h2>
        <p className="mt-0.5 text-[12px] text-ink-2">Share of the searches this campaign was eligible for, last 30 days.</p>
      </div>
      <div className="grid gap-x-8 gap-y-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-5">
        {BARS.map(({ key, label, lost }) => {
          const v = s[key] as number | undefined;
          return (
            <div key={key}>
              <div className="text-[12px] text-ink-2">{label}</div>
              <div className="num mt-0.5 text-[18px] font-semibold tracking-tight">{v === undefined ? "–" : `${v}%`}</div>
              {v !== undefined && (
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line">
                  <div
                    className={`h-full rounded-full transition-[width] duration-700 ${lost ? (v >= 20 ? "bg-bad" : "bg-warn") : v >= 60 ? "bg-good" : v >= 30 ? "bg-warn" : "bg-bad"}`}
                    style={{ width: `${Math.min(100, v)}%` }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="border-t border-line px-5 py-4">
        <h3 className="text-[13.5px] font-semibold">Auction insights</h3>
        {rivals.length ? (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[640px] text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[12px] text-ink-2">
                  <th className="py-2 font-medium">Competitor</th>
                  {["Impr. share", "Overlap rate", "Position above", "Top of page", "Abs. top", "You outrank"].map((h) => (
                    <th key={h} className="py-2 text-right font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rivals.map((r) => (
                  <tr key={r.domain} className="border-b border-line last:border-b-0">
                    <td className="py-2 font-medium">{r.domain}</td>
                    {[r.impressionShare, r.overlapRate, r.positionAboveRate, r.topRate, r.absTopRate, r.outrankingShare].map((v, i) => (
                      <td key={i} className="num py-2 text-right">{v}%</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-1 text-[12.5px] text-ink-2">
            Google does not share auction insights (competitor domains, overlap, outranking) with most API connections, so they are not available here yet.
            See them in Google Ads under Campaigns → Insights and reports → Auction insights.
          </p>
        )}
      </div>
    </section>
  );
}
