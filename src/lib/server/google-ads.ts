import { HISTORY_DAYS, type Dataset } from "../data";
import { canApply } from "../apply";
import { brandTokens, isBrandTerm } from "../brand";
import { buildRecommendations } from "../recommendations";
import { matchSegments, topicVocabulary } from "../research";
import type { AudienceUse, Campaign, Change, ChangeOp, Client, DayMetrics, Entities, KeywordIdea, Objective, QsPart, Signals, UserList } from "../types";
import { canSee, getTeam, getUser, getUsers, isOnTeam, roleOf, updateUser, upsertUser, type Viewer } from "./auth";
import { readJson, removeJson, writeJson } from "./storage";

/**
 * Google Ads connector: OAuth sign-in, account discovery under a manager
 * account, and a sync that maps Google Ads API reports onto the app's own
 * Campaign model. Uses the REST interface directly, so there is no SDK to
 * keep in step with API versions.
 */

// Google retires each major version about a year after release, so this is
// configurable. v26 was current when this was written (Dec 2026).
const API_VERSION = process.env.GOOGLE_ADS_API_VERSION ?? "v26";
const API = `https://googleads.googleapis.com/${API_VERSION}`;
const ADS_SCOPE = "https://www.googleapis.com/auth/adwords";
// One consent covers both: who the person is, and access to their Google Ads accounts.
const SCOPE = `openid email profile ${ADS_SCOPE}`;

const syncFile = (userId: string) => `sync-${userId}`;
const CHANGE_LOG = "change-log";

export interface GoogleAccount {
  id: string;
  name: string;
  currency: string;
  /** The manager account to send as login-customer-id, or the account itself. */
  loginCustomerId: string;
}

// --- Configuration -------------------------------------------------------

const ENV = {
  clientId: "GOOGLE_ADS_CLIENT_ID",
  clientSecret: "GOOGLE_ADS_CLIENT_SECRET",
  developerToken: "GOOGLE_ADS_DEVELOPER_TOKEN",
} as const;

export function missingEnv(): string[] {
  return Object.values(ENV).filter((name) => !process.env[name]);
}

function config() {
  const missing = missingEnv();
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(", ")}`);
  return {
    clientId: process.env[ENV.clientId]!,
    clientSecret: process.env[ENV.clientSecret]!,
    developerToken: process.env[ENV.developerToken]!,
    loginCustomerId: process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replace(/-/g, ""),
  };
}

export function redirectUri() {
  return `${process.env.APP_URL ?? "http://localhost:3000"}/api/google/callback`;
}

// --- OAuth ---------------------------------------------------------------

/** `team`: sign in only, for staff. No Google Ads access is requested. */
export function authUrl(state: string, team = false) {
  const params = new URLSearchParams({
    client_id: config().clientId,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: team ? "openid email profile" : SCOPE,
    access_type: "offline", // ask for a refresh token
    prompt: "consent", // Google only returns one when consent is shown
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

async function tokenRequest(body: Record<string, string>) {
  const { clientId, clientSecret } = config();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...body }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Google sign-in failed: ${json.error_description ?? json.error ?? res.status}`);
  return json as { access_token: string; refresh_token?: string; scope?: string };
}

/** True once the platform's own Google credentials are set; until then the app runs as an open demo. */
export const authEnabled = () => missingEnv().length === 0;

/**
 * Finish sign-in: swap the one-time code for tokens, read who signed in, and
 * create or update their user record. Returns the user to start a session for.
 */
export async function completeSignIn(code: string, team = false) {
  const token = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri() });
  if (team) {
    // Staff sign-in: identity only, and only for people an admin has added.
    const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${token.access_token}` } });
    const profile = (await res.json().catch(() => ({}))) as { email?: string; name?: string };
    if (!res.ok || !profile.email) throw new Error("Could not read your Google profile.");
    if (!(await isOnTeam(profile.email))) throw new Error(`${profile.email} is not on the team. Ask an admin to add you in the Admin panel.`);
    return upsertUser({ email: profile.email, name: profile.name });
  }
  if (!token.scope?.includes(ADS_SCOPE)) {
    throw new Error("Google Ads access was not granted. Sign in again and tick the Google Ads permission.");
  }
  const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${token.access_token}` } });
  const profile = (await res.json().catch(() => ({}))) as { email?: string; name?: string };
  if (!res.ok || !profile.email) throw new Error("Could not read your Google profile.");
  const user = await upsertUser({ email: profile.email, name: profile.name, refreshToken: token.refresh_token });
  if (!user.refreshToken) {
    throw new Error("Google did not return long-term access. Remove this app under your Google account's third-party access, then sign in again.");
  }
  return user;
}

/** Forget this person's Google access and the data pulled with it. Does not revoke the grant at Google. */
export async function disconnect(userId: string) {
  await removeJson(syncFile(userId));
  await updateUser(userId, { refreshToken: undefined, lastSyncedAt: undefined });
}

async function accessToken(userId: string) {
  const user = await getUser(userId);
  if (!user?.refreshToken) throw new Error("This Google account is no longer connected. The account owner needs to sign in again.");
  return (await tokenRequest({ grant_type: "refresh_token", refresh_token: user.refreshToken })).access_token;
}

// --- API calls -----------------------------------------------------------

type Row = Record<string, Record<string, unknown> | undefined>;

async function apiError(res: Response) {
  const text = await res.text();
  try {
    const body = JSON.parse(text);
    const first = Array.isArray(body) ? body[0] : body;
    const detail = first?.error?.details?.[0]?.errors?.[0]?.message;
    return new Error(detail ?? first?.error?.message ?? `Google Ads API error ${res.status}`);
  } catch {
    return new Error(`Google Ads API error ${res.status}`);
  }
}

function headers(token: string, loginCustomerId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    "developer-token": config().developerToken,
    "Content-Type": "application/json",
    ...(loginCustomerId ? { "login-customer-id": loginCustomerId } : {}),
  };
}

/** Run a GAQL query and return every row. */
async function query(token: string, customerId: string, loginCustomerId: string, gaql: string): Promise<Row[]> {
  const res = await fetch(`${API}/customers/${customerId}/googleAds:searchStream`, {
    method: "POST",
    headers: headers(token, loginCustomerId),
    body: JSON.stringify({ query: gaql }),
  });
  if (!res.ok) throw await apiError(res);
  const chunks = (await res.json()) as { results?: Row[] }[];
  return chunks.flatMap((c) => c.results ?? []);
}

