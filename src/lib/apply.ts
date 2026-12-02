import type { Campaign, Change } from "./types";

/**
 * Whether a change can be pushed to the ad platform from the app, and if not,
 * why. Used by the UI to decide what gets a checkbox and by the server to
 * refuse anything it should not attempt.
 */
export function canApply(change: Change, campaign: Campaign | undefined): { ok: true } | { ok: false; reason: string } {
  if (!change.op) return { ok: false, reason: "Manual" };
  if (!campaign?.google) return { ok: false, reason: campaign?.platform === "meta" ? "Meta not connected" : "Sample data" };
  if (change.op.type === "budget" && !campaign.google.budget) return { ok: false, reason: "Shared budget" };
  if (change.op.type === "target" && !campaign.google.targetField) return { ok: false, reason: "Portfolio bid strategy" };
  return { ok: true };
}
