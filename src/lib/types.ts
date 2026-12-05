export type Platform = "google" | "meta";
export type Objective = "sales" | "leads" | "traffic" | "awareness";
export type Tier = "Enterprise" | "Mid-market" | "Small business";

export interface Client {
  id: string;
  name: string;
  industry: string;
  tier: Tier;
  monthlyBudget: number;
  /** The one number this client's business is judged on. */
  northStar: Objective;
  /** Google: audiences the account owns and in-market segments that fit what it sells. Present once a sync has read them. */
  audiences?: AccountAudiences;
}

/** A first-party audience list in the Google Ads account. */
export interface UserList {
  name: string;
  kind: "Customer list" | "Website and app visitors" | "Combined" | "Lookalike" | "Other";
  /** Approximate members usable on Search and on Display/YouTube; absent when Google does not report it. */
  searchSize?: number;
  displaySize?: number;
}

export interface AccountAudiences {
  lists: UserList[];
  /** In-market segments whose topic matches the account's keywords and research, best match first. */
  inMarket: string[];
}

/** One keyword idea from Google Keyword Planner. */
export interface KeywordIdea {
  text: string;
  /** Average monthly searches over the last 12 months in the campaign's locations. */
  searches: number;
  competition?: "Low" | "Medium" | "High";
  /** Top-of-page bid range, in account currency. */
  bidLow?: number;
  bidHigh?: number;
}

/** An audience a campaign or its ad groups use, with 30-day results. */
export interface AudienceUse {
  name: string;
  kind: "First-party" | "Interest" | "Custom segment" | "Combined" | "Other";
  cost: number;
  clicks: number;
  conversions: number;
}

/** One ad group in a proposed campaign structure. */
export interface ProposedGroup {
  name: string;
  /** keep: already covered · expand: covered but missing searched keywords · new: not covered · brand: belongs in its own campaign. */
  status: "keep" | "expand" | "new" | "brand";
  /** Monthly searches across this group's keywords. */
  searches: number;
  /** Suggested top-of-page bid range, e.g. "₹12–₹45". */
  bid?: string;
  /** Existing ad groups whose keywords fall in this group. */
  from: string[];
  /** Keywords the account already has here. */
  existing: string[];
  /** Researched keywords to add, most searched first. */
  add: string[];
}

export interface DayMetrics {
  date: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
}

/**
 * Diagnostic signals that sit outside the daily metric stream. With live
 * accounts these come from the Google Ads API (impression share, quality
 * score, search terms) and the Meta Marketing API (frequency, learning
 * phase, creative and audience reports).
 */
export interface Signals {
  // Google
  lostIsBudget?: number; // % of eligible impressions lost to budget
  lostIsRank?: number; // % lost to ad rank
  impressionShare?: number; // % of eligible Search/Shopping impressions won (30 days)
  topImpressionShare?: number; // % of eligible impressions shown above the organic results
  absTopImpressionShare?: number; // % of eligible impressions shown in position 1
  qualityScore?: number; // spend-weighted, 1-10
  wastedSearchPct?: number; // % of spend on search terms with zero conversions
  brandSharePct?: number; // % of PMax conversions from brand queries
  viewRate?: number; // Video: % of impressions that became views
  // Meta
  frequency7d?: number;
  adSets?: number;
  weeklyConvPerAdSet?: number;
  audienceOverlapPct?: number;
  activeCreatives?: number;
  creativeAgeDays?: number;
  qualifiedLeadRate?: number; // % of leads the sales team accepts
  // Either
  hookRate?: number; // % of impressions that watch 3s+ / view rate
  lpvRate?: number; // landing page views per click
  pageSpeedSec?: number;
}

/**
 * The individual things inside a campaign that a recommendation can point at
 * by name. Only what the rules need is kept, not full reports.
 */
