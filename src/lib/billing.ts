import type { Campaign } from "./types";

/**
 * Commercials. Two plans, billed per calendar month on the ad spend of the
 * accounts a client has connected:
 *
 * - Campaign Assist: we run the campaigns. 10% of spend, with a ₹50,000 minimum.
 * - Intelligence: the client runs their own, using the app. ₹10,000 flat.
 *
 * Amounts here are before tax. Change the numbers in PLANS and everything
 * that shows or calculates a fee follows.
 */

export type Plan = "managed" | "self";
export type PaymentMethod = "card" | "nach";

export const PLANS = {
  managed: {
    name: "Campaign Assist",
    tagline: "We optimise your campaigns for you",
    price: "10% of ad spend",
    priceNote: "minimum ₹50,000 a month",
    percent: 10,
    minimum: 50_000,
    features: [
      "A senior team applies budget, bidding and keyword changes for you",
      "Every change logged for you under Activity",
      "All dashboards and recommendations",
    ],
  },
  self: {
    name: "Intelligence",
    tagline: "You run your campaigns, with our recommendations",
    price: "₹10,000 a month",
    priceNote: "fixed, whatever you spend",
    fixed: 10_000,
    features: [
      "Senior-level recommendations with the exact changes to make",
      "Apply changes to Google Ads yourself, in one click",
      "All dashboards, budget simulator and health checks",
    ],
  },
} as const;

/** Spend at which 10% equals the minimum: below it the minimum applies. */
export const BREAKEVEN_SPEND = PLANS.managed.minimum / (PLANS.managed.percent / 100);

export interface Fee {
  amount: number;
  /** Which rule produced the amount. */
  basis: "fixed" | "minimum" | "percent";
}

export function feeFor(plan: Plan, spend: number): Fee {
  if (plan === "self") return { amount: PLANS.self.fixed, basis: "fixed" };
  const share = spend * (PLANS.managed.percent / 100);
  return share > PLANS.managed.minimum ? { amount: Math.round(share), basis: "percent" } : { amount: PLANS.managed.minimum, basis: "minimum" };
}

function spendBetween(campaigns: Campaign[], from: string, to: string) {
  let total = 0;
  for (const c of campaigns) for (const d of c.daily) if (d.date >= from && d.date <= to) total += d.spend;
  return total;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

export interface BillingSummary {
  /** e.g. "November 2026" */
  month: string;
  daysElapsed: number;
  daysInMonth: number;
  spendToDate: number;
  /** Month-to-date spend plus the last 7 days' run rate for the days left. */
  projectedSpend: number;
  projectedFee: Fee;
  previousMonth: string;
  /** YYYY-MM, the key a month's payment is recorded under. */
  previousMonthKey: string;
  previousSpend: number;
  previousFee: Fee;
}

/** This month's running charge and last month's final one, from the synced daily spend. */
export function billingSummary(plan: Plan, campaigns: Campaign[]): BillingSummary | null {
  const lastDay = campaigns[0]?.daily.at(-1)?.date;
  if (!lastDay) return null;
  const end = new Date(lastDay + "T00:00:00Z");
  const y = end.getUTCFullYear();
  const m = end.getUTCMonth();
  const monthStart = new Date(Date.UTC(y, m, 1));
  const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const daysElapsed = end.getUTCDate();

  const weekAgo = new Date(end);
  weekAgo.setUTCDate(weekAgo.getUTCDate() - 6);
  const runRate = spendBetween(campaigns, iso(weekAgo), lastDay) / 7;
  const spendToDate = spendBetween(campaigns, iso(monthStart), lastDay);
  const projectedSpend = spendToDate + runRate * (daysInMonth - daysElapsed);

  const prevStart = new Date(Date.UTC(y, m - 1, 1));
  const prevEnd = new Date(Date.UTC(y, m, 0));
  const previousSpend = spendBetween(campaigns, iso(prevStart), iso(prevEnd));
  const label = (d: Date) => d.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

  return {
    month: label(monthStart),
    daysElapsed,
    daysInMonth,
    spendToDate,
    projectedSpend,
    projectedFee: feeFor(plan, projectedSpend),
    previousMonth: label(prevStart),
    previousMonthKey: iso(prevStart).slice(0, 7),
    previousSpend,
    previousFee: feeFor(plan, previousSpend),
  };
}