/** Every non-manager account the signed-in user can reach, directly or through a manager account. */
export async function listAccounts(userId: string): Promise<{ accounts: GoogleAccount[]; warnings: string[] }> {
  const token = await accessToken(userId);
  let roots: string[];
  const configured = config().loginCustomerId;
  if (configured) {
    roots = [configured];
  } else {
    const res = await fetch(`${API}/customers:listAccessibleCustomers`, { headers: headers(token) });
    if (!res.ok) throw await apiError(res);
    const json = (await res.json()) as { resourceNames?: string[] };
    roots = (json.resourceNames ?? []).map((r) => r.split("/")[1]);
  }

  const found = new Map<string, GoogleAccount>();
  const warnings: string[] = [];
  for (const root of roots) {
    try {
      const rows = await query(
        token,
        root,
        root,
        `SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager,
                customer_client.currency_code
         FROM customer_client
         WHERE customer_client.level <= 1 AND customer_client.status = 'ENABLED'`,
      );
      for (const row of rows) {
        const c = row.customerClient ?? {};
        if (c.manager) continue;
        const id = String(c.id);
        if (!found.has(id)) {
          found.set(id, {
            id,
            name: (c.descriptiveName as string) || `Account ${id}`,
            currency: (c.currencyCode as string) ?? "",
            loginCustomerId: root,
          });
        }
      }
    } catch (e) {
      warnings.push(`Account ${root}: ${(e as Error).message}`);
    }
  }
  return { accounts: [...found.values()].sort((a, b) => a.name.localeCompare(b.name)), warnings };
}

// --- Mapping reports onto the app's model --------------------------------

const CHANNEL: Record<string, string> = {
  SEARCH: "Search",
  PERFORMANCE_MAX: "Performance Max",
  SHOPPING: "Shopping",
  DISPLAY: "Display",
  VIDEO: "Video",
  DEMAND_GEN: "Demand Gen",
  MULTI_CHANNEL: "App",
  LOCAL: "Local",
  SMART: "Smart",
};

const num = (v: unknown) => (v === undefined || v === null ? 0 : Number(v));
const micros = (v: unknown) => num(v) / 1_000_000;
const title = (s: string) => s.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

