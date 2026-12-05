import type { Campaign, Client, DayMetrics, Entities, Objective, Platform, Signals } from "./types";

/**
 * SAMPLE DATA. Everything in this file is generated, not pulled from real ad
 * accounts. It stands in for the Google Ads API and Meta Marketing API until
 * accounts are connected; the rest of the app only reads
 * a `Dataset`, so live connectors (see src/lib/server) slot in without other changes.
 */

/** Last full day of data. Fixed so the sample is identical on every load. */
export const DATA_END = "2026-11-20";
export const HISTORY_DAYS = 90;

export const clients: Client[] = [
  { id: "lumiere", name: "Lumière Skincare", industry: "D2C beauty", tier: "Enterprise", monthlyBudget: 4_600_000, northStar: "sales" },
  { id: "kiraana", name: "Kiraana Express", industry: "Quick commerce", tier: "Enterprise", monthlyBudget: 7_500_000, northStar: "sales" },
  { id: "urbannest", name: "UrbanNest Realty", industry: "Real estate", tier: "Enterprise", monthlyBudget: 3_000_000, northStar: "leads" },
  { id: "trailmate", name: "TrailMate Outdoors", industry: "E-commerce", tier: "Mid-market", monthlyBudget: 1_450_000, northStar: "sales" },
  { id: "fitfuel", name: "FitFuel Nutrition", industry: "D2C nutrition", tier: "Mid-market", monthlyBudget: 820_000, northStar: "sales" },
  {
    id: "bloom", name: "Bloom Dental Clinics", industry: "Local healthcare", tier: "Small business", monthlyBudget: 240_000, northStar: "leads",
    audiences: {
      lists: [
        { name: "All visitors (Google Ads)", kind: "Website and app visitors", searchSize: 4200, displaySize: 11000 },
        { name: "Appointment bookers", kind: "Website and app visitors", searchSize: 300, displaySize: 900 },
      ],
      // Google has no in-market segments for health services, so a dental clinic gets none.
      inMarket: [],
    },
  },
];

interface Spec {
  id: string;
  client: string;
  name: string;
  platform: Platform;
  channel: string;
  objective: Objective;
  budget: number;
  bid: string;
  target?: Campaign["target"];
  status?: Campaign["status"];
  /** Share of daily budget actually spent. */
  util?: number;
  cpm: number;
  ctr: number;
  cvr: number;
  aov: number;
  /** Fractional change that builds over the last three weeks. */
  drift?: { ctr?: number; cvr?: number; cpm?: number };
  /** Conversions stop recording for the last N days. */
  breakTracking?: number;
  sig: Signals;
  /** Search terms that spend without converting. */
  wasteTerms?: string[];
  /** [text, match type, quality score, share of spend, conversions] */
  lowKeywords?: [string, string, number, number, number][];
  /** [name, format, share of spend, CTR vs campaign average, age in days, hook rate] */
  ads?: [string, string, number, number, number, number?][];
  /** [name, weekly results, share of budget] */
  adSets?: [string, number, number][];
}

const roas = (value: number) => ({ kind: "roas" as const, value });
const cpa = (value: number) => ({ kind: "cpa" as const, value });

