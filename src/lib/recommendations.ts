import { brandTokens } from "./brand";
import { classifyTerm, sameWord, themeLabel, themes, vocabularyOf } from "./keywords";
import { customSegmentTerms, proposeStructure } from "./research";
import { count, metric, money, pacing, pct, shortDate, totals } from "./metrics";
import type { Campaign, Change, Client, KeywordStat, Recommendation, SearchAd, Severity } from "./types";

/**
 * The recommendation engine. Each rule encodes how a senior performance
 * marketer reads an account: start from the campaign's objective, check
 * whether the measurement can be trusted, then decide whether the constraint
 * is budget, bid target, creative, audience or structure. Rules return a
 * diagnosis, the reasoning, ordered actions and what to watch afterwards.
 *
 * All rules read a fixed 30-day window (with 7-day checks for recent shifts)
 * so advice does not change when someone switches the reporting date range.
 */

type Draft = Omit<Recommendation, "id" | "clientId" | "campaignId" | "platform" | "objective">;

const x = (n: number) => `${n.toFixed(2)}x`;
const round = (n: number, to: number) => Math.round(n / to) * to;

// --- Exact changes -------------------------------------------------------
// Each helper turns a rule's conclusion into named, from → to edits. Changes
// to Google budgets, bid targets and keywords carry an `op` so they can be
// applied from the app; everything else is a precise instruction to do by hand.

const showTarget = (c: Campaign, v: number) => (c.target?.kind === "roas" ? x(v) : money(v));

function budgetChange(c: Campaign, to: number, note?: string, named = false): Change {
  return {
    action: to > c.dailyBudget ? "Raise" : "Lower",
    item: named ? `Daily budget — ${c.name}` : "Daily budget",
    from: money(c.dailyBudget),
    to: money(to),
    note,
    op: c.platform === "google" ? { type: "budget", campaignId: c.id, amount: to } : undefined,
  };
}

function targetChange(c: Campaign, to: number, note?: string): Change {
  const kind = c.target!.kind;
  const up = to > c.target!.value;
  return {
    action: up ? "Raise" : "Lower",
    item: kind === "roas" ? "Target ROAS" : "Target CPA",
    from: showTarget(c, c.target!.value),
    to: showTarget(c, to),
    note,
    op: c.platform === "google" ? { type: "target", campaignId: c.id, kind, value: to } : undefined,
  };
}

/**
 * Zero-conversion search terms sorted by what to do with them. Only junk
 * ("jobs", "free", "course") and terms unrelated to every keyword in the
 * campaign are negatives; brand terms and terms about what the campaign sells
 * are kept, because blocking them would switch the campaign off.
 */
function splitTerms(c: Campaign, client: Client) {
  const brand = brandTokens(client.name);
  const vocab = vocabularyOf((c.entities?.keywordStats ?? []).map((k) => k.text), c.name);
  const groups = { brand: [], junk: [], irrelevant: [], relevant: [] } as Record<"brand" | "junk" | "irrelevant" | "relevant", NonNullable<Campaign["entities"]>["searchTerms"] & object>;
  for (const t of c.entities?.searchTerms ?? []) if (t.conversions === 0) groups[classifyTerm(t.term, vocab, brand)].push(t);
  return groups;
}

function negativeChanges(c: Campaign, client: Client): Change[] {
  const g = splitTerms(c, client);
  return [...g.junk.map((t) => ({ t, why: "Not a customer search" })), ...g.irrelevant.map((t) => ({ t, why: "Unrelated to every keyword" }))]
    .sort((a, b) => b.t.cost - a.t.cost)
    .slice(0, 10)
    .map(({ t, why }) => ({
      action: "Add negative",
      item: `"${t.term}"`,
      to: "Phrase match · campaign level",
      note: `${why} · ${money(t.cost)} · ${t.clicks} clicks · 0 conversions`,
      op: c.platform === "google" ? { type: "negative" as const, campaignId: c.id, text: t.term } : undefined,
    }));
}

const sum = <T,>(list: T[], f: (t: T) => number) => list.reduce((a, t) => a + f(t), 0);
const ctrOf = (x: { clicks: number; impressions: number }) => (x.impressions > 0 ? x.clicks / x.impressions : 0);
const STRENGTH: Record<string, string> = { POOR: "Poor", AVERAGE: "Average", GOOD: "Good", EXCELLENT: "Excellent" };

/** Share of keyword spend whose quality score component Google rates below average. */
function belowShare(kws: KeywordStat[], part: "expectedCtr" | "adRelevance" | "landingPage") {
  const rated = kws.filter((k) => k[part]);
  const cost = sum(rated, (k) => k.cost);
  return cost > 0 ? sum(rated.filter((k) => k[part] === "below"), (k) => k.cost) / cost : 0;
}

/** Ads to rewrite or strengthen, and ad groups running a single ad. */
function adCopyChanges(ads: SearchAd[], kws: KeywordStat[]): Change[] {
  const out: Change[] = [];
  const avg = ctrOf({ clicks: sum(ads, (a) => a.clicks), impressions: sum(ads, (a) => a.impressions) });
  const label = (a: SearchAd) => `Ad in "${a.adGroup}"${a.headlines[0] ? ` — "${a.headlines[0]}"` : ""}`;
  for (const a of [...ads].filter((a) => a.impressions >= 500 && ctrOf(a) < avg * 0.7).sort((a, b) => b.cost - a.cost).slice(0, 5)) {
    out.push({ action: "Rewrite ad", item: label(a), from: `CTR ${pct(ctrOf(a) * 100, 2)}`, to: `At least the campaign's ${pct(avg * 100, 2)}`, note: `${a.impressions.toLocaleString("en-IN")} impressions · ${money(a.cost)}` });
  }
  for (const a of ads.filter((a) => a.strength === "POOR" || a.strength === "AVERAGE").sort((a, b) => b.cost - a.cost).slice(0, 5)) {
    out.push({ action: "Improve ad strength", item: label(a), from: `${STRENGTH[a.strength!]} · ${a.headlines.length} headline${a.headlines.length === 1 ? "" : "s"}`, to: "Good or Excellent · 12–15 headlines with the keywords" });
  }
  const perGroup = new Map<string, number>();
  for (const a of ads) perGroup.set(a.adGroup, (perGroup.get(a.adGroup) ?? 0) + 1);
  for (const [group, n] of perGroup) if (n === 1) out.push({ action: "Add ad", item: `Ad group "${group}"`, from: "1 responsive search ad", to: "2 ads with different angles (offer vs trust)" });
  for (const k of kws.filter((k) => k.expectedCtr === "below" || k.adRelevance === "below").slice(0, 6)) {
    const which = [k.expectedCtr === "below" && "expected CTR", k.adRelevance === "below" && "ad relevance"].filter(Boolean).join(" + ");
    out.push({ action: "Put in headlines", item: `${k.text} (${k.match.toLowerCase()})`, from: `${which} below average`, to: `"${k.text}" in 2 headlines of the "${k.adGroup}" ads`, note: `${money(k.cost)} · QS ${k.qualityScore ?? "–"}/10` });
  }
  return out;
}

function keywordChanges(c: Campaign): Change[] {
  return (c.entities?.keywords ?? [])
    .filter((k) => k.qualityScore <= 5)
    .sort((a, b) => b.cost - a.cost)
    .slice(0, 10)
    .map((k) => {
      const pause = k.qualityScore <= 3 && k.conversions === 0;
      return {
        action: pause ? "Pause keyword" : "Rewrite ad + own ad group",
        item: `${k.text} (${k.match.toLowerCase()})`,
        from: `QS ${k.qualityScore}/10`,
        to: pause ? "Paused" : "Keyword in 2 headlines, matching landing page",
        note: `${money(k.cost)} · ${k.conversions} conv.`,
        op: pause && k.resource ? { type: "pauseKeyword" as const, campaignId: c.id, resource: k.resource } : undefined,
      };
    });
}

function fatigueChanges(c: Campaign): Change[] {
  const ads = c.entities?.ads ?? [];
  const spend = ads.reduce((a, b) => a + b.spend, 0);
  const avg = spend > 0 ? ads.reduce((a, b) => a + b.ctr * b.spend, 0) / spend : 0;
  const out: Change[] = [];
  const best = [...ads].sort((a, b) => b.ctr - a.ctr)[0];
  for (const ad of [...ads].sort((a, b) => a.ctr - b.ctr)) {
    if (ads.length > 1 && ad.ctr < avg * 0.75) {
      out.push({ action: "Pause ad", item: ad.name, from: "Active", to: "Paused", note: `CTR ${pct(ad.ctr * 100, 2)} vs ${pct(avg * 100, 2)} average · ${ad.ageDays} days old · ${money(ad.spend)} spent` });
    }
  }
  if (best) out.push({ action: "Keep as control", item: best.name, to: "Leave running", note: `Best CTR at ${pct(best.ctr * 100, 2)}` });
  out.push({ action: "Add ads", item: "3–5 new concepts", to: "In this campaign: 1 creator video, 1 offer-led static, 1 product demo", note: "New hooks and angles, not recolours" });
  return out;
}

function consolidateChanges(c: Campaign, keep: number): Change[] {
  const sets = [...(c.entities?.adSets ?? [])].sort((a, b) => b.weeklyResults - a.weeklyResults);
  if (sets.length <= keep) return [{ action: "Merge ad sets", item: `${c.signals.adSets} ad sets`, to: `${keep} broad ad set${keep > 1 ? "s" : ""} with the combined budget` }];
  const targets = sets.slice(0, keep);
  const totals = targets.map((t) => t.dailyBudget);
  const out: Change[] = sets.slice(keep).map((set, i) => {
    totals[i % keep] += set.dailyBudget;
    return { action: "Merge into", item: set.name, from: `${set.weeklyResults} results/week · ${money(set.dailyBudget)}/day`, to: targets[i % keep].name };
  });
  targets.forEach((t, i) => out.push({ action: "Raise", item: `Ad set budget — ${t.name}`, from: money(t.dailyBudget), to: money(totals[i]), note: "Takes over the merged ad sets' budgets" }));
  return out;
}

function hookChanges(c: Campaign): Change[] {
  const videos = (c.entities?.ads ?? []).filter((a) => a.hookRate !== undefined && a.hookRate < 25);
  if (!videos.length) return [{ action: "Re-cut opening", item: "Current video", to: "Product and brand in the first 2 seconds, captions on" }];
  return videos.map((v) => ({ action: "Re-cut opening", item: v.name, from: `${v.hookRate}% hook rate`, to: "Product and brand in the first 2 seconds, captions on", note: `${money(v.spend)} spent` }));
}

/** How far a campaign is from its target; above 1 is beating it. Null without a target. */
function targetRatio(c: Campaign): number | null {
  if (!c.target) return null;
  const t = totals([c], 30);
  if (t.spend === 0) return null;
  return c.target.kind === "roas" ? metric(t, "roas") / c.target.value : c.target.value / metric(t, "cpa");
}

/** Spread a required daily cut across campaigns, weakest first, never more than 30% each and never brand or retargeting. */
function paceCuts(list: Campaign[], cut: number): Change[] {
  const out: Change[] = [];
  const order = list
    .filter((c) => c.dailyBudget > 0 && !/Brand|Retargeting/i.test(c.name))
    .sort((a, b) => (targetRatio(a) ?? 0.9) - (targetRatio(b) ?? 0.9));
  for (const c of order) {
    if (cut <= 0) break;
    const take = Math.min(cut, round(c.dailyBudget * 0.3, 100));
    if (take <= 0) continue;
    const ratio = targetRatio(c);
    out.push(budgetChange(c, c.dailyBudget - take, ratio === null ? "No conversion target" : `${pct(ratio * 100, 0)} of target`, true));
    cut -= take;
  }
  return out;
}

/** Put unspent budget into campaigns that beat target and already spend what they are given. */
function paceAdds(list: Campaign[]): Change[] {
  return list
    .filter((c) => c.dailyBudget > 0 && (targetRatio(c) ?? 0) >= 1.1 && totals([c], 7).spend / 7 / c.dailyBudget > 0.9)
    .map((c) => budgetChange(c, round(c.dailyBudget * 1.2, 100), `${pct(targetRatio(c)! * 100, 0)} of target, budget fully used`, true));
}

function brokenSince(c: Campaign) {
  let i = c.daily.length - 1;
  while (i > 0 && c.daily[i - 1].conversions === 0) i--;
  return { from: c.daily[i].date, to: c.daily[c.daily.length - 1].date, days: c.daily.length - i };
}