function isoDaysAgo(n: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

function bidStrategy(type: string, hasTarget: boolean) {
  switch (type) {
    case "MAXIMIZE_CONVERSION_VALUE": return hasTarget ? "Maximise conversion value (tROAS)" : "Maximise conversion value";
    case "MAXIMIZE_CONVERSIONS": return hasTarget ? "Maximise conversions (tCPA)" : "Maximise conversions";
    case "TARGET_ROAS": return "Target ROAS";
    case "TARGET_CPA": return "Target CPA";
    case "TARGET_IMPRESSION_SHARE": return "Target impression share";
    case "TARGET_SPEND": return "Maximise clicks";
    case "MANUAL_CPC": return "Manual CPC";
    case "TARGET_CPM": return "Target CPM";
    default: return title(type || "Unknown");
  }
}

/**
 * Google Ads has no "objective" field that maps cleanly to how marketers
 * think, so it is inferred from how the campaign is bought and what it
 * produces. Worth making editable per campaign later.
 */
function inferObjective(channel: string, bidType: string, target: Campaign["target"], conv: number, value: number, name: string): Objective {
  if (bidType === "TARGET_CPM" || bidType === "MANUAL_CPM" || bidType === "MANUAL_CPV") return "awareness";
  if (target?.kind === "roas" || bidType === "MAXIMIZE_CONVERSION_VALUE" || bidType === "TARGET_ROAS" || (value > 0 && conv > 0 && value / conv > 1.5)) return "sales";
  if (/\b(sales?|purchase|shop|ecom|catalog(ue)?)\b/i.test(name)) return "sales";
  // Bidding for conversions, having converted in the 90-day window, or being named for leads or calls all mean leads,
  // even when the campaign is paused and has nothing in the last 30 days.
  if (target?.kind === "cpa" || bidType === "MAXIMIZE_CONVERSIONS" || bidType === "TARGET_CPA" || conv > 0) return "leads";
  if (/\b(leads?|calls?|enquir(y|ies)|inquir(y|ies)|appointments?|bookings?|forms?)\b/i.test(name)) return "leads";
  if (channel === "PERFORMANCE_MAX") return "leads";
  if (channel === "VIDEO") return "awareness";
  return "traffic";
}

export interface Reports {
  /** One row per campaign per day. */
  daily: Row[];
  /** One row per campaign: impression share over the last 30 days. */
  impressionShare: Row[];
  /** Search terms over the last 30 days. */
  searchTerms: Row[];
  /** Keywords with quality score over the last 30 days. */
  keywords: Row[];
  /** Enabled responsive search ads over the last 30 days. */
  ads: Row[];
  /** Performance Max asset groups over the last 30 days. */
  assetGroups?: Row[];
  /** Display / Video / Demand Gen placements over the last 30 days. */
  placements?: Row[];
  /** Video campaigns: views and impressions over the last 30 days. */
  video?: Row[];
  /** Search auction insights by competitor domain, when Google returns them. */
  auction?: Row[];
  /** First-party audience lists in the account. */
  userLists?: Row[];
  /** Audiences attached to campaigns and ad groups (criteria rows, any level). */
  audienceCriteria?: Row[];
  /** 30-day results per audience, from the campaign and ad group audience views. */
  audiencePerf?: Row[];
  /** Performance Max audience signals and search themes per asset group. */
  assetGroupSignals?: Row[];
  /** Names of Google's in-market segments. */
  inMarket?: string[];
  /** Keyword Planner ideas per Search campaign id. */
  keywordIdeas?: Record<string, KeywordIdea[]>;
}

const LIST_KIND: Record<string, UserList["kind"]> = {
  CRM_BASED: "Customer list",
  RULE_BASED: "Website and app visitors",
  REMARKETING: "Website and app visitors",
  LOGICAL: "Combined",
  LOOKALIKE: "Lookalike",
  SIMILAR: "Lookalike",
};

function userLists(rows: Row[]): UserList[] {
  return rows
    .map((row) => {
      const u = (row.userList ?? {}) as Record<string, unknown>;
      return {
        name: String(u.name ?? ""),
        kind: LIST_KIND[String(u.type)] ?? "Other",
        searchSize: num(u.sizeForSearch) || undefined,
        displaySize: num(u.sizeForDisplay) || undefined,
      };
    })
    // Google's own auto-built list cannot be added as an audience.
    .filter((l) => l.name && !/optimi[sz]ed list/i.test(l.name))
    .sort((a, b) => (b.displaySize ?? b.searchSize ?? 0) - (a.displaySize ?? a.searchSize ?? 0))
    .slice(0, 40);
}

/** Pure mapping from raw API rows to the app's model. Kept separate from the network calls so it can be tested. */
export function mapAccount(account: GoogleAccount, reports: Reports, lastDay: string, ownerId = ""): { client: Client; campaigns: Campaign[] } {
  const clientId = `g-${account.id}`;
  const dates: string[] = [];
  const end = new Date(lastDay + "T00:00:00Z");
  for (let i = HISTORY_DAYS - 1; i >= 0; i--) {
    const d = new Date(end);
    d.setUTCDate(d.getUTCDate() - i);
    dates.push(d.toISOString().slice(0, 10));
  }
  const index = new Map(dates.map((d, i) => [d, i]));
  const blank = (): DayMetrics[] => dates.map((date) => ({ date, spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0 }));

  const byId = new Map<string, { meta: Row; daily: DayMetrics[] }>();
  for (const row of reports.daily) {
    const id = String(row.campaign?.id);
    if (!byId.has(id)) byId.set(id, { meta: row, daily: blank() });
    const i = index.get(String(row.segments?.date));
    if (i === undefined) continue;
    const m = row.metrics ?? {};
    const day = byId.get(id)!.daily[i];
    day.spend += micros(m.costMicros);
    day.impressions += num(m.impressions);
    day.clicks += num(m.clicks);
    day.conversions += num(m.conversions);
    day.revenue += num(m.conversionsValue);
  }

  const signals = new Map<string, Signals>();
  const sig = (id: string) => signals.get(id) ?? signals.set(id, {}).get(id)!;
  const pctOf = (v: unknown) => (v === undefined ? undefined : Math.round(num(v) * 100));

  for (const row of reports.impressionShare) {
    const s = sig(String(row.campaign?.id));
    s.lostIsBudget = pctOf(row.metrics?.searchBudgetLostImpressionShare);
    s.lostIsRank = pctOf(row.metrics?.searchRankLostImpressionShare);
    s.impressionShare = pctOf(row.metrics?.searchImpressionShare);
    s.topImpressionShare = pctOf(row.metrics?.searchTopImpressionShare);
    s.absTopImpressionShare = pctOf(row.metrics?.searchAbsoluteTopImpressionShare);
  }


  const entities = new Map<string, Entities>();
  const ent = (id: string) => entities.get(id) ?? entities.set(id, {}).get(id)!;

  // Auction insights: Google lists these metrics as not publicly available, so most developer tokens get nothing back.
  for (const row of reports.auction ?? []) {
    const domain = String(row.segments?.auctionInsightDomain ?? "");
    if (!domain) continue;
    const m = row.metrics ?? {};
    const p = (k: string) => Math.round(num(m[k]) * 1000) / 10;
    (ent(String(row.campaign?.id)).competitors ??= []).push({
      domain,
      impressionShare: p("auctionInsightSearchImpressionShare"),
      overlapRate: p("auctionInsightSearchOverlapRate"),
      outrankingShare: p("auctionInsightSearchOutrankingShare"),
      positionAboveRate: p("auctionInsightSearchPositionAboveRate"),
      topRate: p("auctionInsightSearchTopImpressionPercentage"),
      absTopRate: p("auctionInsightSearchAbsoluteTopImpressionPercentage"),
    });
  }
  for (const e of entities.values()) e.competitors = e.competitors?.sort((a, b) => b.impressionShare - a.impressionShare).slice(0, 10);

  // Search terms arrive per ad group; add them up per campaign, then keep the
  // costliest ones that never converted so recommendations can name them.
  const brand = brandTokens(account.name);
  const byTerm = new Map<string, Map<string, { cost: number; clicks: number; conversions: number }>>();
  for (const row of reports.searchTerms) {
    const id = String(row.campaign?.id);
    const term = String(row.searchTermView?.searchTerm ?? "");
    const terms = byTerm.get(id) ?? byTerm.set(id, new Map()).get(id)!;
    const t = terms.get(term) ?? terms.set(term, { cost: 0, clicks: 0, conversions: 0 }).get(term)!;
    t.cost += micros(row.metrics?.costMicros);
    t.clicks += num(row.metrics?.clicks);
    t.conversions += num(row.metrics?.conversions);
  }
  for (const [id, terms] of byTerm) {
    const all = [...terms].map(([term, t]) => ({ term, ...t }));
    const cost = all.reduce((a, t) => a + t.cost, 0);
    // Brand searches with no conversion are not waste: blocking them hands the clicks to competitors.
    const wasted = all.filter((t) => t.conversions === 0 && !isBrandTerm(t.term, brand));
    if (cost > 0) sig(id).wastedSearchPct = Math.round((wasted.reduce((a, t) => a + t.cost, 0) / cost) * 100);
    ent(id).searchTerms = wasted
      .filter((t) => t.term)
      .sort((a, b) => b.cost - a.cost)
      .slice(0, 30)
      .map((t) => ({ ...t, cost: Math.round(t.cost) }));
  }

  // Spend-weighted quality score.
  const quality = new Map<string, { cost: number; weighted: number }>();
  for (const row of reports.keywords) {
    const qs = num((row.adGroupCriterion?.qualityInfo as Record<string, unknown> | undefined)?.qualityScore);
    const cost = micros(row.metrics?.costMicros);
    if (!qs || !cost) continue;
    const id = String(row.campaign?.id);
    const q = quality.get(id) ?? quality.set(id, { cost: 0, weighted: 0 }).get(id)!;
    q.cost += cost;
    q.weighted += qs * cost;
    if (qs <= 5) {
      const kw = (row.adGroupCriterion?.keyword ?? {}) as Record<string, unknown>;
      (ent(id).keywords ??= []).push({
        text: String(kw.text ?? ""),
        match: title(String(kw.matchType ?? "")),
        qualityScore: qs,
        cost: Math.round(cost),
        conversions: Math.round(num(row.metrics?.conversions) * 10) / 10,
        resource: row.adGroupCriterion?.resourceName as string | undefined,
      });
    }
  }
  for (const e of entities.values()) e.keywords = e.keywords?.sort((a, b) => b.cost - a.cost).slice(0, 20);

  // Every keyword with spend, for relevance, ad copy, landing page and structure checks.
  const part = (v: unknown): QsPart | undefined =>
    v === "BELOW_AVERAGE" ? "below" : v === "AVERAGE" ? "average" : v === "ABOVE_AVERAGE" ? "above" : undefined;
  for (const row of reports.keywords) {
    const info = (row.adGroupCriterion?.qualityInfo ?? {}) as Record<string, unknown>;
    const kw = (row.adGroupCriterion?.keyword ?? {}) as Record<string, unknown>;
    const id = String(row.campaign?.id);
    (ent(id).keywordStats ??= []).push({
      text: String(kw.text ?? ""),
      match: title(String(kw.matchType ?? "")),
      adGroup: String(row.adGroup?.name ?? ""),
      qualityScore: num(info.qualityScore) || undefined,
      expectedCtr: part(info.searchPredictedCtr),
      adRelevance: part(info.creativeQualityScore),
      landingPage: part(info.postClickQualityScore),
      cost: Math.round(micros(row.metrics?.costMicros)),
      clicks: num(row.metrics?.clicks),
      impressions: num(row.metrics?.impressions),
      conversions: Math.round(num(row.metrics?.conversions) * 10) / 10,
    });
  }
  for (const e of entities.values()) e.keywordStats = e.keywordStats?.sort((a, b) => b.cost - a.cost).slice(0, 300);

  for (const row of reports.assetGroups ?? []) {
    const id = String(row.campaign?.id);
    (ent(id).assetGroups ??= []).push({
      name: String(row.assetGroup?.name ?? ""),
      strength: (row.assetGroup?.adStrength as string | undefined) || undefined,
      cost: Math.round(micros(row.metrics?.costMicros)),
      conversions: Math.round(num(row.metrics?.conversions) * 10) / 10,
      value: Math.round(num(row.metrics?.conversionsValue)),
    });
  }
  // Performance Max: how many audience signals and search themes each asset group carries.
  const signalCount = new Map<string, { audience: number; themes: number }>();
  for (const row of reports.assetGroupSignals ?? []) {
    const key = `${row.campaign?.id}|${row.assetGroup?.name}`;
    const c = signalCount.get(key) ?? signalCount.set(key, { audience: 0, themes: 0 }).get(key)!;
    const sigRow = (row.assetGroupSignal ?? {}) as Record<string, Record<string, unknown> | undefined>;
    if (sigRow.audience?.audience) c.audience++;
    if (sigRow.searchTheme?.text) c.themes++;
  }
  if (reports.assetGroupSignals) {
    for (const [id, e] of entities) {
      for (const g of e.assetGroups ?? []) {
        const c = signalCount.get(`${id}|${g.name}`);
        g.audienceSignals = c?.audience ?? 0;
        g.searchThemes = c?.themes ?? 0;
      }
    }
  }

  for (const row of reports.placements ?? []) {
    const id = String(row.campaign?.id);
    const list = (ent(id).placements ??= []);
    if (list.length >= 50) continue; // rows arrive costliest first
    list.push({
      name: String(row.detailPlacementView?.displayName || row.detailPlacementView?.targetUrl || row.detailPlacementView?.placement || ""),
      type: title(String(row.detailPlacementView?.placementType ?? "")),
      cost: Math.round(micros(row.metrics?.costMicros)),
      clicks: num(row.metrics?.clicks),
      impressions: num(row.metrics?.impressions),
      conversions: Math.round(num(row.metrics?.conversions) * 10) / 10,
    });
  }
  for (const row of reports.video ?? []) {
    const views = num(row.metrics?.videoTrueviewViews ?? row.metrics?.videoViews);
    const imps = num(row.metrics?.impressions);
    if (imps > 0) sig(String(row.campaign?.id)).viewRate = Math.round((views / imps) * 1000) / 10;
  }

  for (const row of reports.ads) {
    const ad = (row.adGroupAd?.ad ?? {}) as Record<string, unknown>;
    const rsa = (ad.responsiveSearchAd ?? {}) as { headlines?: { text?: string }[] };
    const id = String(row.campaign?.id);
    (ent(id).rsas ??= []).push({
      adGroup: String(row.adGroup?.name ?? ""),
      headlines: (rsa.headlines ?? []).map((h) => String(h.text ?? "")).filter(Boolean),
      strength: (row.adGroupAd?.adStrength as string | undefined) || undefined,
      finalUrl: (ad.finalUrls as string[] | undefined)?.[0],
      impressions: num(row.metrics?.impressions),
      clicks: num(row.metrics?.clicks),
      cost: Math.round(micros(row.metrics?.costMicros)),
      conversions: Math.round(num(row.metrics?.conversions) * 10) / 10,
    });
  }
  for (const [id, q] of quality) sig(id).qualityScore = Math.round((q.weighted / q.cost) * 10) / 10;

  for (const [id, ideas] of Object.entries(reports.keywordIdeas ?? {})) ent(id).keywordIdeas = ideas;

  // Audiences each campaign uses, at campaign or ad group level, joined to their 30-day results by name.
  if (reports.audienceCriteria) {
    const KIND: Record<string, AudienceUse["kind"]> = { USER_LIST: "First-party", USER_INTEREST: "Interest", CUSTOM_AUDIENCE: "Custom segment", COMBINED_AUDIENCE: "Combined" };
    const uses = new Map<string, Map<string, AudienceUse>>();
    for (const row of reports.audienceCriteria) {
      const crit = (row.campaignCriterion ?? row.adGroupCriterion ?? {}) as Record<string, unknown>;
      const name = String(crit.displayName ?? "");
      if (!name) continue;
      const id = String(row.campaign?.id);
      const list = uses.get(id) ?? uses.set(id, new Map()).get(id)!;
      if (!list.has(name)) list.set(name, { name, kind: KIND[String(crit.type)] ?? "Other", cost: 0, clicks: 0, conversions: 0 });
    }
    for (const row of reports.audiencePerf ?? []) {
      const crit = (row.campaignCriterion ?? row.adGroupCriterion ?? {}) as Record<string, unknown>;
      const u = uses.get(String(row.campaign?.id))?.get(String(crit.displayName ?? ""));
      if (!u) continue;
      u.cost += Math.round(micros(row.metrics?.costMicros));
      u.clicks += num(row.metrics?.clicks);
      u.conversions = Math.round((u.conversions + num(row.metrics?.conversions)) * 10) / 10;
    }
    for (const id of byId.keys()) ent(id).audiences = [...(uses.get(id)?.values() ?? [])].sort((a, b) => b.cost - a.cost);
  }

  const campaigns: Campaign[] = [];
  for (const [id, { meta, daily }] of byId) {
    const c = meta.campaign ?? {};
    const channel = String(c.advertisingChannelType ?? "");
    const bidType = String(c.biddingStrategyType ?? "");
    const nested = (key: string, field: string) => num((c[key] as Record<string, unknown> | undefined)?.[field]);
    const targetRoas = nested("maximizeConversionValue", "targetRoas") || nested("targetRoas", "targetRoas");
    const targetCpa = micros(nested("maximizeConversions", "targetCpaMicros") || nested("targetCpa", "targetCpaMicros"));
    const target: Campaign["target"] = targetRoas ? { kind: "roas", value: targetRoas } : targetCpa ? { kind: "cpa", value: targetCpa } : undefined;
    // The target can only be edited on the campaign when it is not a shared portfolio strategy.
    const targetField = c.biddingStrategy
      ? undefined
      : nested("maximizeConversionValue", "targetRoas") ? "maximize_conversion_value.target_roas"
      : nested("targetRoas", "targetRoas") ? "target_roas.target_roas"
      : nested("maximizeConversions", "targetCpaMicros") ? "maximize_conversions.target_cpa_micros"
      : nested("targetCpa", "targetCpaMicros") ? "target_cpa.target_cpa_micros"
      : undefined;

    // A paused campaign is worth showing only if it ran in the window; one that never did is just clutter.
    const paused = c.status === "PAUSED";
    if (paused && !daily.some((d) => d.spend > 0 || d.impressions > 0)) continue;

    const s = signals.get(id) ?? {};

    for (const d of daily) {
      d.spend = Math.round(d.spend * 100) / 100;
      d.conversions = Math.round(d.conversions * 10) / 10;
      d.revenue = Math.round(d.revenue);
    }
    campaigns.push({
      id: `${clientId}-${id}`,
      clientId,
      name: String(c.name ?? id),
      platform: "google",
      channel: CHANNEL[channel] ?? title(channel),
      objective: inferObjective(
        channel, bidType, target,
        daily.reduce((a, d) => a + d.conversions, 0), daily.reduce((a, d) => a + d.revenue, 0), String(c.name ?? ""),
      ),
      status: paused ? "Paused" : (s.lostIsBudget ?? 0) >= 15 ? "Limited by budget" : "Active",
      dailyBudget: micros(meta.campaignBudget?.amountMicros),
      bidStrategy: bidStrategy(bidType, Boolean(target)),
      target,
      daily,
      signals: s,
      entities: entities.get(id),
      google: {
        ownerId,
        customerId: account.id,
        loginCustomerId: account.loginCustomerId,
        campaign: String(c.resourceName ?? `customers/${account.id}/campaigns/${id}`),
        budget: meta.campaignBudget?.explicitlyShared ? undefined : (c.campaignBudget as string | undefined),
        targetField,
      },
    });
  }

  // Describe the account from what it runs, until the user sets these by hand.
  const spendBy = (o: Objective) => campaigns.filter((c) => c.objective === o).reduce((sum, c) => sum + c.daily.slice(-30).reduce((a, d) => a + d.spend, 0), 0);
  const monthlyBudget = Math.round(campaigns.reduce((sum, c) => sum + c.dailyBudget, 0) * 30.4);
  const client: Client = {
    id: clientId,
    name: account.name,
    industry: `Google Ads · ${account.id.replace(/(\d{3})(\d{3})(\d{4})/, "$1-$2-$3")}`,
    tier: monthlyBudget >= 2_000_000 ? "Enterprise" : monthlyBudget >= 500_000 ? "Mid-market" : "Small business",
    monthlyBudget,
    northStar: spendBy("leads") > spendBy("sales") ? "leads" : "sales",
    audiences: reports.userLists ? { lists: userLists(reports.userLists), inMarket: [] } : undefined,
  };
  if (client.audiences && reports.inMarket?.length) {
    // What the account sells comes from its keywords and research; campaign names ("Sub Domain", "New Landing Page") only when there are none.
    const kwTexts = campaigns.flatMap((c) => [
      ...(c.entities?.keywordStats ?? []).map((k) => k.text),
      ...(c.entities?.keywordIdeas ?? []).slice(0, 50).map((i) => i.text),
    ]);
    const texts = kwTexts.length ? kwTexts : campaigns.map((c) => c.name);
    client.audiences.inMarket = matchSegments(reports.inMarket, topicVocabulary(texts));
    console.info(`In-market matches for ${account.id}: ${client.audiences.inMarket.join(" | ") || "none"} (from ${reports.inMarket.length} segments)`);
  }
  return { client, campaigns };
}

// --- Sync ----------------------------------------------------------------

async function fetchReports(token: string, account: GoogleAccount, from: string, to: string): Promise<Reports> {
  const q = (gaql: string) => query(token, account.id, account.loginCustomerId, gaql);
  // The secondary reports only enrich recommendations; an account that lacks
  // one (no search campaigns, say) should still sync.
  const optional = (gaql: string) => q(gaql).catch(() => [] as Row[]);

  const [daily, impressionShare, searchTerms, keywords, ads, assetGroups, placements, video, auction] = await Promise.all([
    q(`SELECT campaign.id, campaign.name, campaign.status, campaign.resource_name, campaign.campaign_budget, campaign.bidding_strategy,
              campaign.advertising_channel_type, campaign.bidding_strategy_type,
              campaign.maximize_conversion_value.target_roas, campaign.target_roas.target_roas,
              campaign.maximize_conversions.target_cpa_micros, campaign.target_cpa.target_cpa_micros,
              campaign_budget.amount_micros, campaign_budget.explicitly_shared, segments.date,
              metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value
       FROM campaign
       WHERE campaign.status IN ('ENABLED', 'PAUSED') AND segments.date BETWEEN '${from}' AND '${to}'`),
    optional(`SELECT campaign.id, metrics.search_budget_lost_impression_share, metrics.search_rank_lost_impression_share,
                     metrics.search_impression_share, metrics.search_top_impression_share, metrics.search_absolute_top_impression_share
              FROM campaign
              WHERE campaign.status IN ('ENABLED', 'PAUSED') AND campaign.advertising_channel_type IN ('SEARCH', 'SHOPPING')
                AND segments.date DURING LAST_30_DAYS`),
    optional(`SELECT campaign.id, search_term_view.search_term, metrics.cost_micros, metrics.clicks, metrics.conversions
              FROM search_term_view
              WHERE segments.date DURING LAST_30_DAYS AND metrics.cost_micros > 0`),
    optional(`SELECT campaign.id, ad_group.name, ad_group_criterion.resource_name, ad_group_criterion.keyword.text,
                     ad_group_criterion.keyword.match_type, ad_group_criterion.quality_info.quality_score,
                     ad_group_criterion.quality_info.search_predicted_ctr, ad_group_criterion.quality_info.creative_quality_score,
                     ad_group_criterion.quality_info.post_click_quality_score,
                     metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions
              FROM keyword_view
              WHERE segments.date DURING LAST_30_DAYS AND metrics.cost_micros > 0`),
    optional(`SELECT campaign.id, ad_group.name, ad_group_ad.ad.id, ad_group_ad.ad_strength, ad_group_ad.ad.final_urls,
                     ad_group_ad.ad.responsive_search_ad.headlines,
                     metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions
              FROM ad_group_ad
              WHERE segments.date DURING LAST_30_DAYS AND ad_group_ad.status = 'ENABLED'
                AND ad_group_ad.ad.type = 'RESPONSIVE_SEARCH_AD' AND campaign.status = 'ENABLED'`),
    optional(`SELECT campaign.id, asset_group.name, asset_group.ad_strength,
                     metrics.cost_micros, metrics.conversions, metrics.conversions_value
              FROM asset_group
              WHERE segments.date DURING LAST_30_DAYS AND asset_group.status = 'ENABLED'`),
    optional(`SELECT campaign.id, detail_placement_view.display_name, detail_placement_view.placement,
                     detail_placement_view.target_url, detail_placement_view.placement_type,
                     metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions
              FROM detail_placement_view
              WHERE segments.date DURING LAST_30_DAYS AND metrics.cost_micros > 0
              ORDER BY metrics.cost_micros DESC
              LIMIT 1000`),
    // The views metric was renamed in recent API versions; try the new name, then the old one.
    q(`SELECT campaign.id, metrics.video_trueview_views, metrics.impressions FROM campaign
       WHERE campaign.advertising_channel_type = 'VIDEO' AND segments.date DURING LAST_30_DAYS`)
      .catch(() => optional(`SELECT campaign.id, metrics.video_views, metrics.impressions FROM campaign
       WHERE campaign.advertising_channel_type = 'VIDEO' AND segments.date DURING LAST_30_DAYS`)),
    optional(`SELECT campaign.id, segments.auction_insight_domain,
                     metrics.auction_insight_search_impression_share, metrics.auction_insight_search_overlap_rate,
                     metrics.auction_insight_search_outranking_share, metrics.auction_insight_search_position_above_rate,
                     metrics.auction_insight_search_top_impression_percentage, metrics.auction_insight_search_absolute_top_impression_percentage
              FROM campaign
              WHERE campaign.advertising_channel_type = 'SEARCH' AND segments.date DURING LAST_30_DAYS`),
  ]);
  const AUDIENCE_TYPES = "('USER_LIST', 'USER_INTEREST', 'CUSTOM_AUDIENCE', 'COMBINED_AUDIENCE', 'AUDIENCE')";
  const [userLists, campaignAudiences, groupAudiences, campaignAudiencePerf, groupAudiencePerf, assetGroupSignals, targeting, inMarket] = await Promise.all([
    // Size fields are not available on every API version; fall back to names and types only.
    q(`SELECT user_list.name, user_list.type, user_list.size_for_search, user_list.size_for_display
       FROM user_list WHERE user_list.membership_status = 'OPEN'`)
      .catch(() => q(`SELECT user_list.name, user_list.type FROM user_list WHERE user_list.membership_status = 'OPEN'`))
      .catch(() => undefined),
    q(`SELECT campaign.id, campaign_criterion.type, campaign_criterion.display_name
       FROM campaign_criterion
       WHERE campaign_criterion.type IN ${AUDIENCE_TYPES} AND campaign_criterion.negative = FALSE AND campaign.status = 'ENABLED'`).catch(() => undefined),
    optional(`SELECT campaign.id, ad_group_criterion.type, ad_group_criterion.display_name
              FROM ad_group_criterion
              WHERE ad_group_criterion.type IN ${AUDIENCE_TYPES} AND ad_group_criterion.negative = FALSE
                AND ad_group.status = 'ENABLED' AND campaign.status = 'ENABLED'`),
    optional(`SELECT campaign.id, campaign_criterion.display_name, metrics.cost_micros, metrics.clicks, metrics.conversions
              FROM campaign_audience_view WHERE segments.date DURING LAST_30_DAYS`),
    optional(`SELECT campaign.id, ad_group_criterion.display_name, metrics.cost_micros, metrics.clicks, metrics.conversions
              FROM ad_group_audience_view WHERE segments.date DURING LAST_30_DAYS`),
    q(`SELECT campaign.id, asset_group.name, asset_group_signal.audience.audience, asset_group_signal.search_theme.text
       FROM asset_group_signal WHERE asset_group.status = 'ENABLED'`).catch(() => undefined),
    optional(`SELECT campaign.id, campaign_criterion.type, campaign_criterion.location.geo_target_constant, campaign_criterion.language.language_constant
              FROM campaign_criterion
              WHERE campaign_criterion.type IN ('LOCATION', 'LANGUAGE') AND campaign_criterion.negative = FALSE AND campaign.status = 'ENABLED'`),
    inMarketNames(q),
  ]);

  const reports: Reports = {
    daily, impressionShare, searchTerms, keywords, ads, assetGroups, placements, video, auction,
    userLists,
    audienceCriteria: campaignAudiences ? [...campaignAudiences, ...groupAudiences] : undefined,
    audiencePerf: [...campaignAudiencePerf, ...groupAudiencePerf],
    assetGroupSignals,
    inMarket,
  };
  reports.keywordIdeas = await researchKeywords(token, account, reports, targeting);
  return reports;
}

// The in-market taxonomy is the same for every account, so read it once a day.
let inMarketCache: { at: number; names: string[] } | null = null;
async function inMarketNames(q: (gaql: string) => Promise<Row[]>): Promise<string[]> {
  if (inMarketCache && Date.now() - inMarketCache.at < 86_400_000) return inMarketCache.names;
  try {
    const rows = await q(`SELECT user_interest.name FROM user_interest WHERE user_interest.taxonomy_type = 'IN_MARKET'`);
    const names = [...new Set(rows.map((r) => String(r.userInterest?.name ?? "")).filter(Boolean))];
    if (names.length) inMarketCache = { at: Date.now(), names };
    return names;
  } catch {
    return [];
  }
}

const RESEARCH_CAMPAIGNS = 5;
const COMPETITION: Record<string, KeywordIdea["competition"]> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" };

/**
 * Keyword Planner ideas for the account's biggest enabled Search campaigns,
 * seeded from each campaign's costliest keywords and its landing page, in the
 * campaign's own locations and language. Research only enriches
 * recommendations, so a campaign whose request fails is skipped.
 */
async function researchKeywords(token: string, account: GoogleAccount, reports: Reports, targeting: Row[]): Promise<Record<string, KeywordIdea[]>> {
  const search = new Set(
    reports.daily
      .filter((r) => r.campaign?.advertisingChannelType === "SEARCH" && r.campaign?.status === "ENABLED")
      .map((r) => String(r.campaign?.id)),
  );
  const spend = new Map<string, Map<string, number>>();
  for (const row of reports.keywords) {
    const id = String(row.campaign?.id);
    if (!search.has(id)) continue;
    const text = String((row.adGroupCriterion?.keyword as Record<string, unknown> | undefined)?.text ?? "").toLowerCase().trim();
    if (!text || text.length > 80) continue;
    const kws = spend.get(id) ?? spend.set(id, new Map()).get(id)!;
    kws.set(text, (kws.get(text) ?? 0) + micros(row.metrics?.costMicros));
  }
  const urls = new Map<string, Map<string, number>>();
  for (const row of reports.ads) {
    const id = String(row.campaign?.id);
    const url = ((row.adGroupAd?.ad as Record<string, unknown> | undefined)?.finalUrls as string[] | undefined)?.[0];
    if (!url || !search.has(id)) continue;
    const u = urls.get(id) ?? urls.set(id, new Map()).get(id)!;
    u.set(url, (u.get(url) ?? 0) + micros(row.metrics?.costMicros) + 1);
  }
  const geos = new Map<string, string[]>();
  const langs = new Map<string, string>();
  for (const row of targeting) {
    const id = String(row.campaign?.id);
    const crit = (row.campaignCriterion ?? {}) as Record<string, Record<string, unknown> | undefined>;
    const geo = crit.location?.geoTargetConstant as string | undefined;
    const lang = crit.language?.languageConstant as string | undefined;
    if (geo) (geos.get(id) ?? geos.set(id, []).get(id)!).push(geo);
    if (lang && !langs.has(id)) langs.set(id, lang);
  }

  const total = (id: string) => [...(spend.get(id)?.values() ?? [])].reduce((a, b) => a + b, 0);
  const chosen = [...search].filter((id) => spend.get(id)?.size || urls.get(id)?.size).sort((a, b) => total(b) - total(a)).slice(0, RESEARCH_CAMPAIGNS);
  const out: Record<string, KeywordIdea[]> = {};
  for (const id of chosen) {
    const keywords = [...(spend.get(id) ?? [])].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k]) => k);
    const url = [...(urls.get(id) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0];
    const seed = keywords.length && url ? { keywordAndUrlSeed: { url, keywords } } : keywords.length ? { keywordSeed: { keywords } } : { urlSeed: { url } };
    try {
      const res = await fetch(`${API}/customers/${account.id}:generateKeywordIdeas`, {
        method: "POST",
        headers: headers(token, account.loginCustomerId),
        body: JSON.stringify({
          language: langs.get(id) ?? "languageConstants/1000", // English unless the campaign targets another language
          geoTargetConstants: (geos.get(id) ?? []).slice(0, 10),
          keywordPlanNetwork: "GOOGLE_SEARCH",
          includeAdultKeywords: false,
          pageSize: 400,
          ...seed,
        }),
      });
      if (!res.ok) throw await apiError(res);
      const body = (await res.json()) as { results?: { text?: string; keywordIdeaMetrics?: Record<string, unknown> }[] };
      out[id] = (body.results ?? [])
        .map((r) => {
          const m = r.keywordIdeaMetrics ?? {};
          return {
            text: String(r.text ?? ""),
            searches: num(m.avgMonthlySearches),
            competition: COMPETITION[String(m.competition)],
            bidLow: Math.round(micros(m.lowTopOfPageBidMicros)) || undefined,
            bidHigh: Math.round(micros(m.highTopOfPageBidMicros)) || undefined,
          };
        })
        .filter((i) => i.text && i.searches > 0)
        .sort((a, b) => b.searches - a.searches)
        .slice(0, 300);
    } catch (e) {
      console.warn(`Keyword research skipped for ${account.id}/${id}: ${(e as Error).message}`);
    }
  }
  return out;
}