const specs: Spec[] = [
  // Lumière Skincare
  { id: "lum-pmax", client: "lumiere", name: "PMax | All Products", platform: "google", channel: "Performance Max", objective: "sales", budget: 45000, bid: "Maximise conversion value (tROAS)", target: roas(4), cpm: 400, ctr: 0.016, cvr: 0.055, aov: 1900, sig: { lostIsBudget: 9, brandSharePct: 42 } },
  { id: "lum-brand", client: "lumiere", name: "Search | Brand", platform: "google", channel: "Search", objective: "sales", budget: 8000, bid: "Target impression share", target: roas(8), cpm: 2500, ctr: 0.22, cvr: 0.09, aov: 1800, sig: { lostIsBudget: 3, lostIsRank: 6, qualityScore: 9, wastedSearchPct: 4 } },
  { id: "lum-generic", client: "lumiere", name: "Search | Skincare Generic", platform: "google", channel: "Search", objective: "sales", budget: 22000, bid: "Maximise conversion value (tROAS)", target: roas(2.5), cpm: 1600, ctr: 0.05, cvr: 0.036, aov: 1850, sig: { lostIsBudget: 6, lostIsRank: 22, qualityScore: 6, wastedSearchPct: 24 },
    wasteTerms: ["how to remove dark circles at home", "skincare routine for teenagers free", "dermatologist near me", "vitamin c serum side effects", "diy face mask for glowing skin", "skincare jobs in mumbai", "niacinamide vs retinol difference", "glowderm customer care number"] },
  { id: "lum-asc", client: "lumiere", name: "Advantage+ | Prospecting", platform: "meta", channel: "Advantage+ Shopping", objective: "sales", budget: 60000, bid: "Highest value", target: roas(2.4), cpm: 210, ctr: 0.016, cvr: 0.02, aov: 1950, drift: { ctr: -0.36, cpm: 0.1 }, sig: { frequency7d: 3.8, adSets: 1, weeklyConvPerAdSet: 540, activeCreatives: 6, creativeAgeDays: 52, audienceOverlapPct: 8 },
    ads: [["UGC | Morning routine", "Video", 0.34, 1.28, 52], ["Static | Before-after", "Image", 0.22, 0.6, 88], ["Carousel | Bestsellers", "Carousel", 0.16, 0.66, 81], ["Video | Founder story", "Video", 0.12, 1.06, 64], ["Static | 20% off", "Image", 0.1, 0.57, 95], ["UGC | Dermat review", "Video", 0.06, 1.12, 57]] },
  { id: "lum-rt", client: "lumiere", name: "Retargeting | 30-day visitors", platform: "meta", channel: "Catalogue sales", objective: "sales", budget: 12000, bid: "Highest value", target: roas(5), cpm: 380, ctr: 0.022, cvr: 0.06, aov: 2000, sig: { frequency7d: 5.4, adSets: 2, weeklyConvPerAdSet: 140, activeCreatives: 8, creativeAgeDays: 20, audienceOverlapPct: 14 } },
  { id: "lum-reach", client: "lumiere", name: "Reach | Serum Launch Video", platform: "meta", channel: "Reach & video", objective: "awareness", budget: 15000, bid: "Lowest CPM", cpm: 85, ctr: 0.004, cvr: 0, aov: 0, sig: { frequency7d: 7.2, hookRate: 19, activeCreatives: 2, creativeAgeDays: 34 },
    ads: [["Video | Serum launch 30s", "Video", 0.7, 1, 34, 17], ["Video | Serum launch 15s", "Video", 0.3, 1, 34, 24]] },

  // Kiraana Express
  { id: "kir-reach", client: "kiraana", name: "Reach | Festive Sale", platform: "meta", channel: "Reach & video", objective: "awareness", budget: 70000, bid: "Lowest CPM", cpm: 70, ctr: 0.005, cvr: 0, aov: 0, sig: { frequency7d: 2.4, hookRate: 34, activeCreatives: 5, creativeAgeDays: 12 } },
  { id: "kir-asc", client: "kiraana", name: "Advantage+ | New Customers", platform: "meta", channel: "Advantage+ Shopping", objective: "sales", budget: 90000, bid: "Highest volume", target: roas(1.6), cpm: 180, ctr: 0.016, cvr: 0.032, aov: 620, sig: { frequency7d: 2.9, adSets: 1, weeklyConvPerAdSet: 1700, activeCreatives: 9, creativeAgeDays: 18, audienceOverlapPct: 12 } },
  { id: "kir-search", client: "kiraana", name: "Search | Grocery Delivery", platform: "google", channel: "Search", objective: "sales", budget: 50000, bid: "Maximise conversion value (tROAS)", target: roas(3), status: "Limited by budget", util: 1, cpm: 900, ctr: 0.1, cvr: 0.06, aov: 600, sig: { lostIsBudget: 22, lostIsRank: 11, qualityScore: 8, wastedSearchPct: 7 } },
  { id: "kir-pmax", client: "kiraana", name: "PMax | Catalogue", platform: "google", channel: "Performance Max", objective: "sales", budget: 30000, bid: "Maximise conversion value (tROAS)", target: roas(2.2), cpm: 300, ctr: 0.02, cvr: 0.04, aov: 640, sig: { lostIsBudget: 5, brandSharePct: 51 } },
  { id: "kir-traffic", client: "kiraana", name: "Traffic | Recipe Content", platform: "meta", channel: "Traffic", objective: "traffic", budget: 10000, bid: "Link clicks", cpm: 90, ctr: 0.022, cvr: 0, aov: 0, sig: { frequency7d: 2.1, lpvRate: 0.62, pageSpeedSec: 4.8, activeCreatives: 4, creativeAgeDays: 25 } },

  // UrbanNest Realty
  { id: "urb-search", client: "urbannest", name: "Search | 2-3 BHK Projects", platform: "google", channel: "Search", objective: "leads", budget: 35000, bid: "Maximise conversions (tCPA)", target: cpa(1500), status: "Limited by budget", util: 1, cpm: 3300, ctr: 0.06, cvr: 0.045, aov: 0, sig: { lostIsBudget: 28, lostIsRank: 12, qualityScore: 7, wastedSearchPct: 9 } },
  { id: "urb-comp", client: "urbannest", name: "Search | Competitor Projects", platform: "google", channel: "Search", objective: "leads", budget: 12000, bid: "Maximise conversions (tCPA)", target: cpa(2200), cpm: 2400, ctr: 0.03, cvr: 0.02, aov: 0, sig: { lostIsBudget: 2, lostIsRank: 46, qualityScore: 4, wastedSearchPct: 13 },
    lowKeywords: [["skyline heights price list", "Phrase", 3, 0.22, 0], ["apex towers 3 bhk", "Phrase", 4, 0.2, 2], ["greenview residency reviews", "Broad", 4, 0.18, 1], ["metro square possession date", "Broad", 2, 0.12, 0], ["lakefront villas brochure", "Exact", 5, 0.1, 3]] },
  { id: "urb-forms", client: "urbannest", name: "Lead Forms | Broad 25-45", platform: "meta", channel: "Instant forms", objective: "leads", budget: 30000, bid: "Highest volume", target: cpa(450), cpm: 260, ctr: 0.011, cvr: 0.06, aov: 0, sig: { frequency7d: 2.6, adSets: 2, weeklyConvPerAdSet: 260, activeCreatives: 5, creativeAgeDays: 28, audienceOverlapPct: 10, qualifiedLeadRate: 14 } },
  { id: "urb-lal", client: "urbannest", name: "Lead Forms | Lookalike + Interest", platform: "meta", channel: "Instant forms", objective: "leads", budget: 18000, bid: "Highest volume", target: cpa(450), status: "Learning limited", cpm: 300, ctr: 0.01, cvr: 0.055, aov: 0, sig: { frequency7d: 2.2, adSets: 7, weeklyConvPerAdSet: 21, activeCreatives: 4, creativeAgeDays: 31, audienceOverlapPct: 41, qualifiedLeadRate: 31 },
    adSets: [["LAL 1% | Site visitors", 34, 0.2], ["LAL 3% | Past leads", 27, 0.18], ["Interest | Real estate investing", 22, 0.15], ["Interest | Home loans", 19, 0.14], ["Interest | Luxury lifestyle", 17, 0.12], ["LAL 5% | Buyers", 15, 0.11], ["Interest | Interior design", 13, 0.1]] },
  { id: "urb-dg", client: "urbannest", name: "Demand Gen | Project Walkthroughs", platform: "google", channel: "Demand Gen", objective: "traffic", budget: 6000, bid: "Maximise clicks", cpm: 180, ctr: 0.012, cvr: 0, aov: 0, sig: { lpvRate: 0.58, pageSpeedSec: 5.4, hookRate: 27 } },

  // TrailMate Outdoors
  { id: "trl-pmax", client: "trailmate", name: "PMax | Full Catalogue", platform: "google", channel: "Performance Max", objective: "sales", budget: 20000, bid: "Maximise conversion value (tROAS)", target: roas(5), status: "Limited by target", util: 0.61, cpm: 450, ctr: 0.018, cvr: 0.034, aov: 3200, sig: { lostIsBudget: 0, brandSharePct: 18 } },
  { id: "trl-asc", client: "trailmate", name: "Advantage+ | Winter Collection", platform: "meta", channel: "Advantage+ Shopping", objective: "sales", budget: 16000, bid: "Highest value", target: roas(3), cpm: 230, ctr: 0.013, cvr: 0.015, aov: 3400, sig: { frequency7d: 2.4, adSets: 1, weeklyConvPerAdSet: 95, activeCreatives: 2, creativeAgeDays: 44, audienceOverlapPct: 6 },
    ads: [["Video | Winter trek reel", "Video", 0.63, 1.1, 44], ["Carousel | Jackets", "Carousel", 0.37, 0.85, 70]] },
  { id: "trl-int", client: "trailmate", name: "Prospecting | Interest Stacks", platform: "meta", channel: "Sales (manual)", objective: "sales", budget: 9000, bid: "Highest volume", target: roas(3), status: "Learning limited", cpm: 280, ctr: 0.009, cvr: 0.011, aov: 3300, sig: { frequency7d: 1.9, adSets: 6, weeklyConvPerAdSet: 4, activeCreatives: 4, creativeAgeDays: 38, audienceOverlapPct: 27 },
    adSets: [["Interest | Trekking", 7, 0.22], ["Interest | Camping", 5, 0.2], ["Interest | Adventure travel", 4, 0.18], ["Interest | Outdoor gear shoppers", 3, 0.15], ["Interest | Mountaineering", 3, 0.13], ["Interest | Road trips", 2, 0.12]] },
  { id: "trl-yt", client: "trailmate", name: "YouTube | Brand Film", platform: "google", channel: "Video reach", objective: "awareness", budget: 4000, bid: "Target CPM", cpm: 110, ctr: 0.003, cvr: 0, aov: 0, sig: { frequency7d: 1.1, hookRate: 31 } },

  // FitFuel Nutrition
  { id: "fit-asc", client: "fitfuel", name: "Advantage+ | Whey Bestsellers", platform: "meta", channel: "Advantage+ Shopping", objective: "sales", budget: 14000, bid: "Highest value", target: roas(3), util: 1, cpm: 190, ctr: 0.017, cvr: 0.028, aov: 1600, sig: { frequency7d: 1.8, adSets: 1, weeklyConvPerAdSet: 240, activeCreatives: 7, creativeAgeDays: 16, audienceOverlapPct: 5 } },
  { id: "fit-dpa", client: "fitfuel", name: "Catalogue | Retargeting", platform: "meta", channel: "Catalogue sales", objective: "sales", budget: 5000, bid: "Highest value", target: roas(5), cpm: 330, ctr: 0.024, cvr: 0.05, aov: 1700, sig: { frequency7d: 4.6, adSets: 1, weeklyConvPerAdSet: 125, activeCreatives: 5, creativeAgeDays: 22, audienceOverlapPct: 9 } },
  { id: "fit-shop", client: "fitfuel", name: "Shopping | Standard", platform: "google", channel: "Shopping", objective: "sales", budget: 9000, bid: "Target ROAS", target: roas(3.5), cpm: 420, ctr: 0.03, cvr: 0.022, aov: 1650, sig: { lostIsBudget: 4, lostIsRank: 31, wastedSearchPct: 19 },
    wasteTerms: ["whey protein side effects", "homemade protein powder recipe", "protein powder free sample", "how much protein per day", "creatine vs whey which is better", "proflex order tracking", "gym near me"] },
  { id: "fit-brand", client: "fitfuel", name: "Search | Brand", platform: "google", channel: "Search", objective: "sales", budget: 2500, bid: "Target impression share", target: roas(10), cpm: 2000, ctr: 0.25, cvr: 0.1, aov: 1600, breakTracking: 4, sig: { lostIsBudget: 2, lostIsRank: 5, qualityScore: 9, wastedSearchPct: 3 } },

  // Bloom Dental Clinics
  { id: "blm-search", client: "bloom", name: "Search | Dentist Near Me", platform: "google", channel: "Search", objective: "leads", budget: 4500, bid: "Maximise conversions (tCPA)", target: cpa(600), status: "Limited by budget", util: 1, cpm: 3600, ctr: 0.08, cvr: 0.09, aov: 0, sig: { lostIsBudget: 34, lostIsRank: 9, qualityScore: 8, wastedSearchPct: 8 } },
  { id: "blm-meta", client: "bloom", name: "Leads | Teeth Whitening Offer", platform: "meta", channel: "Instant forms", objective: "leads", budget: 2500, bid: "Highest volume", target: cpa(500), cpm: 240, ctr: 0.0095, cvr: 0.05, aov: 0, drift: { ctr: -0.34 }, sig: { frequency7d: 4.1, adSets: 1, weeklyConvPerAdSet: 30, activeCreatives: 1, creativeAgeDays: 74, audienceOverlapPct: 0, qualifiedLeadRate: 38 },
    ads: [["Static | ₹999 whitening offer", "Image", 1, 1, 74]] },
  { id: "blm-pmax", client: "bloom", name: "PMax | Local Clinics", platform: "google", channel: "Performance Max", objective: "leads", budget: 1500, bid: "Maximise conversions (tCPA)", target: cpa(400), status: "Limited by target", util: 0.52, cpm: 500, ctr: 0.02, cvr: 0.055, aov: 0, sig: { lostIsBudget: 0, brandSharePct: 12 } },
];

