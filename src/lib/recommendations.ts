import { brandTokens, isBrandTerm } from "./brand";
import { metric, money, pacing, pct, shortDate, totals } from "./metrics";
import type { Campaign, Change, Client, Recommendation, Severity } from "./types";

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

function negativeChanges(c: Campaign, client: Client): Change[] {
  const brand = brandTokens(client.name);
  return (c.entities?.searchTerms ?? [])
    .filter((t) => t.conversions === 0 && !isBrandTerm(t.term, brand))
    .sort((a, b) => b.cost - a.cost)
    .slice(0, 10)
    .map((t) => ({
      action: "Add negative",
      item: `"${t.term}"`,
      to: "Phrase match · campaign level",
      note: `${money(t.cost)} · ${t.clicks} clicks · 0 conversions`,
      op: c.platform === "google" ? { type: "negative" as const, campaignId: c.id, text: t.term } : undefined,
    }));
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

function campaignRules(c: Campaign, client: Client): (Draft & { rule: string })[] {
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

  // --- 4. Search waste. Skipped when every listed term turns out to be the brand
  // (data synced before brand terms were left out of the waste figure).
  const negatives = negativeChanges(c, client);
  if ((s.wastedSearchPct ?? 0) >= 15 && !(c.entities?.searchTerms?.length && !negatives.length)) {
    const saved = t30.spend * (s.wastedSearchPct! / 100) * 0.7;
    out.push({
      rule: "negatives",
      changes: negatives,
      category: "Keywords",
      severity: "medium",
      title: `${s.wastedSearchPct}% of spend goes to search terms that never convert`,
      diagnosis: `Over 30 days, ${money(t30.spend * s.wastedSearchPct! / 100)} went to queries with zero ${unit}. That is well above the 8–10% you would expect from healthy exploration.`,
      why: "Broad match plus smart bidding needs guard rails. Without negatives it keeps paying for informational and irrelevant queries, and the wasted clicks drag down the campaign's average enough to make the bidder under-bid on good terms.",
      actions: [
        "Add the terms listed above as phrase-match negatives at campaign level.",
        "Then scan the rest of the 30-day search terms report (0 conversions, sorted by cost) for the same themes: jobs, free, DIY, how-to, competitor support.",
        "Put recurring themes into a shared negative list so new campaigns inherit them.",
        "Leave terms with fewer than ~2× target CPA in spend alone — they have not had a fair chance yet.",
      ],
      watch: "Wasted share should fall below 10% within two weeks with no loss of conversions.",
      impact: `≈ ${money(saved)} saved / month`,
      impactValue: saved,
      confidence: "High",
      effort: "45 min",
      evidence: [
        { label: "Wasted spend share", value: `${s.wastedSearchPct}%` },
        { label: "Wasted spend (30d)", value: money(t30.spend * s.wastedSearchPct! / 100) },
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
  return out;
}

const SEVERITY_WEIGHT: Record<Severity, number> = { critical: 4, high: 3, medium: 2, opportunity: 1 };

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
    for (const r of campaignRules(c, client)) {
      const { rule, ...rest } = r;
      all.push({ ...rest, id: `${c.id}:${rule}`, clientId: c.clientId, campaignId: c.id, platform: c.platform, objective: c.objective });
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