const MAX_ACCOUNTS = 25;

/** Pull accounts for one user and save them as that user's data. `ids: "all"` takes every account the login can reach. */
export async function syncAccounts(userId: string, ids: string[] | "all") {
  const token = await accessToken(userId);
  const { accounts } = await listAccounts(userId);
  const chosen = (ids === "all" ? accounts : accounts.filter((a) => ids.includes(a.id))).slice(0, MAX_ACCOUNTS);
  if (!chosen.length) throw new Error(ids === "all" ? "This Google login has no active Google Ads accounts." : "None of the selected accounts are available to this Google login.");

  const lastDay = isoDaysAgo(1); // yesterday: today's numbers are still incomplete
  const from = isoDaysAgo(HISTORY_DAYS);
  const clients: Client[] = [];
  const campaigns: Campaign[] = [];
  const failed: string[] = [];

  for (const account of chosen) {
    try {
      const mapped = mapAccount(account, await fetchReports(token, account, from, lastDay), lastDay, userId);
      if (mapped.campaigns.length) {
        clients.push(mapped.client);
        campaigns.push(...mapped.campaigns);
      } else {
        failed.push(`${account.name}: no campaigns with activity in the last ${HISTORY_DAYS} days`);
      }
    } catch (e) {
      failed.push(`${account.name}: ${(e as Error).message}`);
    }
  }

  if (clients.length) {
    const syncedAt = new Date().toISOString();
    await writeJson(syncFile(userId), { source: "live", clients, campaigns, syncedAt } satisfies Dataset);
    await updateUser(userId, { lastSyncedAt: syncedAt });
  }
  return { synced: clients.length, campaigns: campaigns.length, failed };
}

