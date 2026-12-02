"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, ChevronDown, CircleAlert, CircleCheck, LoaderCircle, RotateCcw, X, Zap } from "lucide-react";
import { canApply } from "@/lib/apply";
import { setRecStatus, useStore } from "@/lib/store";
import type { Recommendation } from "@/lib/types";
import { useData } from "./DataProvider";
import { PlatformBadge, SeverityPill } from "./ui";

type Result = { ok: boolean; message?: string };

/** Rows that say what to leave alone; they are context, not work to do. */
const isPassive = (action: string) => /^(Keep|Hold)/.test(action);

export function RecommendationCard({
  rec,
  defaultOpen = false,
  showContext = true,
}: {
  rec: Recommendation;
  defaultOpen?: boolean;
  /** Show the client and campaign the recommendation belongs to. */
  showContext?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(defaultOpen);
  const status = useStore().statuses[rec.id];
  const { getClient, getCampaign, source, viewer } = useData();
  // On Campaign Assist the client watches and their account manager makes the changes.
  // On Intelligence the client makes them.
  const readOnly = viewer?.role === "client" && viewer.plan !== "self";
  const client = getClient(rec.clientId);
  const campaign = rec.campaignId ? getCampaign(rec.campaignId) : undefined;

  // Which changes the app can push itself, and why not for the rest.
  const rows = rec.changes.map((change) => ({
    change,
    allowed: canApply(change, change.op ? getCampaign(change.op.campaignId) : undefined),
  }));
  const applicable = readOnly ? [] : rows.flatMap((r, i) => (r.allowed.ok ? [i] : []));

  const [picked, setPicked] = useState<Set<number>>(new Set(applicable));
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Record<number, Result>>({});

  const selected = applicable.filter((i) => picked.has(i) && !results[i]?.ok);
  const toggle = (i: number) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/google/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recId: rec.id, indexes: selected }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      const next = { ...results };
      for (const r of body.results as (Result & { index: number })[]) next[r.index] = r;
      setResults(next);
      setConfirming(false);
      // Done only when every change is in: the automatic ones succeeded and none are left to do by hand.
      if (rec.changes.every((c, i) => next[i]?.ok || isPassive(c.action))) setRecStatus(rec.id, "applied");
      router.refresh();
    } catch (e) {
      setError((e as Error).message || "Could not apply the changes.");
    } finally {
      setBusy(false);
    }
  }

  const doneCount = Object.values(results).filter((r) => r.ok).length;
  const manualLeft = rows.filter((r) => !r.allowed.ok && !isPassive(r.change.action)).length;
  // Why nothing can be applied from here, when that is the case.
  const blocked = readOnly
    ? "On Campaign Assist, your account manager reviews and applies these. Applied changes show up under Activity."
    : applicable.length > 0
      ? null
      : rows.some((r) => !r.allowed.ok && r.allowed.reason === "Sample data")
        ? source === "sample"
          ? "This is sample data, so there is no account to change. Connect Google Ads to apply changes from here."
          : null
        : rows.some((r) => !r.allowed.ok && r.allowed.reason === "Meta not connected") || rec.platform === "meta"
          ? "Meta Ads is not connected yet, so these are done in Ads Manager."
          : "These changes cannot be made through the API. Make them in the ad platform, then mark this as applied.";

  return (
    <article className={`card ${status ? "opacity-75" : ""}`}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-start gap-3 px-5 py-4 text-left">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <SeverityPill severity={rec.severity} />
            <span className="text-[12px] text-ink-2">{rec.category}</span>
            {rec.platform && <PlatformBadge platform={rec.platform} />}
            {status && (
              <span className="rounded-full bg-page px-2 py-0.5 text-[12px] text-ink-2">
                {status === "applied" ? "Applied" : "Dismissed"}
              </span>
            )}
          </div>
          <h3 className="mt-2 text-[15px] font-semibold leading-snug">{rec.title}</h3>
          {showContext && (
            <div className="mt-1 truncate text-[13px] text-ink-2">
              {client?.name}
              {campaign && <> · {campaign.name}</>}
            </div>
          )}
        </div>
        <div className="hidden shrink-0 text-right sm:block">
          <div className="text-[12px] text-ink-3">Estimated impact</div>
          <div className="num mt-0.5 max-w-[240px] text-[13px] font-medium">{rec.impact}</div>
        </div>
        <ChevronDown size={18} className={`mt-1 shrink-0 text-ink-3 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="border-t border-line px-5 pb-5 pt-4">
          <div className="mb-4 sm:hidden">
            <div className="text-[12px] text-ink-3">Estimated impact</div>
            <div className="num text-[13px] font-medium">{rec.impact}</div>
          </div>

          {rec.changes.length > 0 && (
            <section className="mb-5">
              <h4 className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-ink-3">
                Exact changes · {rec.changes.filter((c) => !isPassive(c.action)).length}
              </h4>
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full min-w-[640px] text-[13px]">
                  <tbody>
                    {rows.map(({ change, allowed }, i) => {
                      const result = results[i];
                      return (
                        <tr key={i} className="border-b border-line align-top last:border-b-0">
                          <td className="w-9 py-2.5 pl-3">
                            {result?.ok ? (
                              <CircleCheck size={16} className="mt-0.5 text-good" aria-label="Applied" />
                            ) : allowed.ok && !readOnly ? (
                              <input
                                type="checkbox"
                                aria-label={`Include: ${change.action} ${change.item}`}
                                className="mt-0.5 h-4 w-4 accent-[var(--color-brand)]"
                                checked={picked.has(i)}
                                disabled={busy || Boolean(status)}
                                onChange={() => toggle(i)}
                              />
                            ) : null}
                          </td>
                          <td className="py-2.5 pr-4">
                            <span className="font-medium">{change.action}</span>{" "}
                            <span>{change.item}</span>
                            {change.note && <div className="num mt-0.5 text-[12px] text-ink-2">{change.note}</div>}
                            {result && !result.ok && <div className="mt-0.5 text-[12px] text-bad">Failed: {result.message}</div>}
                          </td>
                          <td className="num py-2.5 pr-4">
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              {change.from && <span className="text-ink-2">{change.from}</span>}
                              {change.from && change.to && <ArrowRight size={13} className="text-ink-3" />}
                              {change.to && <span className="font-medium">{change.to}</span>}
                            </span>
                          </td>
                          <td className="whitespace-nowrap py-2.5 pr-3 text-right">
                            {allowed.ok ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-[11.5px] font-medium text-brand">
                                <Zap size={11} /> Applies from here
                              </span>
                            ) : (
                              <span className="rounded-full bg-page px-2 py-0.5 text-[11.5px] text-ink-2">
                                {isPassive(change.action) ? "No change" : allowed.reason === "Manual" ? "By hand" : allowed.reason}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {error && (
                <p role="alert" className="mt-2 flex items-start gap-1.5 text-[12.5px] text-bad">
                  <CircleAlert size={14} className="mt-0.5 shrink-0" /> {error}
                </p>
              )}
              {doneCount > 0 && (
                <p role="status" className="mt-2 text-[12.5px] text-good">
                  {doneCount} change{doneCount === 1 ? "" : "s"} applied in Google Ads.
                  {manualLeft > 0 && <span className="text-ink-2"> {manualLeft} still to do by hand.</span>}
                </p>
              )}
              {blocked && !status && <p className="mt-2 text-[12.5px] text-ink-2">{blocked}</p>}

              {confirming && (
                <div className="mt-3 rounded-lg border border-warn/40 bg-warn-soft px-4 py-3">
                  <p className="text-[13px] font-medium text-ink">
                    Apply {selected.length} change{selected.length === 1 ? "" : "s"} to the live Google Ads account
                    {client ? ` for ${client.name}` : ""}?
                  </p>
                  <p className="mt-1 text-[12.5px] text-ink-2">
                    This edits the real account straight away and affects spend. Undoing means changing each setting back in Google Ads.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button onClick={apply} disabled={busy} className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-[13px] font-medium text-white hover:brightness-95 disabled:opacity-60">
                      {busy ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={15} />}
                      {busy ? "Applying…" : "Yes, apply now"}
                    </button>
                    <button onClick={() => setConfirming(false)} disabled={busy} className="rounded-full border border-line-strong bg-surface px-3 py-1.5 text-[13px] font-medium hover:bg-page">
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          <div className="mb-4 flex flex-wrap gap-2">
            {rec.evidence.map((e) => (
              <div key={e.label} className="rounded-lg border border-line bg-page px-3 py-2">
                <div className="text-[11.5px] text-ink-2">{e.label}</div>
                <div className="num text-[14px] font-semibold">{e.value}</div>
              </div>
            ))}
          </div>

          <div className="grid gap-x-10 gap-y-5 lg:grid-cols-2">
            <div className="space-y-4">
              <Block title="What we see">{rec.diagnosis}</Block>
              <Block title="Why it matters">{rec.why}</Block>
            </div>
            <div className="space-y-4">
              <div>
                <h4 className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-3">How to do it</h4>
                <ol className="space-y-2">
                  {rec.actions.map((a, i) => (
                    <li key={i} className="flex gap-2.5 text-[13.5px] leading-relaxed">
                      <span className="num mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand-soft text-[11px] font-semibold text-brand">{i + 1}</span>
                      <span>{a}</span>
                    </li>
                  ))}
                </ol>
              </div>
              <Block title="What to watch afterwards">{rec.watch}</Block>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-line pt-4">
            {readOnly ? null : status ? (
              <button onClick={() => setRecStatus(rec.id, null)} className="inline-flex items-center gap-1.5 rounded-full border border-line-strong px-3 py-1.5 text-[13px] font-medium hover:bg-page">
                <RotateCcw size={14} /> Reopen
              </button>
            ) : (
              <>
                {applicable.length > 0 && (
                  <button
                    onClick={() => setConfirming(true)}
                    disabled={selected.length === 0 || confirming}
                    className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-[13px] font-medium text-white hover:brightness-95 disabled:opacity-50"
                  >
                    <Zap size={14} /> Apply {selected.length} to Google Ads
                  </button>
                )}
                <button
                  onClick={() => setRecStatus(rec.id, "applied")}
                  className={
                    applicable.length > 0
                      ? "inline-flex items-center gap-1.5 rounded-full border border-line-strong px-3 py-1.5 text-[13px] font-medium hover:bg-page"
                      : "inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-[13px] font-medium text-white hover:brightness-95"
                  }
                >
                  <Check size={15} /> {applicable.length > 0 ? "Mark as done" : "I've made these changes"}
                </button>
                <button onClick={() => setRecStatus(rec.id, "dismissed")} className="inline-flex items-center gap-1.5 rounded-full border border-line-strong px-3 py-1.5 text-[13px] font-medium hover:bg-page">
                  <X size={14} /> Dismiss
                </button>
              </>
            )}
            <span className="text-[12.5px] text-ink-2">Confidence: <b className="font-medium text-ink">{rec.confidence}</b></span>
            <span className="text-[12.5px] text-ink-2">Effort: <b className="font-medium text-ink">{rec.effort}</b></span>
            {campaign && showContext && (
              <Link href={`/clients/${rec.clientId}/campaigns/${campaign.id}`} className="ml-auto text-[13px] font-medium text-brand hover:underline">
                Open campaign
              </Link>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h4 className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-3">{title}</h4>
      <p className="text-[13.5px] leading-relaxed">{children}</p>
    </div>
  );
}