export interface Entities {
  searchTerms?: { term: string; cost: number; clicks: number; conversions: number }[];
  keywords?: { text: string; match: string; qualityScore: number; cost: number; conversions: number; resource?: string }[];
  ads?: { name: string; format: string; spend: number; ctr: number; ageDays: number; hookRate?: number }[];
  adSets?: { name: string; weeklyResults: number; dailyBudget: number }[];
  /** Google: every keyword that spent in 30 days, with its ad group and quality score parts. */
  keywordStats?: KeywordStat[];
  /** Google: enabled responsive search ads with 30-day results. */
  rsas?: SearchAd[];
  /** Google Performance Max: enabled asset groups with ad strength, audience signals and 30-day results. */
  assetGroups?: { name: string; strength?: string; cost: number; conversions: number; value: number; audienceSignals?: number; searchThemes?: number }[];
  /** Google Search: Keyword Planner ideas seeded from this campaign's keywords and landing page. */
  keywordIdeas?: KeywordIdea[];
  /** Google: audiences targeted or observed by this campaign or its ad groups. */
  audiences?: AudienceUse[];
  /** Google Search: other advertisers in the same auctions (only when Google returns auction insights). */
  competitors?: { domain: string; impressionShare: number; overlapRate: number; outrankingShare: number; positionAboveRate: number; topRate: number; absTopRate: number }[];
  /** Google Display, Video and Demand Gen: where ads showed, costliest first. */
  placements?: { name: string; type: string; cost: number; clicks: number; impressions: number; conversions: number }[];
}

/** Google's rating of one quality score component. */
export type QsPart = "below" | "average" | "above";

export interface KeywordStat {
  text: string;
  match: string;
  adGroup: string;
  qualityScore?: number;
  expectedCtr?: QsPart;
  adRelevance?: QsPart;
  landingPage?: QsPart;
  cost: number;
  clicks: number;
  impressions: number;
  conversions: number;
}

export interface SearchAd {
  adGroup: string;
  headlines: string[];
  strength?: string; // POOR, AVERAGE, GOOD, EXCELLENT
  finalUrl?: string;
  impressions: number;
  clicks: number;
  cost: number;
  conversions: number;
}

export interface Campaign {
  id: string;
  clientId: string;
  name: string;
  platform: Platform;
  channel: string;
  objective: Objective;
  status: "Active" | "Paused" | "Learning limited" | "Limited by budget" | "Limited by target";
  dailyBudget: number;
  bidStrategy: string;
  target?: { kind: "roas" | "cpa"; value: number };
  daily: DayMetrics[];
  signals: Signals;
  entities?: Entities;
  /** Where this campaign lives in Google Ads. Set only for synced campaigns; it is what makes changes applicable from the app. */
  google?: {
    /** The app user whose Google login gives access to this account. */
    ownerId: string;
    customerId: string;
    loginCustomerId: string;
    campaign: string; // resource name
    budget?: string; // resource name; absent when the budget is shared across campaigns
    /** Which campaign field holds the bid target, e.g. "maximize_conversion_value.target_roas". Absent for portfolio strategies. */
    targetField?: string;
  };
}

export type Severity = "critical" | "high" | "medium" | "opportunity";
export type Category =
  | "Tracking"
  | "Budget"
  | "Bidding"
  | "Creative"
  | "Audience"
  | "Structure"
  | "Keywords"
  | "Landing page";

/**
 * A change the app can push to the ad platform itself. Carries only the
 * intent; the server looks up the real resource from the synced campaign.
 */
export type ChangeOp =
  | { type: "budget"; campaignId: string; amount: number }
  | { type: "target"; campaignId: string; kind: "roas" | "cpa"; value: number }
  | { type: "negative"; campaignId: string; text: string }
  | { type: "pauseKeyword"; campaignId: string; resource: string };

/** One concrete edit to make in the ad platform. */
export interface Change {
  /** Verb: "Raise", "Add negative", "Pause", "Merge into"… */
  action: string;
  /** The setting or named item being changed. */
  item: string;
  from?: string;
  to?: string;
  /** The number that justifies this specific change. */
  note?: string;
  /** Present when this change can be applied from the app rather than by hand. */
  op?: ChangeOp;
}

export interface Recommendation {
  id: string;
  clientId: string;
  campaignId?: string;
  platform?: Platform;
  objective?: Objective;
  /** The campaign type it belongs to, e.g. "Search", "Performance Max". */
  channel?: string;
  category: Category;
  severity: Severity;
  title: string;
  /** What the data shows. */
  diagnosis: string;
  /** Why a senior marketer would care. */
  why: string;
  /** The exact edits: which item, from what, to what. */
  changes: Change[];
  /** How to carry them out, in order. */
  actions: string[];
  /** What to watch after the change, so it is judged fairly. */
  watch: string;
  impact: string;
  /** Rough monthly rupee value, used only for ranking. */
  impactValue: number;
  confidence: "High" | "Medium" | "Low";
  effort: string;
  evidence: { label: string; value: string }[];
  /** A proposed campaign structure, for structure recommendations built from keyword research. */
  structure?: ProposedGroup[];
}