/** What one user's own Google login brought in. */
export async function userDataset(userId: string) {
  const ds = await readJson<Dataset>(syncFile(userId));
  return ds?.clients.length ? ds : null;
}

/**
 * The data a viewer is allowed to see: a client's own accounts, a manager's
 * assigned clients, or for an admin every client's accounts combined. An account reachable through two logins
 * appears once, under whichever was found first.
 */
export async function datasetFor(viewer: Viewer): Promise<Dataset | null> {
  if (viewer.role === "client") return userDataset(viewer.id);
  const merged: Dataset = { source: "live", clients: [], campaigns: [] };
  for (const user of await getUsers()) {
    if (!canSee(viewer, user.id)) continue;
    const ds = await userDataset(user.id);
    if (!ds) continue;
    for (const client of ds.clients) {
      if (merged.clients.some((c) => c.id === client.id)) continue;
      merged.clients.push(client);
      merged.campaigns.push(...ds.campaigns.filter((c) => c.clientId === client.id));
    }
    if (!merged.syncedAt || (ds.syncedAt && ds.syncedAt > merged.syncedAt)) merged.syncedAt = ds.syncedAt;
  }
  return merged.clients.length ? merged : null;
}

/** For the admin: everyone who has signed up, and what they brought in. */
export async function listSignups() {
  const [users, team] = await Promise.all([getUsers(), getTeam()]);
  return Promise.all(
    users.map(async (u) => {
      const ds = await userDataset(u.id);
      return {
        id: u.id,
        email: u.email,
        name: u.name,
        role: roleOf(u, users, team),
        plan: u.plan ?? null,
        paymentMethod: u.paymentMethod ?? null,
        paymentStatus: u.paymentStatus ?? null,
        campaigns: ds?.campaigns ?? [],
        joinedAt: u.createdAt,
        syncedAt: u.lastSyncedAt ?? null,
        connected: Boolean(u.refreshToken),
        accounts: ds?.clients.map((c) => c.name) ?? [],
      };
    }),
  );
}