function campaignRules(c: Campaign, client: Client, peers: Campaign[]): (Draft & { rule: string })[] {
  const out: (Draft & { rule: string })[] = [];
  const s = c.signals;
  const t30 = totals([c], 30);
  const t7 = totals([c], 7);
  const prior21 = totals([c], 21, 7);
  const prior7 = totals([c], 7, 7);
  const roas30 = metric(t30, "roas");
  const cpa30 = metric(t30, "cpa");
  if (t30.spend === 0) return out; // nothing has run, so there is nothing to judge
  // Campaigns on a shared budget report no budget of their own; treat them as fully delivering.
  const util = c.dailyBudget > 0 ? t7.spend / 7 / c.dailyBudget : 1;
  const isConversion = c.objective === "sales" || c.objective === "leads";
  const unit = c.objective === "leads" ? "leads" : "conversions";

  // --- 1. Measurement first: nothing else matters if tracking is broken.
  const trackingBroken = isConversion && t7.conversions < prior7.conversions * 0.6 && totals([c], 3).conversions === 0 && t7.spend > 0;
  if (trackingBroken) {
    const blind = totals([c], 3).spend;
    out.push({
      rule: "tracking",
      changes: (() => {
        const b = brokenSince(c);
        return [
          { action: "Fix", item: "Purchase / lead conversion tag", from: `0 conversions since ${shortDate(b.from)}`, to: "Firing with a value on a test order" },
          { action: "Add data exclusion", item: "Conversion data for this campaign", to: `${shortDate(b.from)} – ${shortDate(b.to)}, extended to the day the fix goes live`, note: `${b.days} days of clicks with no conversions recorded` },
          { action: "Hold", item: "Budget, bids and targets", to: "No edits until 7 clean days have passed" },
        ];
      })(),
      category: "Tracking",
      severity: "critical",
      title: "Conversions have stopped recording — check tracking before anything else",
      diagnosis: `Clicks and spend are normal, but zero ${unit} have been recorded for at least 3 days. The prior week averaged ${(prior7.conversions / 7).toFixed(0)} a day. Demand does not fall to zero overnight on a brand campaign; a tag, consent or checkout change almost certainly broke measurement.`,
      why: "Smart bidding is now learning from false zeros. Every day this runs, the algorithm bids down on traffic that is actually converting, and the damage outlasts the fix by a week or more.",
      actions: [
        "Open the conversion action's diagnostics and confirm the last recorded conversion time.",
        "Place a test order with Tag Assistant running and confirm the purchase event fires with a value.",
        "Ask the dev team what shipped on the site in the last 5 days (checkout, consent banner, GTM container).",
        "Once fixed, add a data exclusion for the broken dates so bidding ignores them.",
      ],
      watch: "Conversions should reappear within hours of the fix. Do not change bids or budgets on this campaign until 7 clean days have passed.",
      impact: `${money(blind)} spent with no measurement so far`,
      impactValue: blind * 6,
      confidence: "High",
      effort: "30 min + dev",
      evidence: [
        { label: "Conversions, last 3 days", value: "0" },
        { label: "Daily avg, prior week", value: (prior7.conversions / 7).toFixed(1) },
        { label: "Clicks, last 7 days", value: Math.round(t7.clicks).toLocaleString("en-IN") },
      ],
    });
    return out; // every other signal on this campaign is unreliable until this is fixed
  }

  const onTarget = c.target
    ? c.target.kind === "roas" ? roas30 / c.target.value : c.target.value / cpa30
    : null; // >1 means beating target

  // --- 2. Google: profitable and capped by budget -> scale.
  if (c.platform === "google" && onTarget !== null && onTarget >= 1.15 && (s.lostIsBudget ?? 0) >= 15) {
    const lift = Math.min(0.2, (s.lostIsBudget! / 100) * 0.8);
    const newBudget = round(c.dailyBudget * 1.2, 100);
    const extra = t30.conversions * lift;
    const value = c.objective === "sales" ? t30.revenue * lift * 0.85 : extra * (c.target!.value);
    out.push({
      rule: "g-scale",
      changes: [budgetChange(c, newBudget, `Losing ${s.lostIsBudget}% of impressions to budget`), { action: "Keep", item: c.target!.kind === "roas" ? "Target ROAS" : "Target CPA", to: `${showTarget(c, c.target!.value)} (unchanged)` }],
      category: "Budget",
      severity: "high",
      title: `Raise budget 20% — this campaign beats target and runs out of money every day`,
      diagnosis: `It is ${pct((onTarget - 1) * 100, 0)} better than target (${c.target!.kind === "roas" ? `${x(roas30)} vs ${x(c.target!.value)} ROAS` : `${money(cpa30)} vs ${money(c.target!.value)} per lead`}) and still missing ${s.lostIsBudget}% of eligible impressions because the budget is exhausted.`,
      why: "This is the cheapest growth in the account: the demand already exists and you are already winning the auction when you show up. Lost impression share to budget on a campaign that beats target is money left on the table.",
      actions: [
        `Increase the daily budget from ${money(c.dailyBudget)} to ${money(newBudget)}.`,
        "Leave the bid target untouched for now — change one lever at a time.",
        "Fund it from the weakest campaign in the account rather than new money where possible.",
        "Repeat in 7 days if efficiency holds within 10% of today.",
      ],
      watch: `Expect marginal ${unit} to cost a little more than the average. Hold if ${c.target!.kind === "roas" ? "ROAS stays above target" : "cost per lead stays under target"} after 7 days; roll back if not.`,
      impact: c.objective === "sales" ? `≈ +${money(value)} revenue / month` : `≈ +${Math.round(extra)} leads / month`,
      impactValue: value,
      confidence: "High",
      effort: "5 min",
      evidence: [
        { label: "Lost IS (budget)", value: `${s.lostIsBudget}%` },
        { label: c.target!.kind === "roas" ? "ROAS vs target" : "CPL vs target", value: c.target!.kind === "roas" ? `${x(roas30)} / ${x(c.target!.value)}` : `${money(cpa30)} / ${money(c.target!.value)}` },
        { label: "Budget used", value: pct(util * 100, 0) },
      ],
    });
  }

  // --- 3. Bid target is throttling delivery.
  if (c.target && util < 0.7 && /tROAS|tCPA|Target ROAS|Target CPA/.test(c.bidStrategy)) {
    const isRoas = c.target.kind === "roas";
    const next = isRoas ? Math.round(c.target.value * 0.88 * 10) / 10 : round(c.target.value * 1.15, 10);
    const unspent = c.dailyBudget * (1 - util) * 30;
    out.push({
      rule: "target-throttle",
      changes: [targetChange(c, next, `Only ${pct(util * 100, 0)} of budget is being spent`), { action: "Keep", item: "Daily budget", to: `${money(c.dailyBudget)} (unchanged)` }],
      category: "Bidding",
      severity: "high",
      title: `Loosen the ${isRoas ? "tROAS" : "tCPA"} target — it is choking delivery`,
      diagnosis: `Only ${pct(util * 100, 0)} of the daily budget is being spent. The ${isRoas ? `${x(c.target.value)} ROAS` : `${money(c.target.value)} CPA`} target is stricter than what the campaign actually achieves (${isRoas ? x(roas30) : money(cpa30)}), so the bidder is sitting out most auctions.`,
      why: "A target the campaign cannot hit does not improve efficiency, it just shrinks volume. Fewer conversions means less signal, which makes bidding worse over time. Total profit matters more than a pretty ratio.",
      actions: [
        `Move the target from ${isRoas ? x(c.target.value) : money(c.target.value)} to ${isRoas ? x(next) : money(next)} — a step of roughly 12–15%, no more.`,
        "Do not touch budget or creative assets in the same week.",
        "If spend is still under 85% of budget after 10 days, take one more step of the same size.",
      ],
      watch: "Spend should rise within 3–5 days. Judge on total conversion value over 14 days, not on the ratio alone.",
      impact: `≈ ${money(unspent)} of budget unlocked / month`,
      impactValue: unspent * (isRoas ? roas30 * 0.7 : 0.8),
      confidence: "Medium",
      effort: "5 min",
      evidence: [
        { label: "Budget used", value: pct(util * 100, 0) },
        { label: "Target", value: isRoas ? x(c.target.value) : money(c.target.value) },
        { label: "Actual (30d)", value: isRoas ? x(roas30) : money(cpa30) },
      ],
    });
  }

  // --- 4. Search waste: only junk and unrelated terms. Searches for what the
  // campaign sells that have not converted point at the page, not the keywords.
  const terms = splitTerms(c, client);
  const listedCost = sum(c.entities?.searchTerms ?? [], (t) => t.cost);
  const negatives = negativeChanges(c, client);
  const wasteShare = c.entities?.searchTerms?.length
    ? Math.round(((s.wastedSearchPct ?? 0) * sum([...terms.junk, ...terms.irrelevant], (t) => t.cost)) / Math.max(1, listedCost))
    : s.wastedSearchPct ?? 0;
  if (wasteShare >= 10 && negatives.length) {
    const wasted = t30.spend * wasteShare / 100;
    const saved = wasted * 0.7;
    out.push({
      rule: "negatives",
      changes: negatives,
      category: "Keywords",
      severity: "medium",
      title: `About ${wasteShare}% of spend goes to searches unrelated to this campaign`,
      diagnosis: `Over 30 days roughly ${money(wasted)} went to searches that are not about what this campaign advertises (jobs, free, courses, other services) and never converted.${terms.relevant.length ? ` Searches for the campaign's own services that have not converted yet are left out on purpose: blocking them would stop the campaign.` : ""}`,
      why: "Broad and phrase match pull in queries that only share a word with your keywords. Each one costs a click and teaches the bidder the wrong lesson about who converts.",
      actions: [
        "Add the terms listed above as phrase-match negatives at campaign level.",
        "Put recurring themes (jobs, free, course, salary) in a shared negative list for every campaign.",
        "Do not negate searches for the services you sell just because they have not converted yet: fix the page or tracking instead.",
      ],
      watch: "Unrelated search spend should fall below 5% within two weeks with no loss of conversions.",
      impact: `≈ ${money(saved)} saved / month`,
      impactValue: saved,
      confidence: "High",
      effort: "20 min",
      evidence: [
        { label: "Unrelated spend share", value: `${wasteShare}%` },
        { label: "Unrelated spend (30d)", value: money(wasted) },
      ],
    });
  }

  // --- 4b. Relevant searches, no conversions: the landing page or tracking is the problem.
  const relevantCost = sum(terms.relevant, (t) => t.cost);
  const convRate = t30.clicks > 0 ? t30.conversions / t30.clicks : 0;
  const activeDays = c.daily.slice(-30).filter((d) => d.spend > 0).length;
  if (c.platform === "google" && c.channel === "Search" && t30.spend >= 3000 && t30.clicks >= 60 && convRate < 0.02 && relevantCost >= listedCost * 0.5 && relevantCost > 0) {
    const young = activeDays < 14;
    out.push({
      rule: "relevant-no-conversions",
      changes: [
        ...terms.relevant.slice(0, 5).map((t) => ({ action: "Keep", item: `"${t.term}"`, to: "Do not add as negative", note: `On-topic search · ${money(t.cost)} · ${t.clicks} clicks` })),
        { action: "Check", item: "Conversion action (form, call, WhatsApp)", to: "Fires once per real enquiry; test it today" },
        { action: "Check", item: "Landing page", to: "Matches the search, loads under 3s on mobile, form and call button above the fold" },
        { action: "Add", item: "Call asset + call conversion", to: "Count calls from ads and from the site as conversions" },
      ],
      category: "Landing page",
      severity: young ? "medium" : "high",
      title: `People are searching for exactly this service, but only ${pct(convRate * 100, 1)} of clicks convert`,
      diagnosis: `${money(t30.spend)} bought ${Math.round(t30.clicks)} clicks and ${Math.round(t30.conversions)} ${unit} in 30 days. Most of the spend went to searches for what this campaign sells (such as "${terms.relevant[0].term}"), so the traffic is right; something after the click is losing it.${young ? ` The campaign has only spent on ${activeDays} days, so part of this is still learning.` : ""}`,
      why: "Negating on-topic searches would make the numbers look tidier while switching off the demand you are paying to reach. For a clinic or service business, 5–10% of clicks becoming calls or forms is normal; well below that usually means calls are not tracked, the form is broken or hard to find, or the page does not answer what was searched.",
      actions: [
        "Submit the landing page form and call the number on it yourself; confirm both appear as conversions in Google Ads within a few hours.",
        "Make sure calls are counted: add a call asset and a website call conversion.",
        "Open the landing page on a phone: the service searched for, a call button and a short form should all be visible without scrolling.",
        "Keep these searches running; add negatives only for jobs, courses and unrelated services.",
      ],
      watch: "Conversion rate should rise towards 5% within two weeks of fixing tracking or the page. Judge the keywords only after that.",
      impact: `${money(relevantCost)} of on-topic spend protected`,
      impactValue: t30.spend * 0.5,
      confidence: young ? "Medium" : "High",
      effort: "1 hour + dev",
      evidence: [
        { label: "Conversion rate (30d)", value: pct(convRate * 100, 1) },
        { label: "Clicks (30d)", value: Math.round(t30.clicks).toLocaleString("en-IN") },
        { label: "Days with spend", value: String(activeDays) },
      ],
    });
  }

  // --- 5. Losing on rank with weak quality: fix relevance, not bids.
  if ((s.lostIsRank ?? 0) >= 30 && (s.qualityScore ?? 10) <= 5) {
    out.push({
      rule: "rank-quality",
      changes: keywordChanges(c),
      category: "Keywords",
      severity: "medium",
      title: "You are losing auctions on quality, not on bids",
      diagnosis: `${s.lostIsRank}% of impressions are lost to ad rank and the spend-weighted quality score is ${s.qualityScore}/10. Raising bids here means paying a premium for every click to compensate for a relevance problem.`,
      why: "Quality score is a discount or a tax on every auction. At 4/10 you pay materially more per click than a competitor at 7/10 for the same position. Fixing relevance lowers CPC permanently; raising bids just raises cost.",
      actions: [
        "Split the largest ad group into tight themes (one intent per ad group).",
        "Rewrite RSAs so the searched term appears in at least two headlines; pin one.",
        "Send each theme to a matching landing page rather than the home page.",
        c.name.includes("Competitor")
          ? "For competitor terms, accept a lower ceiling: use a comparison page and cap bids — these never reach brand-level quality."
          : "Check expected CTR vs landing page experience to see which component is 'Below average' and fix that one first.",
      ],
      watch: "Quality score updates take 1–2 weeks. Look for CPC falling while impression share rises.",
      impact: "≈ 15–25% lower CPC once quality score reaches 6+",
      impactValue: t30.spend * 0.15,
      confidence: "Medium",
      effort: "Half a day",
      evidence: [
        { label: "Lost IS (rank)", value: `${s.lostIsRank}%` },
        { label: "Quality score", value: `${s.qualityScore}/10` },
        { label: "Avg. CPC", value: money(metric(t30, "cpc")) },
      ],
    });
  }

  // --- 5b. Budget, bids and bid strategy for campaigns without a bid target.
  const google = c.platform === "google";
  const kws = c.entities?.keywordStats ?? [];
  const ads = c.entities?.rsas ?? [];
  const peerT = totals(peers.filter((p) => p.objective === c.objective), 30);
  const peerCpa = metric(peerT, "cpa");
  const efficient = c.objective === "sales" ? roas30 >= metric(peerT, "roas") * 0.9 : t30.conversions >= 3 && cpa30 <= peerCpa * 1.1;

  if (google && !c.target && (s.lostIsBudget ?? 0) >= 20 && t30.conversions >= 5 && efficient) {
    const newBudget = round(c.dailyBudget * 1.2, 100);
    out.push({
      rule: "budget-capped",
      changes: [budgetChange(c, newBudget, `Losing ${s.lostIsBudget}% of impressions to budget`)],
      category: "Budget",
      severity: "high",
      title: `Raise budget 20% — it runs out of money while converting at or better than the account`,
      diagnosis: `The campaign misses ${s.lostIsBudget}% of the impressions it could win because the budget runs out, and its ${c.objective === "sales" ? `${x(roas30)} ROAS` : `${money(cpa30)} cost per ${unit === "leads" ? "lead" : "conversion"}`} is in line with or better than the rest of the account.`,
      why: "Demand is already there and the campaign already wins when it shows. Lost impression share to budget on an efficient campaign is the cheapest growth in the account.",
      actions: [`Increase the daily budget from ${money(c.dailyBudget)} to ${money(newBudget)}.`, "Change nothing else this week.", "Repeat in 7 days if cost per result stays within 15%."],
      watch: "Spend should rise within 2 days; cost per result usually rises a little at the margin.",
      impact: `≈ +${Math.round(t30.conversions * 0.15)} ${unit} / month`,
      impactValue: t30.spend * 0.15,
      confidence: "High",
      effort: "5 min",
      evidence: [
        { label: "Lost IS (budget)", value: `${s.lostIsBudget}%` },
        { label: "Budget used", value: pct(util * 100, 0) },
        { label: c.objective === "sales" ? "ROAS (30d)" : "Cost / result (30d)", value: c.objective === "sales" ? x(roas30) : money(cpa30) },
      ],
    });
  }

  if (google && !c.target && util < 0.6 && t30.spend > 0 && c.dailyBudget > 0) {
    const rankBound = c.channel === "Search" && (s.lostIsRank ?? 0) >= 40;
    const byType: Record<string, { changes: Change[]; cause: string; actions: string[] }> = {
      Search: rankBound
        ? {
            changes: [{ action: "Raise", item: /Manual/.test(c.bidStrategy) ? "Keyword max CPC bids" : "Bids", from: c.bidStrategy, to: "+15% on keywords with QS 6+", note: `Losing ${s.lostIsRank}% of impressions to ad rank` }],
            cause: `it loses ${s.lostIsRank}% of impressions to ad rank: bids are too low or quality too weak to enter auctions`,
            actions: ["Raise bids about 15% on keywords with quality score 6 or more.", "For keywords below 5, fix the ad copy and landing page first (see the quality recommendations)."],
          }
        : {
            changes: [
              { action: "Add", item: "Keywords", to: "Close variants and service names people search for (see search terms that converted)" },
              { action: "Broaden", item: "Exact-match keywords", to: "Phrase match, with negatives in place" },
              { action: "Check", item: "Location radius and ad schedule", to: "Not narrower than where customers come from" },
            ],
            cause: "it is not losing much to ad rank, so it is running out of searches: the keyword list or targeting is too narrow",
            actions: ["Add keywords for every service and its common spellings.", "Move tight exact-match keywords to phrase match.", "Widen the location radius or ad schedule if they are restricted."],
          },
      "Performance Max": {
        changes: [
          { action: "Add", item: "Assets", to: "5+ images, 1+ video, 15 headlines per asset group" },
          { action: "Broaden", item: "Audience signals and search themes", to: "Add customer lists, site visitors and 10+ search themes" },
          { action: "Check", item: "Final URL expansion and location targeting", to: "On, and not narrower than the business serves" },
        ],
        cause: "Performance Max cannot find enough inventory: usually thin assets, narrow signals or tight location targeting",
        actions: ["Fill every asset group with images, a video and all 15 headlines.", "Add audience signals (customer lists, visitors) and search themes.", "Check final URL expansion and location settings."],
      },
      Display: {
        changes: [
          { action: "Switch on", item: "Optimised targeting", to: "On, so Google can reach beyond the chosen audiences" },
          { action: "Add", item: "Image sizes and responsive display ads", to: "All main sizes, square and landscape" },
        ],
        cause: "the audiences or placements chosen are too small to spend the budget",
        actions: ["Turn on optimised targeting.", "Add more audience segments or remove restrictive placement lists.", "Make sure ads exist in all main image sizes."],
      },
      "Demand Gen": {
        changes: [
          { action: "Broaden", item: "Audiences", to: "Add lookalike segments (narrow → balanced) and optimised targeting" },
          { action: "Add", item: "Creatives", to: "Video plus square and portrait images" },
        ],
        cause: "the audiences are too narrow or there are too few creatives for YouTube, Discover and Gmail",
        actions: ["Widen lookalikes and switch on optimised targeting.", "Add video and portrait image creatives so every placement can serve."],
      },
      Video: {
        changes: [
          { action: "Broaden", item: "Audiences and placements", to: "Fewer exclusions; add custom segments" },
          { action: "Add", item: "Video lengths", to: "6s bumper, 15s and 30s cuts" },
        ],
        cause: "the audience or inventory is too narrow for YouTube to spend the budget",
        actions: ["Remove narrow placement lists and add custom segments.", "Add shorter cuts so more ad slots can be used."],
      },
    };
    const plan = byType[c.channel] ?? { changes: [{ action: "Check", item: "Targeting and bids", to: "Wide enough to spend the budget" }], cause: "targeting or bids are too narrow", actions: ["Widen targeting or raise bids in small steps."] };
    out.push({
      rule: "underspend",
      changes: plan.changes,
      category: rankBound ? "Bidding" : c.channel === "Search" ? "Keywords" : "Audience",
      severity: "medium",
      title: `Spends only ${pct(util * 100, 0)} of its ${money(c.dailyBudget)} daily budget`,
      diagnosis: `The campaign spends ${money(t7.spend / 7)} a day of ${money(c.dailyBudget)}; ${plan.cause}.`,
      why: "Unspent budget is approved money not working, and the client sees fewer results than they paid for. The fix depends on what is limiting delivery for this campaign type.",
      actions: plan.actions,
      watch: "Daily spend should reach 85% of budget within a week without cost per result rising more than 15%.",
      impact: `≈ ${money(c.dailyBudget * (1 - util) * 30)} / month of budget put to work`,
      impactValue: c.dailyBudget * (1 - util) * 30 * 0.4,
      confidence: "Medium",
      effort: "30 min",
      evidence: [
        { label: "Budget used (7d)", value: pct(util * 100, 0) },
        ...(c.channel === "Search" ? [{ label: "Lost IS (rank)", value: s.lostIsRank !== undefined ? `${s.lostIsRank}%` : "–" }] : []),
      ],
    });
  }

  // --- 5f. Performance Max: asset group strength and coverage.
  const groupsPm = c.entities?.assetGroups ?? [];
  if (google && c.channel === "Performance Max" && groupsPm.length) {
    const changes: Change[] = [];
    for (const g of groupsPm.filter((g) => g.strength === "POOR" || g.strength === "AVERAGE").sort((a, b) => b.cost - a.cost)) {
      changes.push({ action: "Add assets", item: `Asset group "${g.name}"`, from: `Ad strength ${STRENGTH[g.strength!]}`, to: "Excellent: 15 headlines, 5 long headlines, 5+ images, 1+ video", note: `${money(g.cost)} · ${g.conversions} conv.` });
    }
    const cpaPm = t30.conversions > 0 ? t30.spend / t30.conversions : 0;
    for (const g of groupsPm.filter((g) => g.conversions === 0 && cpaPm > 0 && g.cost >= cpaPm * 2)) {
      changes.push({ action: "Pause or rework", item: `Asset group "${g.name}"`, from: `${money(g.cost)} with 0 conversions`, to: "Paused, or new assets and a better-matched final URL" });
    }
    if (groupsPm.length === 1 && t30.spend >= 20000) {
      changes.push({ action: "Add asset groups", item: c.name, from: "1 asset group for everything", to: "One asset group per product category or service, each with its own landing page" });
    }
    if (changes.length) {
      out.push({
        rule: "pmax-assets",
        changes,
        category: "Creative",
        severity: changes.some((ch) => ch.action === "Pause or rework") ? "high" : "medium",
        title: `Performance Max asset groups need work`,
        diagnosis: `${groupsPm.length} asset group${groupsPm.length > 1 ? "s" : ""} checked. Weak ad strength limits where Performance Max can show, and one asset group for many products means one message for every audience.`,
        why: "Performance Max builds ads from your assets for Search, YouTube, Display, Discover, Gmail and Maps. Missing images or videos lock it out of placements, and Google fills gaps with auto-generated assets you do not control.",
        actions: [
          "Bring every asset group to Good or Excellent ad strength: all headline slots, 5+ images in square and landscape, and at least one real video.",
          "Split by product category or service so each asset group has matching assets, signals and a landing page.",
          "Pause asset groups that spend twice the campaign's cost per result without converting.",
        ],
        watch: "Ad strength updates immediately; judge results after 2–3 weeks of learning.",
        impact: "Wider reach and better-matched ads",
        impactValue: t30.spend * 0.12,
        confidence: "Medium",
        effort: "Half a day",
        evidence: [
          { label: "Asset groups", value: String(groupsPm.length) },
          { label: "Poor / average strength", value: String(groupsPm.filter((g) => g.strength === "POOR" || g.strength === "AVERAGE").length) },
        ],
      });
    }
  }

  // --- 5g. Display, Video and Demand Gen: placements that spend without converting.
  const places = c.entities?.placements ?? [];
  if (google && places.length && t30.spend > 0) {
    const cpaP = t30.conversions > 0 ? t30.spend / t30.conversions : Infinity;
    const avgCtr = ctrOf({ clicks: sum(places, (p) => p.clicks), impressions: sum(places, (p) => p.impressions) });
    const bad = places
      .filter((p) => p.conversions === 0 && p.cost >= Math.max(300, Math.min(cpaP, t30.spend * 0.05)))
      .map((p) => ({ p, accidental: /app/i.test(p.type) || (avgCtr > 0 && ctrOf(p) > avgCtr * 3) }))
      .sort((a, b) => b.p.cost - a.p.cost)
      .slice(0, 10);
    const lost = sum(bad, (b) => b.p.cost);
    if (bad.length && lost >= t30.spend * 0.05) {
      out.push({
        rule: "placements",
        changes: bad.map(({ p, accidental }) => ({
          action: "Exclude placement",
          item: p.name,
          from: `${p.type} · CTR ${pct(ctrOf(p) * 100, 2)}`,
          to: "Excluded",
          note: `${accidental ? "Likely accidental clicks · " : ""}${money(p.cost)} · ${p.clicks} clicks · 0 conversions`,
        })),
        category: "Audience",
        severity: lost >= t30.spend * 0.2 ? "high" : "medium",
        title: `${money(lost)} went to ${bad.length} placement${bad.length > 1 ? "s" : ""} that never converted`,
        diagnosis: `Over 30 days, ${pct((lost / t30.spend) * 100, 0)} of this campaign's spend went to the sites, apps and channels listed, with no conversions. Mobile apps and placements with unusually high CTR usually mean accidental taps.`,
        why: `${c.channel} campaigns buy across millions of sites and apps. Without exclusions, a few low-quality placements can take a large share of the budget and teach the bidder the wrong audience.`,
        actions: [
          "Exclude the placements listed at campaign level (or in an account-level exclusion list).",
          "Exclude the 'Mobile app' category if apps keep appearing here.",
          "Review the placement report monthly.",
        ],
        watch: "Cost per result should improve within two weeks with similar conversion volume.",
        impact: `≈ ${money(lost * 0.8)} / month redirected`,
        impactValue: lost * 0.8,
        confidence: "High",
        effort: "15 min",
        evidence: [
          { label: "Spend on these (30d)", value: money(lost) },
          { label: "Share of spend", value: pct((lost / t30.spend) * 100, 0) },
        ],
      });
    }
  }

  // --- 5h. Video: are people watching?
  if (google && c.channel === "Video" && s.viewRate !== undefined && s.viewRate < 15 && t30.impressions >= 5000) {
    out.push({
      rule: "video-view-rate",
      changes: [
        { action: "Re-cut", item: "First 5 seconds of each video", from: `${s.viewRate}% view rate`, to: "Brand, product and offer shown before the skip button" },
        { action: "Add", item: "Shorter cuts", to: "6s bumper and 15s versions" },
      ],
      category: "Creative",
      severity: "medium",
      title: `Only ${s.viewRate}% of people watch the video ad`,
      diagnosis: `${s.viewRate}% of impressions became views over 30 days. Skippable in-stream ads usually reach 15–30%.`,
      why: "A low view rate means most people skip before the message lands. Each view also costs more because YouTube rewards ads that people choose to watch.",
      actions: [
        "Show the brand and the main benefit in the first 5 seconds.",
        "Add captions: many people watch on mute.",
        "Test 6s and 15s versions alongside the long cut.",
      ],
      watch: "View rate above 20% and lower cost per view within two weeks.",
      impact: "More of the audience sees the message",
      impactValue: t30.spend * 0.15,
      confidence: "Medium",
      effort: "Video re-edit",
      evidence: [{ label: "View rate (30d)", value: `${s.viewRate}%` }],
    });
  }

  const manual = /Manual CPC|Maximise clicks|Enhanced/i.test(c.bidStrategy);
  const smart = /Maximise conversions|Maximise conversion value|Target CPA|Target ROAS/i.test(c.bidStrategy);
  if (google && manual && t30.conversions >= 15) {
    out.push({
      rule: "bid-strategy-upgrade",
      changes: [{ action: "Switch", item: "Bid strategy", from: c.bidStrategy, to: "Maximise conversions", note: `${Math.round(t30.conversions)} ${unit} in 30 days is enough for smart bidding` }],
      category: "Bidding",
      severity: "medium",
      title: `Move to Maximise conversions — ${Math.round(t30.conversions)} ${unit} a month is enough data`,
      diagnosis: `The campaign is on ${c.bidStrategy} but records ${Math.round(t30.conversions)} ${unit} a month. With that much signal, Google's bidder can price each search by its chance of converting, which manual bids cannot.`,
      why: "Manual and click-based bidding pays the same for a search that converts at 15% and one at 1%. Smart bidding shifts spend to the searches, times and devices that convert.",
      actions: ["Switch the bid strategy to Maximise conversions.", "After 30 conversions on the new strategy, add a target CPA about 10% above the actual cost per result.", "Do not change budgets or keywords during the first 2 weeks."],
      watch: "Expect 1–2 weeks of learning; judge on cost per result over 30 days.",
      impact: "≈ 10–20% lower cost per result once learning ends",
      impactValue: t30.spend * 0.15,
      confidence: "Medium",
      effort: "5 min",
      evidence: [{ label: "Conversions (30d)", value: String(Math.round(t30.conversions)) }, { label: "Current bidding", value: c.bidStrategy }],
    });
  } else if (google && smart && !c.target && t30.conversions >= 30) {
    const tcpa = round(cpa30 * 1.1, 10);
    out.push({
      rule: "add-target",
      changes: [{ action: "Add", item: c.objective === "sales" ? "Target ROAS" : "Target CPA", to: c.objective === "sales" ? x(roas30 * 0.9) : money(tcpa), note: `Actual over 30 days: ${c.objective === "sales" ? x(roas30) : money(cpa30)}` }],
      category: "Bidding",
      severity: "opportunity",
      title: `Add a ${c.objective === "sales" ? "target ROAS" : "target CPA"} to keep cost per result in check`,
      diagnosis: `The campaign has ${Math.round(t30.conversions)} ${unit} in 30 days on ${c.bidStrategy} with no target, so nothing stops cost per result rising as the budget grows.`,
      why: "Without a target the bidder spends the whole budget on the most conversions it can find, whatever each costs. A target set just above today's actual protects efficiency without choking volume.",
      actions: [`Set the target at ${c.objective === "sales" ? x(roas30 * 0.9) : money(tcpa)}, about 10% looser than today's actual.`, "Tighten it in 10–15% steps every two weeks if volume holds."],
      watch: "Volume should hold within 10% in the first two weeks.",
      impact: "Cost per result protected as budget grows",
      impactValue: t30.spend * 0.05,
      confidence: "Medium",
      effort: "5 min",
      evidence: [{ label: "Conversions (30d)", value: String(Math.round(t30.conversions)) }, { label: c.objective === "sales" ? "ROAS (30d)" : "Cost / result", value: c.objective === "sales" ? x(roas30) : money(cpa30) }],
    });
  } else if (google && smart && t30.conversions >= 1 && t30.conversions < 10 && activeDays >= 21 && t30.spend >= 5000) {
    out.push({
      rule: "too-little-data",
      changes: [{ action: "Consider", item: "Bid strategy", from: c.bidStrategy, to: "Maximise clicks with a max CPC cap, or merge with a similar campaign", note: `${Math.round(t30.conversions)} ${unit} in 30 days` }],
      category: "Bidding",
      severity: "medium",
      title: `Only ${Math.round(t30.conversions)} ${unit} in 30 days — too few for ${c.bidStrategy}`,
      diagnosis: `Smart bidding needs roughly 15–30 conversions a month per campaign to learn. With ${Math.round(t30.conversions)}, it is bidding on very little information.`,
      why: "With thin data the bidder swings between overbidding and stalling. Either give it more conversions (merge campaigns, count calls) or bid on clicks with a cap until volume grows.",
      actions: ["First make sure calls and form fills are all counted as conversions.", "If volume stays this low, merge with a similar campaign or switch to Maximise clicks with a max CPC cap."],
      watch: "Steadier daily spend and cost per click within two weeks.",
      impact: "More stable delivery",
      impactValue: t30.spend * 0.08,
      confidence: "Medium",
      effort: "15 min",
      evidence: [{ label: "Conversions (30d)", value: String(Math.round(t30.conversions)) }, { label: "Spend (30d)", value: money(t30.spend) }],
    });
  }

  if (google && (s.lostIsRank ?? 0) >= 30 && (s.qualityScore ?? 0) >= 7 && efficient) {
    out.push({
      rule: "rank-bid",
      changes: c.target
        ? [targetChange(c, c.target.kind === "roas" ? Math.round(c.target.value * 0.9 * 10) / 10 : round(c.target.value * 1.1, 10), `Losing ${s.lostIsRank}% of impressions to rank`)]
        : [{ action: "Raise", item: "Bids", to: "+10–15%", note: `Losing ${s.lostIsRank}% of impressions to rank with QS ${s.qualityScore}/10` }],
      category: "Bidding",
      severity: "medium",
      title: `Losing ${s.lostIsRank}% of auctions on bid, with good quality and good results`,
      diagnosis: `Quality score is ${s.qualityScore}/10 and cost per result is in line with the account, yet ${s.lostIsRank}% of impressions are lost to ad rank. Here the limit is the bid, not relevance.`,
      why: "With strong quality each extra rupee of bid buys position cheaply. This is profitable volume being left to competitors.",
      actions: ["Raise bids (or loosen the target) by about 10%.", "Re-check after 7 days and repeat if cost per result holds."],
      watch: "Impression share up, cost per result within 15% of today.",
      impact: `≈ +${Math.round(t30.conversions * 0.15)} ${unit} / month`,
      impactValue: t30.spend * 0.12,
      confidence: "Medium",
      effort: "5 min",
      evidence: [{ label: "Lost IS (rank)", value: `${s.lostIsRank}%` }, { label: "Quality score", value: `${s.qualityScore}/10` }],
    });
  }

  // --- 5c. Ad copy: low CTR ads, weak ad strength, single-ad groups, keywords missing from headlines.
  if (google && c.channel === "Search" && (ads.length || kws.length)) {
    const copy = adCopyChanges(ads, kws);
    const ctrBelow = belowShare(kws, "expectedCtr");
    const relBelow = belowShare(kws, "adRelevance");
    if (copy.length && (copy.length >= 2 || ctrBelow >= 0.25 || relBelow >= 0.25)) {
      const ctr = ctrOf({ clicks: sum(ads, (a) => a.clicks), impressions: sum(ads, (a) => a.impressions) }) || metric(t30, "ctr");
      out.push({
        rule: "ad-copy",
        changes: copy,
        category: "Creative",
        severity: ctrBelow >= 0.4 || relBelow >= 0.4 ? "high" : "medium",
        title: `Ad copy is holding back CTR and quality score`,
        diagnosis: `Campaign CTR is ${pct(ctr * 100, 2)}. Google rates expected CTR below average on ${pct(ctrBelow * 100, 0)} of keyword spend and ad relevance below average on ${pct(relBelow * 100, 0)}.${ads.length ? ` ${ads.length} active responsive search ads were checked.` : ""}`,
        why: "Expected CTR and ad relevance are two of the three parts of quality score. Ads that do not repeat what was searched get fewer clicks and a higher cost per click for the same position.",
        actions: [
          "Rewrite the ads listed above: put the searched service in the first headline and pin it.",
          "Give each ad 12–15 headlines covering service, location, trust (years, doctors, reviews) and the offer or next step.",
          "Run two ads per ad group with different angles and keep the better one after 4 weeks.",
          "Match descriptions to the landing page so the click lands on what the ad promised.",
        ],
        watch: "CTR should rise within two weeks; quality score components update in 1–2 weeks.",
        impact: "≈ 10–20% more clicks for the same spend",
        impactValue: t30.spend * 0.12,
        confidence: "Medium",
        effort: "2 hours",
        evidence: [
          { label: "CTR (30d)", value: pct(ctr * 100, 2) },
          { label: "Expected CTR below avg.", value: `${pct(ctrBelow * 100, 0)} of spend` },
          { label: "Ad relevance below avg.", value: `${pct(relBelow * 100, 0)} of spend` },
        ],
      });
    }

    // --- 5d. Landing page relevance from quality score, and one page serving several themes.
    const lpBelow = belowShare(kws, "landingPage");
    const brand = brandTokens(client.name);
    const groupTheme = new Map<string, string>();
    for (const t of themes(kws, brand)) for (const k of t.keywords) groupTheme.set(k.adGroup, groupTheme.get(k.adGroup) ?? themeLabel(t));
    const byUrl = new Map<string, Set<string>>();
    for (const a of ads) if (a.finalUrl && groupTheme.get(a.adGroup)) (byUrl.get(a.finalUrl) ?? byUrl.set(a.finalUrl, new Set()).get(a.finalUrl)!).add(groupTheme.get(a.adGroup)!);
    const shared = [...byUrl].filter(([, set]) => set.size >= 2);
    if (lpBelow >= 0.25 || shared.length) {
      out.push({
        rule: "landing-page",
        changes: [
          ...kws.filter((k) => k.landingPage === "below").slice(0, 6).map((k) => ({ action: "Fix landing page", item: `${k.text} (${k.match.toLowerCase()})`, from: "Landing page experience below average", to: `A page about "${k.text}" with call and form above the fold`, note: `${money(k.cost)} · QS ${k.qualityScore ?? "–"}/10` })),
          ...shared.map(([url, set]) => ({ action: "Split landing page", item: url, from: `One page for ${[...set].join(", ")}`, to: "One page per service, each named in its headline" })),
        ],
        category: "Landing page",
        severity: lpBelow >= 0.5 ? "high" : "medium",
        title: lpBelow >= 0.25 ? `Landing page experience is below average on ${pct(lpBelow * 100, 0)} of keyword spend` : "Several services send clicks to the same page",
        diagnosis: `${lpBelow >= 0.25 ? `Google rates the landing page below average for keywords carrying ${pct(lpBelow * 100, 0)} of spend. ` : ""}${shared.length ? `${shared.length} landing page${shared.length > 1 ? "s serve" : " serves"} ads for different services, so the page cannot match what each person searched.` : ""}`,
        why: "Landing page experience is the third part of quality score and the biggest driver of conversion rate. A page that names the exact service searched, loads fast on mobile and makes calling easy converts several times better than a general page.",
        actions: [
          "Give each service its own page: the service in the headline, doctors or proof, a call button and a 3-field form.",
          "Get mobile load time under 3 seconds (compress images, remove unused scripts).",
          "Point each ad group's ads at its matching page.",
        ],
        watch: "Landing page rating updates in 1–2 weeks; conversion rate should rise first.",
        impact: "≈ 15–30% higher conversion rate",
        impactValue: t30.spend * 0.2,
        confidence: "Medium",
        effort: "Dev work",
        evidence: [
          { label: "Landing page below avg.", value: `${pct(lpBelow * 100, 0)} of spend` },
          { label: "Pages shared by services", value: String(shared.length) },
        ],
      });
    }

    // --- 5e. Structure: ad groups mixing services, brand mixed with generic.
    const structure: Change[] = [];
    const groups = new Map<string, KeywordStat[]>();
    for (const k of kws) (groups.get(k.adGroup) ?? groups.set(k.adGroup, []).get(k.adGroup)!).push(k);
    for (const [group, list] of groups) {
      const cost = sum(list, (k) => k.cost);
      const big = themes(list, brand).filter((t) => t.cost >= cost * 0.1 && t.name !== "general" && t.name !== "brand");
      if (big.length >= 2 && big[0].cost <= cost * 0.85 && cost >= 1000) {
        structure.push({ action: "Split ad group", item: `"${group}"`, from: `${list.length} keywords, ${big.length} services mixed`, to: big.map((t) => `${themeLabel(t)} (${t.keywords.length} kw)`).join(" · "), note: `${money(cost)} in 30 days` });
      } else if (list.length > 25) {
        structure.push({ action: "Split ad group", item: `"${group}"`, from: `${list.length} keywords`, to: "Smaller ad groups of 5–15 closely related keywords" });
      }
    }
    const all = themes(kws, brand);
    const brandTheme = all.find((t) => t.name === "brand");
    const total = sum(kws, (k) => k.cost);
    if (brandTheme && total > 0 && brandTheme.cost >= total * 0.1 && brandTheme.cost <= total * 0.9) {
      structure.push({ action: "Move", item: `${brandTheme.keywords.length} brand keyword${brandTheme.keywords.length === 1 ? "" : "s"}`, from: `Mixed into "${c.name}"`, to: "Their own Brand campaign with its own budget", note: `${pct((brandTheme.cost / total) * 100, 0)} of keyword spend` });
    }
    const services = all.filter((t) => t.name !== "brand" && t.name !== "general" && t.cost >= total * 0.15);
    const cpas = services.map((t) => sum(t.keywords, (k) => k.cost) / Math.max(0.5, sum(t.keywords, (k) => k.conversions)));
    if (services.length >= 3 && Math.max(...cpas) >= Math.min(...cpas) * 2 && sum(kws, (k) => k.conversions) >= 5) {
      structure.push({ action: "Split campaign", item: `"${c.name}"`, from: `${services.length} services sharing one budget`, to: services.map((t, i) => `${themeLabel(t)} (${money(cpas[i])}/result)`).join(" · ") });
    }
    // Keyword Planner research, compared with what the campaign already has.
    const ideas = c.entities?.keywordIdeas ?? [];
    const research = ideas.length >= 5 ? proposeStructure(kws, ideas, brand) : null;
    if (research) {
      for (const g of research.groups) {
        const what = `${count(g.searches)} searches/mo${g.bid ? ` · bid ${g.bid}` : ""}`;
        const list = (xs: string[], n = 4) => xs.slice(0, n).join(", ") + (xs.length > n ? ` +${xs.length - n} more` : "");
        if (g.status === "new") structure.push({ action: "Create ad group", item: g.name, from: "Not covered by any keyword", to: list(g.add), note: what });
        if (g.status === "expand") structure.push({ action: "Add keywords", item: g.from.length ? `Ad group "${g.from[0]}"` : g.name, from: `${g.existing.length} keyword${g.existing.length === 1 ? "" : "s"} today`, to: list(g.add), note: what });
      }
    }
    const fromResearch = structure.some((ch) => ch.action === "Create ad group" || ch.action === "Add keywords");
    if (structure.length) {
      const onlyBrand = structure.every((ch) => ch.action === "Move");
      const mixedServices = structure.some((ch) => ch.action === "Split ad group" || ch.action === "Split campaign");
      const newGroups = research?.groups.filter((g) => g.status === "new") ?? [];
      const missing = research ? Math.round((1 - research.coverage) * 100) : 0;
      out.push({
        rule: "structure",
        changes: structure,
        structure: research?.groups,
        category: "Structure",
        severity: research && research.coverage < 0.5 && newGroups.length >= 2 ? "high" : "medium",
        title: fromResearch
          ? newGroups.length
            ? `Keyword research found ${newGroups.length} searched service${newGroups.length === 1 ? "" : "s"} this campaign does not cover`
            : "Keyword research shows searched keywords missing from this campaign"
          : onlyBrand
            ? "Brand keywords are mixed into a non-brand campaign"
            : mixedServices ? "Campaign structure mixes services that need their own ads and budgets" : "Ad groups are too large to match ads to searches",
        diagnosis: fromResearch
          ? `Keyword Planner shows about ${count(research!.researched)} searches a month for what this campaign sells, in its own locations. Its current keywords reach ${pct(research!.coverage * 100, 0)} of them${newGroups.length ? `; ${newGroups.map((g) => g.name).slice(0, 3).join(", ")}${newGroups.length > 3 ? " and more" : ""} ${newGroups.length === 1 ? "has" : "have"} no keywords at all` : ""}.`
          : onlyBrand
            ? `Brand searches carry ${structure[0].note ?? "part of the keyword spend"} in this campaign. They convert far more cheaply than searches for the service, so they flatter its results and hide how the non-brand keywords really perform.`
            : `Keywords for different services share ad groups or a budget, so one ad and one landing page have to serve them all, and the budget drifts to whichever service is cheapest to click rather than most valuable.`,
        why: fromResearch
          ? "Searches with no matching keyword either go to competitors or match loosely to the wrong ad group, where the ad and landing page do not answer them. One ad group per service, built from what people actually search, gives each search a matching ad and page."
          : "One service per ad group lets the ad and page say exactly what was searched, which lifts CTR, quality score and conversion rate. Separate campaigns for services with very different costs let you fund each by its value.",
        actions: [
          ...(fromResearch ? ["Review the proposed structure: drop any service the client does not offer before building it."] : []),
          "Create one ad group per service shown above, with the listed keywords in phrase or exact match.",
          "Write ads and choose a landing page for each new ad group.",
          "Keep brand keywords in their own campaign so they do not hide how generic search performs.",
          ...(fromResearch ? ["Start new ad groups at the low end of the suggested bid range and raise them once they convert."] : []),
          "Pause the old ad group only once the new ones are serving.",
        ],
        watch: fromResearch
          ? "Impression share and conversions should grow within 2–4 weeks as the new ad groups gather data; check their search terms after week one."
          : "CTR and quality score should improve within 2–3 weeks of the new ad groups going live.",
        impact: fromResearch ? `Reach the ${missing}% of searches not covered today` : "Higher CTR and quality score; clearer budget control",
        impactValue: t30.spend * (fromResearch ? Math.max(0.1, (1 - research!.coverage) * 0.4) : 0.1),
        confidence: fromResearch ? "Medium" : "Medium",
        effort: fromResearch ? "1 day" : "Half a day",
        evidence: research
          ? [
              { label: "Monthly searches researched", value: count(research.researched) },
              { label: "Covered today", value: pct(research.coverage * 100, 0) },
              { label: "New ad groups", value: String(newGroups.length) },
              { label: "Keyword ideas read", value: String(ideas.length) },
            ]
          : [
              { label: "Ad groups", value: String(groups.size) },
              { label: "Services found", value: String(services.length || all.filter((t) => t.name !== "general" && t.name !== "brand" && t.cost >= total * 0.1).length) },
            ],
      });
    }
  }

  // --- 5h. Audiences: first-party lists, in-market segments and a custom segment built from keyword research.
  const aud = client.audiences;
  if (google && aud) {
    const brandA = brandTokens(client.name);
    const uses = c.entities?.audiences;
    const research = peers.flatMap((p) => p.entities?.keywordIdeas ?? []);
    const terms = customSegmentTerms(research, peers.flatMap((p) => p.entities?.keywordStats ?? []), brandA, 8);
    const sizeOf = (l: { searchSize?: number; displaySize?: number }, search: boolean) => (search ? l.searchSize : l.displaySize ?? l.searchSize);
    const fits1p = (search: boolean) =>
      aud.lists
        .filter((l) => l.kind !== "Lookalike" && (sizeOf(l, search) === undefined || sizeOf(l, search)! >= (search ? 1000 : 100)))
        .sort((a, b) => (a.kind === "Customer list" ? -1 : 0) - (b.kind === "Customer list" ? -1 : 0) || (sizeOf(b, search) ?? 0) - (sizeOf(a, search) ?? 0));
    const sized = (l: { searchSize?: number; displaySize?: number }, search: boolean) => (sizeOf(l, search) ? `${count(sizeOf(l, search)!)} people` : "size not reported");
    const usedNames = new Set((uses ?? []).map((u) => u.name.toLowerCase()));
    const custom = terms.length ? `Custom segment: people who searched ${terms.slice(0, 4).join(", ")}${terms.length > 4 ? "…" : ""}` : null;

    // Performance Max, Demand Gen, Display and Video: audiences steer who sees the ads.
    if (c.channel !== "Search" && c.channel !== "Shopping") {
      const lists = fits1p(false).slice(0, 2);
      const signal = [...lists.map((l) => `"${l.name}"`), ...(custom ? [custom.replace("Custom segment: ", "custom segment of ")] : []), ...aud.inMarket.slice(0, 2).map((n) => `in-market "${n}"`)];
      const changes: Change[] = [];
      if (c.channel === "Performance Max") {
        for (const g of (c.entities?.assetGroups ?? []).filter((g) => g.audienceSignals === 0).sort((a, b) => b.cost - a.cost)) {
          changes.push({ action: "Add audience signal", item: `Asset group "${g.name}"`, from: "No audience signal", to: signal.slice(0, 3).join(" + ") || "Your customer list and website visitors", note: `${money(g.cost)} · ${g.conversions} conv. in 30 days` });
        }
        for (const g of (c.entities?.assetGroups ?? []).filter((g) => g.searchThemes === 0 && terms.length).sort((a, b) => b.cost - a.cost).slice(0, 3)) {
          changes.push({ action: "Add search themes", item: `Asset group "${g.name}"`, from: "No search themes", to: terms.slice(0, 5).join(", ") });
        }
      } else if (uses) {
        const kinds = new Set(uses.map((u) => u.kind));
        if (!kinds.has("First-party")) for (const l of lists) changes.push({ action: "Add audience", item: l.name, from: "Not used", to: `${l.kind} · ${sized(l, false)}` });
        if (!kinds.has("Custom segment") && custom) changes.push({ action: "Add audience", item: "Custom segment from keyword research", from: "Not used", to: terms.slice(0, 5).join(", ") });
        if (!kinds.has("Interest")) for (const n of aud.inMarket.slice(0, 3).filter((n) => !usedNames.has(n.toLowerCase()))) changes.push({ action: "Add audience", item: `In-market: ${n}`, from: "Not used", to: "Added" });
        const cpaU = t30.conversions > 0 ? t30.spend / t30.conversions : Infinity;
        for (const u of uses.filter((u) => u.conversions === 0 && u.cost >= Math.max(500, Math.min(cpaU * 2, t30.spend * 0.25)))) {
          changes.push({ action: "Remove audience", item: u.name, from: `${money(u.cost)} · ${u.clicks} clicks · 0 conv.`, to: "Removed, or replaced with one of the audiences above" });
        }
      }
      if (changes.length) {
        const noSignal = changes.filter((ch) => ch.action === "Add audience signal").length;
        out.push({
          rule: "audiences",
          changes,
          category: "Audience",
          severity: noSignal || changes.some((ch) => ch.action === "Remove audience") ? "high" : "medium",
          title: c.channel === "Performance Max"
            ? noSignal ? `${noSignal} asset group${noSignal === 1 ? " has" : "s have"} no audience signal` : "Asset groups have no search themes"
            : uses && !uses.length ? "This campaign targets no audience" : "Audiences need tightening",
          diagnosis: c.channel === "Performance Max"
            ? `Without signals, Performance Max starts from scratch and spends its learning budget finding buyers. The account has ${aud.lists.length} first-party list${aud.lists.length === 1 ? "" : "s"}${aud.inMarket.length ? ` and Google has in-market segments for ${aud.inMarket.slice(0, 2).join(" and ")}` : ""}.`
            : `${uses?.length ? `${uses.length} audience${uses.length === 1 ? "" : "s"} in use` : "No audiences in use"}. ${c.channel} reaches people by who they are, not what they search, so the audience decides who sees the ads.`,
          why: "Your own customers and site visitors, people actively in the market for the service, and people who searched for it recently are the likeliest to convert. Starting from them shortens learning and keeps spend off people who will never buy.",
          actions: [
            "Upload or refresh the customer list (Customer Match) and keep website visitor lists collecting through the Google tag.",
            c.channel === "Performance Max" ? "Add the suggested signal to each asset group: first-party list first, then the custom segment and in-market segments." : "Add the suggested audiences; keep optimised targeting on so Google can expand from them.",
            "Build the custom segment from the researched searches listed above.",
            "Remove audiences that spend without converting once they have had two weeks.",
          ],
          watch: "Signals guide rather than restrict; judge cost per result after 2–3 weeks of learning.",
          impact: "Faster learning and less spend on unlikely buyers",
          impactValue: t30.spend * 0.1,
          confidence: "Medium",
          effort: "1 hour",
          evidence: [
            { label: "First-party lists", value: String(aud.lists.length) },
            { label: "Audiences in use", value: uses ? String(uses.length) : "–" },
            { label: "Matching in-market segments", value: String(aud.inMarket.length) },
          ],
        });
      }
    }

    // Search: observe audiences to learn who converts, then bid by it.
    if (c.channel === "Search" && uses) {
      const changes: Change[] = [];
      for (const l of fits1p(true).filter((l) => !usedNames.has(l.name.toLowerCase())).slice(0, 3)) {
        changes.push({ action: "Add in observation", item: l.name, from: "Not observed", to: `${l.kind} · ${sized(l, true)}` });
      }
      for (const n of aud.inMarket.slice(0, 2).filter((n) => !usedNames.has(n.toLowerCase()))) {
        changes.push({ action: "Add in observation", item: `In-market: ${n}`, from: "Not observed", to: "Observation (no reach limit)" });
      }
      const cpaS = t30.conversions > 0 ? t30.spend / t30.conversions : 0;
      for (const u of uses.filter((u) => u.conversions >= 3 && cpaS > 0)) {
        const cpaA = u.cost / u.conversions;
        if (cpaA <= cpaS * 0.7) changes.push({ action: "Raise bid adjustment", item: u.name, from: `${money(cpaA)}/result vs ${money(cpaS)} campaign`, to: "+20%", note: `${u.conversions} conv. in 30 days` });
        else if (cpaA >= cpaS * 1.6 && u.cost >= cpaS * 2) changes.push({ action: "Lower bid adjustment", item: u.name, from: `${money(cpaA)}/result vs ${money(cpaS)} campaign`, to: "−30%", note: `${u.conversions} conv. in 30 days` });
      }
      if (changes.length) {
        const bids = changes.filter((ch) => ch.action.endsWith("bid adjustment")).length;
        out.push({
          rule: "search-audiences",
          changes,
          category: "Audience",
          severity: bids ? "medium" : "opportunity",
          title: bids ? "Some audiences convert at a very different cost: adjust their bids" : "Observe your own audiences on this Search campaign",
          diagnosis: `${uses.length ? `${uses.length} audience${uses.length === 1 ? " is" : "s are"} observed today` : "No audiences are observed"}. Observing adds no reach limit; it shows how past visitors, customers and in-market searchers convert compared with everyone else.`,
          why: "People who already know the business usually convert at a much lower cost. Once that shows in the data, a bid adjustment (or Smart Bidding, which uses it automatically) wins more of their searches.",
          actions: [
            "Add the listed audiences to the campaign in Observation mode, never Targeting.",
            "After 2–4 weeks, compare cost per result by audience in Audiences → Segments.",
            "With manual or enhanced bidding, raise bids for audiences that convert cheaply; Smart Bidding adjusts on its own.",
          ],
          watch: "Observation changes nothing on day one; read audience results after 2–4 weeks.",
          impact: bids ? "Lower cost per result on returning visitors" : "Know which audiences convert, at no cost",
          impactValue: t30.spend * (bids ? 0.06 : 0.02),
          confidence: bids ? "Medium" : "Low",
          effort: "20 minutes",
          evidence: [
            { label: "Lists usable on Search", value: String(fits1p(true).length) },
            { label: "Audiences observed", value: String(uses.length) },
          ],
        });
      }
    }
  }

  // --- 6. PMax leaning on brand demand.
  if (c.channel === "Performance Max" && (s.brandSharePct ?? 0) >= 35) {
    const nonBrandRoas = roas30 * (1 - s.brandSharePct! / 100) / (1 - (s.brandSharePct! / 100) * 0.35);
    out.push({
      rule: "pmax-brand",
      changes: [
        { action: "Add brand exclusion", item: "Brand list on this campaign", to: [...new Set([client.name.toLowerCase(), client.name.split(" ")[0].toLowerCase(), client.name.split(" ")[0].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")])].map((t) => `"${t}"`).join(", "), note: `${s.brandSharePct}% of conversions are brand searches` },
        ...(c.target ? [targetChange(c, Math.round(c.target.value * 0.85 * 10) / 10, "So it can still spend without the brand conversions")] : []),
      ],
      category: "Structure",
      severity: "high",
      title: `${s.brandSharePct}% of PMax conversions are brand searches — real ROAS is lower than reported`,
      diagnosis: `PMax reports ${x(roas30)} ROAS, but ${s.brandSharePct}% of its conversions come from people already searching for the brand. Strip those out and incremental ROAS is closer to ${x(nonBrandRoas)}.`,
      why: "Brand queries convert whoever serves the ad. When PMax harvests them it looks efficient, absorbs budget, and starves genuine prospecting. Decisions made on the blended number will over-invest in a campaign that is partly taking credit for demand you already had.",
      actions: [
        "Apply a brand exclusion list to the PMax campaign.",
        "Let the dedicated Brand Search campaign pick up that traffic at a controlled bid.",
        "Lower the PMax tROAS target by about 15% at the same time, so it can still spend once the easy conversions are gone.",
        "Re-read PMax performance after 14 days on non-brand terms only.",
      ],
      watch: "Reported PMax ROAS will drop — that is the point. Judge on account-level revenue and on new-customer share, which should hold or improve.",
      impact: "Truer read on ~" + money(t30.spend) + " / month of spend",
      impactValue: t30.spend * (s.brandSharePct! / 100) * 0.4,
      confidence: "High",
      effort: "15 min",
      evidence: [
        { label: "Brand share of conversions", value: `${s.brandSharePct}%` },
        { label: "Reported ROAS", value: x(roas30) },
        { label: "Est. non-brand ROAS", value: x(nonBrandRoas) },
      ],
    });
  }

  // --- Meta-specific
  if (c.platform === "meta") {
    const ctrNow = metric(t7, "ctr");
    const ctrBefore = metric(prior21, "ctr");
    const ctrDrop = ctrBefore > 0 ? (1 - ctrNow / ctrBefore) * 100 : 0;
    const fatigued = (s.frequency7d ?? 0) >= 3.2 && ctrDrop >= 15 && c.objective !== "awareness";

    // 7. Creative fatigue.
    if (fatigued) {
      const cpaNow = metric(t7, "cpa");
      const cpaBefore = metric(prior21, "cpa");
      out.push({
        rule: "fatigue",
      changes: fatigueChanges(c),
        category: "Creative",
        severity: "high",
        title: "Creative fatigue — the audience has seen these ads too often",
        diagnosis: `7-day frequency is ${s.frequency7d!.toFixed(1)} and CTR has fallen ${pct(ctrDrop, 0)} against the previous three weeks (${pct(ctrBefore * 100, 2)} → ${pct(ctrNow * 100, 2)}). Cost per result moved from ${money(cpaBefore)} to ${money(cpaNow)}. The newest creative is ${s.creativeAgeDays} days old.`,
        why: "On Meta, creative is the targeting. When frequency climbs and CTR falls together, the delivery system has run out of people who respond to the current ads. Budget and bid changes will not fix it; only new creative reopens the audience.",
        actions: [
          "Brief 3–5 genuinely new concepts — different hook, angle and format — not recolours of the current winner.",
          "Include at least one creator/UGC-style video and one static with a different offer framing.",
          "Launch them into the existing campaign so learnings carry over; do not start a new campaign.",
          "Pause ads whose CTR is more than 30% below the campaign average once the new ones have 3 days of data.",
          "Set a standing rhythm: new creative every 2–3 weeks at this spend level.",
        ],
        watch: "CTR and CPM on the new ads within 4–5 days. A winning concept should reach campaign-average cost per result inside a week.",
        impact: c.objective === "sales" ? `≈ ${money(t30.revenue * 0.15)} revenue / month recovered` : `≈ ${pct(Math.min(30, ctrDrop), 0)} lower cost per lead`,
        impactValue: c.objective === "sales" ? t30.revenue * 0.15 : t30.spend * 0.2,
        confidence: "High",
        effort: "Creative sprint",
        evidence: [
          { label: "Frequency (7d)", value: s.frequency7d!.toFixed(1) },
          { label: "CTR change", value: `−${pct(ctrDrop, 0)}` },
          { label: "Newest creative", value: `${s.creativeAgeDays} days` },
        ],
      });
    }

    // 8. Too few creatives for the system to work with.
    if ((s.activeCreatives ?? 9) <= 2 && c.objective !== "awareness") {
      out.push({
        rule: "creative-volume",
      changes: [
          ...(c.entities?.ads?.length ? [{ action: "Keep as control", item: [...c.entities.ads].sort((a, b) => b.ctr - a.ctr)[0].name, to: "Leave running" }] : []),
          { action: "Add ad", item: "Creator / UGC video, 15–20s", to: "Problem → solution angle" },
          { action: "Add ad", item: "Carousel", to: "Social proof: reviews or before/after" },
          { action: "Add ad", item: "Static image", to: "Offer-led, price or discount in the first line" },
        ],
        category: "Creative",
        severity: fatigued ? "medium" : "high",
        title: `Only ${s.activeCreatives} active creative${s.activeCreatives === 1 ? "" : "s"} — give the algorithm more to test`,
        diagnosis: `The campaign is running on ${s.activeCreatives} ad${s.activeCreatives === 1 ? "" : "s"}, the newest ${s.creativeAgeDays} days old. Meta has nothing to rotate into as each one wears out, and no way to match different messages to different people.`,
        why: "Advantage+ and broad targeting find audiences through creative variety. Accounts at this spend level typically need 4–6 distinct live concepts to keep cost per result stable.",
        actions: [
          "Add 3–4 new ads covering different angles: problem/solution, social proof, offer, product demo.",
          "Mix formats — one short video, one carousel, one static — so each placement has a native asset.",
          "Keep the current best performer live as the control.",
        ],
        watch: "Spend should spread across 2–3 ads within a week. If one new ad takes over 70% of spend at a better cost, that is your new control.",
        impact: "≈ 10–20% lower cost per result",
        impactValue: t30.spend * 0.12,
        confidence: "Medium",
        effort: "Creative sprint",
        evidence: [
          { label: "Active creatives", value: String(s.activeCreatives) },
          { label: "Newest creative", value: `${s.creativeAgeDays} days` },
        ],
      });
    }

    // 9. Fragmented structure stuck in learning.
    if ((s.adSets ?? 1) >= 4 && (s.weeklyConvPerAdSet ?? 99) < 50) {
      const keep = Math.max(1, Math.min(2, Math.round((s.adSets! * s.weeklyConvPerAdSet!) / 50)));
      out.push({
        rule: "consolidate",
      changes: consolidateChanges(c, keep),
        category: "Structure",
        severity: "high",
        title: `Consolidate ${s.adSets} ad sets into ${keep} — none can exit the learning phase`,
        diagnosis: `Each ad set gets about ${s.weeklyConvPerAdSet} ${unit} a week; Meta needs roughly 50 per ad set per week to stabilise delivery.${(s.audienceOverlapPct ?? 0) >= 25 ? ` The audiences also overlap by ${s.audienceOverlapPct}%, so the ad sets are bidding against each other for the same people.` : ""}`,
        why: "Splitting budget across many small ad sets was best practice years ago. Today it means every ad set is permanently learning, results swing day to day, and CPMs are inflated by self-competition. Fewer, larger ad sets let the system learn faster.",
        actions: [
          `Merge into ${keep} broad ad set${keep > 1 ? "s" : ""} with the combined budget; keep interests only as suggestions (Advantage+ audience).`,
          "Move the top 4–6 ads by spend into the merged ad set; drop the rest.",
          "Exclude existing customers and recent leads so the budget goes to net-new people.",
          "Leave it alone for 7 days — every significant edit restarts learning.",
        ],
        watch: "Expect 3–5 volatile days. Compare cost per result for days 8–21 against the last 30 days.",
        impact: "≈ 15–25% lower cost per result once stable",
        impactValue: t30.spend * 0.18,
        confidence: "High",
        effort: "30 min",
        evidence: [
          { label: "Ad sets", value: String(s.adSets) },
          { label: `Weekly ${unit} / ad set`, value: String(s.weeklyConvPerAdSet) },
          { label: "Audience overlap", value: `${s.audienceOverlapPct ?? 0}%` },
        ],
      });
    }

    // 10. Profitable Meta campaign with headroom.
    if (onTarget !== null && onTarget >= 1.2 && (s.frequency7d ?? 9) < 2.2 && util >= 0.95 && !/Retargeting/i.test(c.name)) {
      const newBudget = round(c.dailyBudget * 1.2, 100);
      out.push({
        rule: "m-scale",
      changes: [budgetChange(c, newBudget, `ROAS ${x(roas30)} at frequency ${s.frequency7d!.toFixed(1)}`), { action: "Repeat", item: "Daily budget", to: "+20% again every 3–4 days while ROAS holds" }],
        category: "Budget",
        severity: "high",
        title: "Scale 20% every 3–4 days — efficient, with room left in the audience",
        diagnosis: `ROAS is ${x(roas30)} against a ${x(c.target!.value)} target, frequency is only ${s.frequency7d!.toFixed(1)}, and the full budget is being spent. The campaign has not come close to saturating its audience.`,
        why: "Low frequency with above-target returns is the clearest scaling signal on Meta. The risk is scaling too abruptly: jumps over ~20% reset learning and usually spike CPA for a week.",
        actions: [
          `Raise the daily budget from ${money(c.dailyBudget)} to ${money(newBudget)}.`,
          "Repeat every 3–4 days while ROAS stays above target and frequency stays under 2.5.",
          "Queue 2–3 new creatives now — at higher spend the current set will fatigue faster.",
        ],
        watch: `Stop scaling when 3-day ROAS drops below ${x(c.target!.value)} or frequency passes 2.5.`,
        impact: `≈ +${money(t30.revenue * 0.2 * 0.85)} revenue / month per step`,
        impactValue: t30.revenue * 0.2 * 0.85,
        confidence: "High",
        effort: "5 min",
        evidence: [
          { label: "ROAS vs target", value: `${x(roas30)} / ${x(c.target!.value)}` },
          { label: "Frequency (7d)", value: s.frequency7d!.toFixed(1) },
          { label: "Budget used", value: pct(util * 100, 0) },
        ],
      });
    }

    // 11. Lead volume is fine, lead quality is not.
    if (c.objective === "leads" && (s.qualifiedLeadRate ?? 100) < 25) {
      const cpql = cpa30 / (s.qualifiedLeadRate! / 100);
      out.push({
        rule: "lead-quality",
      changes: [
          { action: "Switch", item: "Instant form type", from: "More volume", to: "Higher intent" },
          { action: "Add question", item: "Instant form", to: "Budget range or purchase timeline, required" },
          { action: "Switch", item: "Optimisation event", from: "Lead", to: "Qualified lead, sent from the CRM via Conversions API", note: "Once it reaches about 50 a week" },
        ],
        category: "Audience",
        severity: "high",
        title: `Cheap leads, poor quality — only ${s.qualifiedLeadRate}% are accepted by sales`,
        diagnosis: `Cost per lead looks excellent at ${money(cpa30)}, but with ${s.qualifiedLeadRate}% qualifying, the true cost per qualified lead is ${money(cpql)}. The campaign is optimised for form fills, and Meta is very good at finding people who fill forms.`,
        why: "The platform optimises for exactly what you tell it to. If the signal is 'any lead', it will find the cheapest ones, who are rarely buyers. The sales team then loses trust in digital leads, which costs more than the media.",
        actions: [
          "Switch the instant form from 'More volume' to 'Higher intent' (adds a review step).",
          "Add one qualifying question — budget range or purchase timeline — as a required field.",
          "Send qualified-lead status back from the CRM via Conversions API and optimise for that event.",
          "Until the CRM event has ~50 a week, judge this campaign on cost per qualified lead, not CPL.",
        ],
        watch: "CPL will rise 30–60% — expected. Success is cost per qualified lead falling within 3 weeks.",
        impact: `Cost per qualified lead ${money(cpql)} → target under ${money(cpql * 0.65)}`,
        impactValue: t30.spend * 0.3,
        confidence: "High",
        effort: "1 hr + CRM",
        evidence: [
          { label: "Cost per lead", value: money(cpa30) },
          { label: "Qualified rate", value: `${s.qualifiedLeadRate}%` },
          { label: "Cost per qualified lead", value: money(cpql) },
        ],
      });
    }
  }

  // --- 12. Missing target with enough data to act.
  if (onTarget !== null && onTarget < 0.8 && t30.conversions >= 15 && !out.some((r) => r.rule === "consolidate")) {
    const isRoas = c.target!.kind === "roas";
    const gap = pct((1 - onTarget) * 100, 0);
    out.push({
      rule: "below-target",
      changes: [
        budgetChange(c, round(c.dailyBudget * 0.75, 100), `${gap} off target on ${money(t30.spend)} of spend`),
        ...(/tROAS|tCPA|Target ROAS|Target CPA/.test(c.bidStrategy)
          ? [targetChange(c, isRoas ? Math.round(roas30 * 1.1 * 100) / 100 : round(cpa30 * 0.9, 10), "A step from today's actual, not a jump to the goal")]
          : []),
      ],
      category: "Bidding",
      severity: "high",
      title: `${gap} off target for 30 days — cut back and fix before spending more`,
      diagnosis: `${isRoas ? `ROAS is ${x(roas30)} against a ${x(c.target!.value)} target` : `Cost per lead is ${money(cpa30)} against a ${money(c.target!.value)} target`} on ${money(t30.spend)} of spend. This is a sustained miss with ${Math.round(t30.conversions)} ${unit} of data behind it, not a bad week.`,
      why: "A campaign this far from target for a month will not self-correct. Keeping the budget where it is means subsidising it from campaigns that are working.",
      actions: [
        `Reduce the daily budget by 25% (to ${money(round(c.dailyBudget * 0.75, 100))}) and move the difference to the account's best performer.`,
        isRoas
          ? `Set the tROAS about 10% above the current actual (${x(roas30 * 1.1)}) and step up from there — jumping straight to ${x(c.target!.value)} will stall delivery.`
          : `Set the tCPA about 10% below the current actual (${money(round(cpa30 * 0.9, 10))}) and step down from there — jumping straight to target will stall delivery.`,
        "Break results down by product / keyword / placement: usually 20% of the spend causes most of the miss. Exclude that first.",
        "Review again in 14 days; if it is still more than 15% off, pause and restructure.",
      ],
      watch: "Efficiency should improve within 10–14 days as volume narrows to the best segments.",
      impact: `≈ ${money(t30.spend * 0.25)} / month redeployed`,
      impactValue: t30.spend * 0.25 * 0.6,
      confidence: "Medium",
      effort: "30 min",
      evidence: [
        { label: isRoas ? "ROAS (30d)" : "CPL (30d)", value: isRoas ? x(roas30) : money(cpa30) },
        { label: "Target", value: isRoas ? x(c.target!.value) : money(c.target!.value) },
        { label: "Spend (30d)", value: money(t30.spend) },
      ],
    });
  }

  // --- 13. Traffic: clicks that never arrive.
  if (c.objective === "traffic" && (s.lpvRate ?? 1) < 0.7) {
    const lost = t30.clicks * (0.85 - s.lpvRate!);
    out.push({
      rule: "lpv",
      changes: [
        c.platform === "meta"
          ? { action: "Switch", item: "Performance goal", from: "Link clicks", to: "Landing page views" }
          : { action: "Switch", item: "Bidding", from: c.bidStrategy, to: "Maximise conversions on an engaged-visit event (10s+ on page)" },
        { action: "Exclude", item: "Placements", to: c.platform === "meta" ? "Audience Network" : "Mobile app placements" },
        { action: "Fix", item: "Landing page mobile load time", from: `${s.pageSpeedSec}s`, to: "Under 2.5s" },
      ],
      category: "Landing page",
      severity: "high",
      title: `${pct((1 - s.lpvRate!) * 100, 0)} of paid clicks never see the page`,
      diagnosis: `Only ${pct(s.lpvRate! * 100, 0)} of clicks become landing page views, and the page takes ${s.pageSpeedSec}s to load on mobile. Healthy is 80–90%. The reported ${money(metric(t30, "cpc"))} CPC is really ${money(metric(t30, "cpc") / s.lpvRate!)} per actual visit.`,
      why: "A traffic campaign optimised for clicks buys the cheapest clicks, which come from accidental taps and people who leave before the page loads. You are paying for visits that never happen.",
      actions: [
        c.platform === "meta"
          ? "Change the performance goal from 'Link clicks' to 'Landing page views'."
          : "Switch bidding to a conversion goal on an engaged-visit event (10s+ on page) instead of Maximise clicks.",
        `Get mobile load time under 2.5s — compress hero images and defer third-party scripts. It is ${s.pageSpeedSec}s today.`,
        "Exclude Audience Network / low-quality app placements, where accidental clicks concentrate.",
        "Report on cost per engaged visit going forward, not CPC.",
      ],
      watch: "CPC will rise; cost per landing page view should fall 20–30% within two weeks.",
      impact: `≈ ${Math.round(lost).toLocaleString("en-IN")} more real visits / month for the same spend`,
      impactValue: t30.spend * (0.85 - s.lpvRate!),
      confidence: "High",
      effort: "10 min + dev",
      evidence: [
        { label: "Landing page view rate", value: pct(s.lpvRate! * 100, 0) },
        { label: "Mobile load time", value: `${s.pageSpeedSec}s` },
        { label: "Cost per real visit", value: money(metric(t30, "cpc") / s.lpvRate!) },
      ],
    });
  }

  // --- 14. Awareness: frequency and attention.
  if (c.objective === "awareness") {
    const f = s.frequency7d ?? 2;
    if (f >= 6) {
      out.push({
        rule: "over-frequency",
      changes: [
          { action: "Set", item: "Frequency cap", from: `None (running at ${f.toFixed(1)}/week)`, to: "2 impressions per 7 days" },
          { action: "Broaden", item: "Audience", to: "Remove interest layers; widen age band and locations" },
        ],
        category: "Audience",
        severity: "high",
        title: `Frequency of ${f.toFixed(1)} a week — you are paying to annoy the same people`,
        diagnosis: `Each person reached sees the ad ${f.toFixed(1)} times a week. Recall gains flatten after 2–3 weekly exposures, so more than half of these impressions add nothing.`,
        why: "For awareness, reach is the product. Budget spent on the 5th, 6th and 7th impression could have reached new people at the same CPM. Excess frequency also drives hides and negative feedback, which raises future CPMs.",
        actions: [
          "Set a frequency cap of 2 impressions per 7 days.",
          "Broaden the audience (wider age band, more geographies, remove interest layers) so the budget has somewhere to go.",
          "If the audience genuinely cannot be widened, cut the budget by 40% and move it to a prospecting campaign.",
        ],
        watch: "Reach should rise 60%+ at similar CPM within a week.",
        impact: `≈ ${pct(Math.min(70, (1 - 2.5 / f) * 100), 0)} of impressions redirected to new people`,
        impactValue: t30.spend * (1 - 2.5 / f),
        confidence: "High",
        effort: "10 min",
        evidence: [
          { label: "Frequency (7d)", value: f.toFixed(1) },
          { label: "CPM", value: money(metric(t30, "cpm")) },
          { label: "Spend (30d)", value: money(t30.spend) },
        ],
      });
    } else if (f < 1.3) {
      out.push({
        rule: "under-frequency",
      changes: [
          { action: "Set", item: "Target frequency", from: `${f.toFixed(1)}/week`, to: "2 per 7 days" },
          { action: "Narrow", item: "Locations", to: "Priority cities only, so the budget concentrates" },
        ],
        category: "Audience",
        severity: "medium",
        title: `Frequency of ${f.toFixed(1)} is too thin to be remembered`,
        diagnosis: `People see this ad about once a week. A single exposure rarely moves recall; the budget is spread across more people than it can meaningfully reach.`,
        why: "Awareness needs a minimum effective frequency — typically 2–3 exposures a week during a burst. Below that you buy impressions without building memory.",
        actions: [
          "Narrow to the priority cities or segments so the same budget delivers 2+ weekly exposures.",
          "Or run in 2-week bursts at double the daily budget instead of always-on.",
          "Use a target frequency setting (2 per week) rather than leaving it uncapped.",
        ],
        watch: "Frequency between 2 and 3; view rate should hold.",
        impact: "Same spend, materially higher recall",
        impactValue: t30.spend * 0.25,
        confidence: "Medium",
        effort: "15 min",
        evidence: [
          { label: "Frequency (7d)", value: f.toFixed(1) },
          { label: "Daily budget", value: money(c.dailyBudget) },
        ],
      });
    }
    if ((s.hookRate ?? 100) < 25) {
      out.push({
        rule: "hook",
      changes: hookChanges(c),
        category: "Creative",
        severity: "medium",
        title: `Only ${s.hookRate}% watch past 3 seconds — the opening is losing people`,
        diagnosis: `The hook rate is ${s.hookRate}%; 30%+ is a reasonable bar for video in feed. Four in five people scroll past before the brand or message appears.`,
        why: "An awareness video that is not watched delivers an impression but no message. The first two seconds decide almost everything, and it is far cheaper to re-cut an opening than to buy more reach.",
        actions: [
          "Re-cut with the product and brand on screen in the first 2 seconds.",
          "Open on motion or a face, not a logo sting or slow fade.",
          "Add captions — most feed video plays muted.",
          "Test 3 alternative openings against the current one with the same body.",
        ],
        watch: "Hook rate above 30% and a higher ThruPlay rate within one week of the new cuts going live.",
        impact: "≈ 50% more people actually seeing the message",
        impactValue: t30.spend * 0.2,
        confidence: "Medium",
        effort: "Video re-edit",
        evidence: [
          { label: "Hook rate (3s)", value: `${s.hookRate}%` },
          { label: "Newest creative", value: `${s.creativeAgeDays ?? "–"} days` },
        ],
      });
    }
  }

  return out;
}

function clientRules(client: Client, list: Campaign[]): (Draft & { rule: string })[] {
  const out: (Draft & { rule: string })[] = [];
  if (!list.length || client.monthlyBudget <= 0) return out;
  const p = pacing(list, client.monthlyBudget);
  const remaining = p.daysInMonth - p.elapsed;

  if (p.projectedPct > 106) {
    const over = p.projected - client.monthlyBudget;
    out.push({
      rule: "overpace",
      changes: paceCuts(list, totals(list, 7).spend / 7 - (client.monthlyBudget - p.mtd) / remaining),
      category: "Budget",
      severity: "critical",
      title: `On course to overspend the monthly budget by ${money(over)}`,
      diagnosis: `${money(p.mtd)} spent in ${p.elapsed} days. At the current run rate the month closes at ${money(p.projected)}, which is ${pct(p.projectedPct - 100, 0)} over the agreed ${money(client.monthlyBudget)}.`,
      why: `Overspend is the fastest way to lose a client's trust, and it is entirely avoidable with ${remaining} days still to go. Trimming now is gentle; trimming in the last three days means pausing campaigns.`,
      actions: [
        `Bring total daily spend down to ${money((client.monthlyBudget - p.mtd) / remaining)} for the remaining ${remaining} days.`,
        "Take the cut from the lowest-ROAS campaigns first; protect brand search and retargeting.",
        "Or, if results justify it, send the client a one-line request to approve the extra budget today.",
      ],
      watch: "Re-check pacing in 3 days.",
      impact: `${money(over)} overspend avoided`,
      impactValue: over * 3,
      confidence: "High",
      effort: "15 min",
      evidence: [
        { label: "Spent month-to-date", value: money(p.mtd) },
        { label: "Projected month end", value: money(p.projected) },
        { label: "Monthly budget", value: money(client.monthlyBudget) },
      ],
    });
  } else if (p.projectedPct < 90) {
    const under = client.monthlyBudget - p.projected;
    out.push({
      rule: "underpace",
      changes: paceAdds(list),
      category: "Budget",
      severity: "medium",
      title: `${money(under)} of the monthly budget will go unspent`,
      diagnosis: `The account is pacing to ${pct(p.projectedPct, 0)} of its ${money(client.monthlyBudget)} budget. That is approved investment the client expects to be working.`,
      why: "Underspend is usually a symptom rather than a choice — a bid target that is too tight, or a campaign stuck in learning. Fix the cause before simply raising budgets.",
      actions: [
        "Check which campaigns spend under 80% of their daily budget and why (see bidding recommendations for this client).",
        "Move the shortfall into campaigns that are beating target.",
        "If nothing can absorb it efficiently, tell the client now and carry it forward rather than forcing spend.",
      ],
      watch: "Daily spend should reach the required run rate within 5 days.",
      impact: `${money(under)} of approved budget put to work`,
      impactValue: under * 0.5,
      confidence: "Medium",
      effort: "20 min",
      evidence: [
        { label: "Projected month end", value: money(p.projected) },
        { label: "Monthly budget", value: money(client.monthlyBudget) },
        { label: "Pacing", value: pct(p.projectedPct, 0) },
      ],
    });
  }

  // Two search campaigns bidding on the same service compete with each other.
  const brand = brandTokens(client.name);
  const owners: { theme: string; label: string; c: Campaign; cost: number }[] = [];
  for (const c of list.filter((c) => c.platform === "google" && c.channel === "Search" && c.status !== "Paused")) {
    for (const t of themes(c.entities?.keywordStats ?? [], brand)) {
      if (t.name !== "general" && t.cost >= 1000) owners.push({ theme: t.name, label: themeLabel(t), c, cost: t.cost });
    }
  }
  const overlaps: Change[] = [];
  const seen = new Set<string>();
  for (const o of owners) {
    if (seen.has(o.theme)) continue;
    const same = owners.filter((p) => p.c.id !== o.c.id && (p.theme === o.theme || sameWord(p.theme, o.theme)));
    if (!same.length) continue;
    [o, ...same].forEach((p) => seen.add(p.theme));
    const all = [o, ...same].sort((a, b) => b.cost - a.cost);
    overlaps.push({
      action: "Keep in one campaign",
      item: `${o.label} keywords`,
      from: all.map((p) => `"${p.c.name}" ${money(p.cost)}`).join(" · "),
      to: `"${all[0].c.name}", add them as negatives in the others`,
    });
  }
  if (overlaps.length) {
    out.push({
      rule: "overlap",
      changes: overlaps,
      category: "Structure",
      severity: "medium",
      title: `${overlaps.length} service${overlaps.length > 1 ? "s are" : " is"} bid on by more than one campaign`,
      diagnosis: "The same service has keywords with spend in several search campaigns. Google picks one of them for each search, so budgets, bids and results get split unpredictably between them.",
      why: "Overlapping campaigns make it impossible to tell which one is working, and smart bidding in each learns from half the data. One home per service keeps budgets and learning clean.",
      actions: [
        "Pick the campaign that should own each service (usually the one with the dedicated landing page).",
        "Pause that service's keywords in the other campaigns, or add them there as exact-match negatives.",
        "Recheck search terms after a week to confirm each service now shows in one place.",
      ],
      watch: "Each service's searches should appear in a single campaign within a week.",
      impact: "Clearer budgets and faster bidding learning",
      impactValue: owners.reduce((a, o) => a + o.cost, 0) * 0.05,
      confidence: "Medium",
      effort: "30 min",
      evidence: [{ label: "Overlapping services", value: String(overlaps.length) }],
    });
  }

  // Shift budget from the weakest to the strongest sales campaign.
  const sales = list
    .filter((c) => c.objective === "sales" && !/Brand|Retargeting/i.test(c.name))
    .map((c) => ({ c, t: totals([c], 30) }))
    .filter((r) => r.t.conversions > 5)
    .sort((a, b) => metric(b.t, "roas") - metric(a.t, "roas"));
  if (sales.length >= 2) {
    // A PMax campaign leaning on brand demand has inflated ROAS; never treat it as the place to add budget.
    const best = sales.find((r) => (r.c.signals.brandSharePct ?? 0) < 35) ?? sales[0];
    const worst = sales[sales.length - 1];
    const rb = metric(best.t, "roas");
    const rw = metric(worst.t, "roas");
    const bestUtil = best.c.dailyBudget > 0 ? totals([best.c], 7).spend / 7 / best.c.dailyBudget : 0;
    if (rb >= rw * 1.6 && bestUtil > 0.9) {
      const shift = round(worst.c.dailyBudget * 0.2, 100);
      const gain = shift * 30 * (rb * 0.75 - rw);
      out.push({
        rule: "reallocate",
      changes: [budgetChange(worst.c, worst.c.dailyBudget - shift, `ROAS ${x(rw)}`, true), budgetChange(best.c, best.c.dailyBudget + shift, `ROAS ${x(rb)}`, true)],
        category: "Budget",
        severity: "opportunity",
        title: `Move ${money(shift)}/day from "${worst.c.name}" to "${best.c.name}"`,
        diagnosis: `Over 30 days "${best.c.name}" returned ${x(rb)} and "${worst.c.name}" returned ${x(rw)} — a ${(rb / rw).toFixed(1)}× gap — yet their budgets do not reflect it.`,
        why: "The goal is the best return on the next rupee, not an even spread. Even allowing for diminishing returns on the stronger campaign, the same total budget produces more revenue after the shift.",
        actions: [
          `Reduce "${worst.c.name}" by ${money(shift)}/day (20%).`,
          `Add the same amount to "${best.c.name}".`,
          "Repeat weekly while the gap in marginal ROAS stays above 1.5×.",
        ],
        watch: "Compare blended account ROAS for the 14 days after against the 14 days before.",
        impact: `≈ +${money(gain)} revenue / month, same spend`,
        impactValue: gain,
        confidence: "Medium",
        effort: "5 min",
        evidence: [
          { label: best.c.platform === "google" ? "Google · best" : "Meta · best", value: x(rb) },
          { label: worst.c.platform === "google" ? "Google · weakest" : "Meta · weakest", value: x(rw) },
          { label: "Daily shift", value: money(shift) },
        ],
      });
    }
  }
  // Google: no usable first-party audiences means every campaign starts cold.
  const aud = client.audiences;
  const googleSpend = totals(list.filter((c) => c.platform === "google"), 30).spend;
  if (aud && googleSpend > 0) {
    const big = (l: { searchSize?: number; displaySize?: number }) => (l.displaySize ?? l.searchSize) === undefined || (l.displaySize ?? l.searchSize)! >= 1000;
    const customers = aud.lists.filter((l) => l.kind === "Customer list");
    const visitors = aud.lists.filter((l) => l.kind === "Website and app visitors");
    const changes: Change[] = [];
    if (!customers.some(big)) {
      changes.push({ action: "Create audience", item: "Customer list (Customer Match)", from: customers.length ? `${customers.length} list${customers.length === 1 ? "" : "s"}, too small to serve` : "None", to: "Upload past customers and leads: email and phone, 1,000+ rows" });
    }
    if (!visitors.some(big)) {
      changes.push({ action: "Create audience", item: "Website visitors and converters", from: visitors.length ? `${visitors.length} list${visitors.length === 1 ? "" : "s"}, too small to serve` : "None", to: "All visitors (540 days), service-page visitors, and people who converted" });
    }
    if (changes.length) {
      out.push({
        rule: "first-party",
        changes,
        category: "Audience",
        severity: changes.length === 2 ? "high" : "medium",
        title: changes.length === 2 ? "The account has no usable first-party audiences" : changes[0].item.startsWith("Customer") ? "Upload a customer list for Customer Match" : "Create website visitor audiences",
        diagnosis: changes.length === 2
          ? `${aud.lists.length ? `${aud.lists.length} list${aud.lists.length === 1 ? " exists" : "s exist"}, but none is large enough to serve, so` : "There are no audience lists, so"} Performance Max signals, Demand Gen targeting and Search observation have nothing of the business's own to start from.`
          : changes[0].item.startsWith("Customer")
            ? "There is no customer list large enough to serve. Past customers and leads are the strongest signal Google can be given, and the only one that does not depend on cookies."
            : "There is no website visitor list large enough to serve, so people who already visited cannot be reached again or used as a signal.",
        why: "First-party audiences are the strongest signal Google gets: people who already bought, enquired or visited. They also feed Smart Bidding and lookalike segments.",
        actions: [
          "Export customers and leads from the CRM or booking system with consent, and upload them in Tools → Audience manager → Customer lists.",
          "Check the Google tag fires on every page, then create visitor and converter lists in Audience manager.",
          "Refresh the customer list monthly, or connect the CRM so it syncs automatically.",
        ],
        watch: "Lists take 1–2 days to populate; Customer Match needs 1,000 matched people before it serves.",
        impact: "Stronger signals for every Google campaign",
        impactValue: googleSpend * 0.05,
        confidence: "High",
        effort: "Half a day",
        evidence: [
          { label: "Audience lists", value: String(aud.lists.length) },
          { label: "Customer lists", value: String(customers.length) },
          { label: "Visitor lists", value: String(visitors.length) },
        ],
      });
    }
  }

  return out;
}

const SEVERITY_WEIGHT: Record<Severity, number> = { critical: 4, high: 3, medium: 2, opportunity: 1 };

/**
 * Which checks belong to each Google campaign type. A Search campaign is read
 * for keywords, quality score and ads; Performance Max for assets and brand
 * leakage; Display, Demand Gen and Video for placements and creative. Checks
 * that do not fit a type are never shown for it.
 */
const COMMON = ["tracking", "g-scale", "target-throttle", "below-target", "budget-capped", "underspend", "add-target", "too-little-data"];
export const PLAYBOOK: Record<string, string[]> = {
  Search: [...COMMON, "negatives", "relevant-no-conversions", "rank-quality", "rank-bid", "bid-strategy-upgrade", "ad-copy", "landing-page", "structure", "search-audiences"],
  "Performance Max": [...COMMON, "pmax-brand", "pmax-assets", "audiences"],
  Shopping: [...COMMON, "bid-strategy-upgrade"],
  Display: [...COMMON, "placements", "lpv", "bid-strategy-upgrade", "audiences"],
  "Demand Gen": [...COMMON, "placements", "lpv", "audiences"],
  Video: [...COMMON, "placements", "video-view-rate", "lpv", "audiences"],
};
const fits = (c: Campaign, rule: string) => c.platform !== "google" || (PLAYBOOK[c.channel] ?? COMMON).includes(rule);

export function buildRecommendations({ clients, campaigns }: { clients: Client[]; campaigns: Campaign[] }): Recommendation[] {
  const all: Recommendation[] = [];
  for (const client of clients) {
    for (const r of clientRules(client, campaigns.filter((c) => c.clientId === client.id))) {
      const { rule, ...rest } = r;
      all.push({ ...rest, id: `${client.id}:${rule}`, clientId: client.id });
    }
  }
  for (const c of campaigns) {
    if (c.status === "Paused") continue; // nothing to fix on a campaign that is switched off
    const client = clients.find((cl) => cl.id === c.clientId);
    if (!client) continue;
    for (const r of campaignRules(c, client, campaigns.filter((p) => p.clientId === c.clientId && p.status !== "Paused"))) {
      const { rule, ...rest } = r;
      if (!fits(c, rule)) continue;
      all.push({ ...rest, id: `${c.id}:${rule}`, clientId: c.clientId, campaignId: c.id, platform: c.platform, objective: c.objective, channel: c.channel });
    }
  }
  return all.sort(
    (a, b) => SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity] || b.impactValue - a.impactValue,
  );
}

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "Critical",
  high: "High priority",
  medium: "Medium",
  opportunity: "Opportunity",
};

/** 0–100 account health: starts at 100 and loses points for each open issue. */
export function healthScore(open: Recommendation[]) {
  const penalty = { critical: 20, high: 9, medium: 4, opportunity: 1 };
  return Math.max(20, 100 - open.reduce((sum, r) => sum + penalty[r.severity], 0));
}