function seeded(seed: string) {
  let h = 1779033703;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addDays(iso: string, n: number) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const WEEKDAY = [1.08, 0.97, 0.96, 0.98, 1.0, 1.02, 1.1]; // Sun..Sat

function buildDaily(s: Spec): DayMetrics[] {
  const rand = seeded(s.id);
  const noise = (spread: number) => 1 + (rand() - 0.5) * 2 * spread;
  const out: DayMetrics[] = [];
  for (let i = 0; i < HISTORY_DAYS; i++) {
    const date = addDays(DATA_END, i - (HISTORY_DAYS - 1));
    const dow = new Date(date + "T00:00:00Z").getUTCDay();
    const ramp = Math.min(1, Math.max(0, (i - (HISTORY_DAYS - 22)) / 21));
    const f = (d?: number) => 1 + (d ?? 0) * ramp;

    const spend = s.budget * (s.util ?? 0.97) * noise(0.05) * (0.9 + 0.1 * WEEKDAY[dow]);
    const impressions = (spend / (s.cpm * f(s.drift?.cpm))) * 1000;
    const clicks = impressions * s.ctr * f(s.drift?.ctr) * noise(0.07);
    const tracked = s.breakTracking && i >= HISTORY_DAYS - s.breakTracking ? 0 : 1;
    const conversions = clicks * s.cvr * f(s.drift?.cvr) * WEEKDAY[dow] * noise(0.14) * tracked;
    const revenue = conversions * s.aov * noise(0.08);
    out.push({
      date,
      spend: Math.round(spend),
      impressions: Math.round(impressions),
      clicks: Math.round(clicks),
      conversions: Math.round(conversions * 10) / 10,
      revenue: Math.round(revenue),
    });
  }
  return out;
}

/** Named search terms, keywords, ads and ad sets, scaled to the campaign's actual spend. */
function buildEntities(s: Spec, daily: DayMetrics[]): Entities | undefined {
  const last30 = daily.slice(-30);
  const spend = last30.reduce((a, d) => a + d.spend, 0);
  const clicks = last30.reduce((a, d) => a + d.clicks, 0);
  const impressions = last30.reduce((a, d) => a + d.impressions, 0);
  const e: Entities = {};

  if (s.wasteTerms) {
    // The named terms carry about 70% of the wasted spend; the rest is long tail.
    const wasted = spend * ((s.sig.wastedSearchPct ?? 0) / 100) * 0.7;
    const weights = s.wasteTerms.map((_, i) => 1 / (i + 1.5));
    const total = weights.reduce((a, b) => a + b, 0);
    e.searchTerms = s.wasteTerms.map((term, i) => {
      const cost = Math.round((wasted * weights[i]) / total);
      return { term, cost, clicks: Math.round(cost / (spend / clicks)), conversions: 0 };
    });
  }
  if (s.lowKeywords) {
    e.keywords = s.lowKeywords.map(([text, match, qualityScore, share, conversions]) => ({ text, match, qualityScore, cost: Math.round(spend * share), conversions }));
  }
  if (s.ads) {
    const ctr = clicks / impressions;
    e.ads = s.ads.map(([name, format, share, rel, ageDays, hookRate]) => ({ name, format, spend: Math.round(spend * share), ctr: ctr * rel, ageDays, hookRate }));
  }
  if (s.adSets) {
    e.adSets = s.adSets.map(([name, weeklyResults, share]) => ({ name, weeklyResults, dailyBudget: Math.round((s.budget * share) / 100) * 100 }));
  }
  return Object.keys(e).length ? e : undefined;
}


type Idea = [string, number, number, number]; // text, monthly searches, low bid, high bid
const ideas = (list: Idea[]) => list.map(([text, searches, bidLow, bidHigh]) => ({ text, searches, competition: "High" as const, bidLow, bidHigh }));
const kw = (adGroup: string, text: string, cost: number, conversions: number, impressions: number) =>
  ({ text, match: "Phrase", adGroup, qualityScore: 7, expectedCtr: "average" as const, adRelevance: "above" as const, landingPage: "average" as const, cost, clicks: Math.round(cost / 32), impressions, conversions });

/** Keyword research, audiences and asset group signals for the Bloom Dental sample, so research-led recommendations show on sample data. */
const SAMPLE_EXTRA: Record<string, Entities> = {
  "blm-search": {
    keywordStats: [
      kw("Dentist", "dentist near me", 52000, 61, 38000),
      kw("Dentist", "dental clinic near me", 31000, 34, 24000),
      kw("Dentist", "best dentist in bangalore", 9000, 8, 4100),
      kw("Root canal", "root canal treatment", 21000, 19, 9800),
      kw("Root canal", "root canal cost", 6000, 4, 3900),
      kw("Dentist", "bloom dental clinic", 4000, 9, 1200),
    ],
    keywordIdeas: ideas([
      ["dentist near me", 90500, 18, 64], ["dental clinic near me", 74000, 16, 58], ["clove dental", 40500, 4, 12],
      ["braces", 27100, 14, 49], ["braces cost", 14800, 12, 44], ["invisible braces", 8100, 20, 71], ["clear aligners", 9900, 25, 88],
      ["root canal treatment", 22200, 15, 52], ["root canal treatment cost", 9900, 14, 47],
      ["teeth whitening", 18100, 11, 38], ["teeth whitening cost", 6600, 10, 35], ["teeth whitening near me", 4400, 12, 40],
      ["dental implants", 14800, 28, 96], ["dental implant cost", 12100, 26, 90], ["dental implants near me", 3600, 30, 99],
      ["wisdom tooth removal", 8100, 13, 45], ["tooth extraction", 6600, 9, 31], ["wisdom tooth extraction cost", 2900, 12, 40],
      ["clove dental near me", 9900, 3, 10], ["clove dental clinic", 5400, 3, 11],
      ["best dentist in bangalore", 2400, 22, 70], ["dental jobs", 1000, 2, 6],
    ]),
    audiences: [],
  },
  "blm-pmax": {
    assetGroups: [
      { name: "All treatments", strength: "GOOD", cost: 32000, conversions: 41, value: 0, audienceSignals: 0, searchThemes: 0 },
    ],
  },
};

export const campaigns: Campaign[] = specs.map((s) => {
  const daily = buildDaily(s);
  return {
  id: s.id,
  clientId: s.client,
  name: s.name,
  platform: s.platform,
  channel: s.channel,
  objective: s.objective,
  status: s.status ?? "Active",
  dailyBudget: s.budget,
  bidStrategy: s.bid,
  target: s.target,
  daily,
  // Search impression share follows from what is lost to budget and rank.
  signals:
    s.channel === "Search" && s.sig.lostIsBudget !== undefined && s.sig.lostIsRank !== undefined
      ? (() => {
          const is = Math.max(5, 100 - s.sig.lostIsBudget - s.sig.lostIsRank);
          return { ...s.sig, impressionShare: is, topImpressionShare: Math.round(is * 0.72), absTopImpressionShare: Math.round(is * 0.38) };
        })()
      : s.sig,
  entities: SAMPLE_EXTRA[s.id] ? { ...buildEntities(s, daily), ...SAMPLE_EXTRA[s.id] } : buildEntities(s, daily),
  };
});

/** Everything the app renders. Either this sample set or accounts synced from the ad platforms. */
export interface Dataset {
  source: "sample" | "live";
  clients: Client[];
  campaigns: Campaign[];
  /** ISO timestamp of the last sync, for live data. */
  syncedAt?: string;
}

export const sampleDataset: Dataset = { source: "sample", clients, campaigns };