// --- Applying changes ----------------------------------------------------

type GoogleRef = NonNullable<Campaign["google"]>;

async function mutate(token: string, ref: GoogleRef, service: string, operation: unknown, validateOnly: boolean) {
  const res = await fetch(`${API}/customers/${ref.customerId}/${service}:mutate`, {
    method: "POST",
    headers: headers(token, ref.loginCustomerId),
    body: JSON.stringify({ operations: [operation], validateOnly }),
  });
  if (!res.ok) throw await apiError(res);
}

const camel = (s: string) => s.replace(/_(\w)/g, (_, ch: string) => ch.toUpperCase());

/** Translate one change into the API call that makes it, refusing values that look like a mistake. */
function toMutation(op: ChangeOp, campaign: Campaign): { service: string; operation: unknown } {
  const ref = campaign.google!;
  switch (op.type) {
    case "budget": {
      if (!(op.amount > 0) || (campaign.dailyBudget > 0 && op.amount > campaign.dailyBudget * 2)) {
        throw new Error("Refused: the new budget is zero or more than double the current one.");
      }
      const amountMicros = String(Math.round(op.amount * 100) * 10_000);
      return { service: "campaignBudgets", operation: { update: { resourceName: ref.budget, amountMicros }, updateMask: "amount_micros" } };
    }
    case "target": {
      if (!(op.value > 0)) throw new Error("Refused: the new target is not a positive number.");
      const [group, field] = ref.targetField!.split(".");
      const value = op.kind === "roas" ? op.value : String(Math.round(op.value * 100) * 10_000);
      return {
        service: "campaigns",
        operation: { update: { resourceName: ref.campaign, [camel(group)]: { [camel(field)]: value } }, updateMask: ref.targetField },
      };
    }
    case "negative":
      return {
        service: "campaignCriteria",
        operation: { create: { campaign: ref.campaign, negative: true, keyword: { text: op.text, matchType: "PHRASE" } } },
      };
    case "pauseKeyword":
      return { service: "adGroupCriteria", operation: { update: { resourceName: op.resource, status: "PAUSED" }, updateMask: "status" } };
  }
}

/** Keep the stored data in step with what was just changed, so the app does not keep recommending it. */
function reflect(op: ChangeOp, campaign: Campaign) {
  if (op.type === "budget") campaign.dailyBudget = op.amount;
  if (op.type === "target" && campaign.target) campaign.target.value = op.value;
  if (op.type === "negative" && campaign.entities?.searchTerms) {
    campaign.entities.searchTerms = campaign.entities.searchTerms.filter((t) => t.term !== op.text);
  }
  if (op.type === "pauseKeyword" && campaign.entities?.keywords) {
    campaign.entities.keywords = campaign.entities.keywords.filter((k) => k.resource !== op.resource);
  }
}

export interface ApplyResult {
  index: number;
  ok: boolean;
  message?: string;
}

export interface LogEntry {
  at: string;
  /** Email of the person who applied the change. */
  by: string;
  /** The user whose Google account was changed; they can see this entry. */
  ownerId: string;
  clientId: string;
  client: string;
  campaign: string;
  recommendation: string;
  action: string;
  item: string;
  from?: string;
  to?: string;
  ok: boolean;
  error?: string;
}

/**
 * Apply the chosen changes of one recommendation to Google Ads.
 *
 * Allowed for admins, and for clients on the Intelligence plan on their own accounts. The changes are recomputed here from synced data
 * rather than taken from the browser, so a request can only ever apply what
 * the app itself recommended. Each change is sent with the access granted by
 * whoever owns the account, first as a `validateOnly` dry run; nothing is
 * written unless all of them pass. Everything applied is logged, and the
 * account owner can see that log.
 */
export async function applyRecommendation(viewer: Viewer, recId: string, indexes: number[]): Promise<{ results: ApplyResult[] }> {
  // Admins act for any client and managers for their assigned ones (the dataset below is already limited to those). A client acts for themselves only on the plan where they run their own campaigns.
  if (viewer.role === "client" && viewer.plan !== "self") throw new Error("On Campaign Assist, your account manager applies changes.");
  const dataset = await datasetFor(viewer);
  if (!dataset) throw new Error("No synced Google Ads data. Sync an account first.");
  const rec = buildRecommendations(dataset).find((r) => r.id === recId);
  if (!rec) throw new Error("This recommendation no longer applies. Refresh the page.");

  const jobs: { index: number; change: Change; campaign: Campaign; service: string; operation: unknown }[] = [];
  for (const index of [...new Set(indexes)]) {
    const change = rec.changes[index];
    const campaign = change?.op && dataset.campaigns.find((c) => c.id === change.op!.campaignId);
    if (!change?.op || !campaign) throw new Error("One of the selected changes cannot be applied from here.");
    const allowed = canApply(change, campaign);
    if (!allowed.ok) throw new Error(`"${change.item}" cannot be applied from here: ${allowed.reason}.`);
    jobs.push({ index, change, campaign, ...toMutation(change.op, campaign) });
  }
  if (!jobs.length) throw new Error("Nothing selected.");

  // One access token per account owner involved.
  const tokens = new Map<string, string>();
  for (const job of jobs) {
    const owner = job.campaign.google!.ownerId;
    if (!tokens.has(owner)) tokens.set(owner, await accessToken(owner));
  }
  const tokenFor = (c: Campaign) => tokens.get(c.google!.ownerId)!;

  for (const job of jobs) {
    try {
      await mutate(tokenFor(job.campaign), job.campaign.google!, job.service, job.operation, true);
    } catch (e) {
      throw new Error(`Google rejected "${job.change.action} ${job.change.item}": ${(e as Error).message} Nothing was changed.`);
    }
  }

  const results: ApplyResult[] = [];
  const log = (await readJson<LogEntry[]>(CHANGE_LOG)) ?? [];
  const clientName = (id: string) => dataset.clients.find((c) => c.id === id)?.name ?? id;
  for (const job of jobs) {
    let ok = true;
    let message: string | undefined;
    try {
      await mutate(tokenFor(job.campaign), job.campaign.google!, job.service, job.operation, false);
      reflect(job.change.op!, job.campaign);
    } catch (e) {
      ok = false;
      message = (e as Error).message;
    }
    results.push({ index: job.index, ok, message });
    const { action, item, from, to } = job.change;
    log.push({
      at: new Date().toISOString(),
      by: viewer.email,
      ownerId: job.campaign.google!.ownerId,
      clientId: job.campaign.clientId,
      client: clientName(job.campaign.clientId),
      campaign: job.campaign.name,
      recommendation: rec.title,
      action, item, from, to, ok, error: message,
    });
  }

  // Write the updated campaigns back into each owner's stored data.
  for (const owner of tokens.keys()) {
    const own = await userDataset(owner);
    if (!own) continue;
    own.campaigns = own.campaigns.map((c) => jobs.find((j) => j.campaign.id === c.id)?.campaign ?? c);
    await writeJson(syncFile(owner), own);
  }
  await writeJson(CHANGE_LOG, log);
  return { results };
}

/** Applied changes the viewer may see: all of them for an admin, only their own accounts' for a client. */
export async function activityFor(viewer: Viewer) {
  const log = (await readJson<LogEntry[]>(CHANGE_LOG)) ?? [];
  return log.filter((e) => canSee(viewer, e.ownerId)).reverse();
}
