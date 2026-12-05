"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight, Ban, Check, ChevronDown, CircleAlert, CircleCheck, Clock, Eye, Gauge, GitBranch, Lightbulb, ListChecks, LoaderCircle,
  Pencil, Plus, Repeat, RotateCcw, ShieldCheck, TrendingDown, TrendingUp, Wrench, X, Zap, type LucideIcon,
} from "lucide-react";
import { canApply } from "@/lib/apply";
import { setRecStatus, useStore } from "@/lib/store";
import type { ProposedGroup, Recommendation } from "@/lib/types";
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
            {(rec.channel ?? campaign?.channel) && (
              <span className="rounded-full border border-line px-2 py-0.5 text-[11.5px] font-medium text-ink-2">{rec.channel ?? campaign?.channel}</span>
            )}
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
          <div className="mb-5 flex items-start gap-3 rounded-xl bg-gradient-to-r from-brand-soft to-transparent px-4 py-3">
            <Lightbulb size={18} className="mt-0.5 shrink-0 text-brand" />
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium leading-relaxed">{firstSentence(rec.diagnosis)}</p>
              <div className="mt-2 flex flex-wrap gap-2 text-[12px]">
                <Chip Icon={TrendingUp}>{rec.impact}</Chip>
                <Chip Icon={Clock}>{rec.effort}</Chip>
                <Chip Icon={Gauge}>{rec.confidence} confidence</Chip>
              </div>
            </div>
          </div>

          {rec.structure && rec.structure.length > 0 && <ProposedStructure groups={rec.structure} />}

          {rec.changes.length > 0 && (
            <section className="mb-5">
              <h4 className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-ink-3">
                Exact changes · {rec.changes.filter((c) => !isPassive(c.action)).length}
              </h4>
              <ul className="space-y-2">
                {rows.map(({ change, allowed }, i) => {
                  const result = results[i];
                  const v = verb(change.action);
                  const passive = isPassive(change.action);
                  return (
                    <li
                      key={i}
                      className={`group flex items-start gap-3 rounded-xl border p-3 transition-all hover:-translate-y-px hover:shadow-[0_6px_16px_-10px_rgb(31_35_40/0.35)] ${
                        passive ? "border-good/25 bg-good-soft/40" : "border-line bg-surface"
                      }`}
                    >
                      <div className="pt-1">
                        {result?.ok ? (
                          <CircleCheck size={16} className="text-good" aria-label="Applied" />
                        ) : allowed.ok && !readOnly ? (
                          <input
                            type="checkbox"
                            aria-label={`Include: ${change.action} ${change.item}`}
                            className="h-4 w-4 accent-[var(--color-brand)]"
                            checked={picked.has(i)}
                            disabled={busy || Boolean(status)}
                            onChange={() => toggle(i)}
                          />
                        ) : null}
                      </div>
                      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${v.tone} transition-transform group-hover:scale-110`}>
                        <v.Icon size={16} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13.5px] leading-snug">
                          <span className="font-semibold">{change.action}</span> <span className="text-ink">{change.item}</span>
                        </div>
                        {(change.from || change.to) && (
                          <div className="num mt-1.5 flex flex-wrap items-center gap-1.5 text-[12.5px]">
                            {change.from && <span className="rounded-md bg-page px-2 py-0.5 text-ink-2 line-through decoration-ink-3/40">{change.from}</span>}
                            {change.from && change.to && <ArrowRight size={13} className="text-ink-3" />}
                            {change.to && <span className={`rounded-md px-2 py-0.5 font-medium ${passive ? "bg-good-soft text-good" : "bg-brand-soft text-brand"}`}>{change.to}</span>}
                          </div>
                        )}
                        {change.note && <div className="num mt-1 text-[12px] text-ink-3">{change.note}</div>}
                        {result && !result.ok && <div className="mt-1 text-[12px] text-bad">Failed: {result.message}</div>}
                      </div>
                      <div className="shrink-0 pt-0.5">
                        {allowed.ok ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-[11.5px] font-medium text-brand">
                            <Zap size={11} /> Applies from here
                          </span>
                        ) : (
                          <span className="rounded-full bg-page px-2 py-0.5 text-[11.5px] text-ink-2">
                            {passive ? "No change" : allowed.reason === "Manual" ? "By hand" : allowed.reason}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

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

          <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {rec.evidence.map((e) => (
              <Stat key={e.label} label={e.label} value={e.value} />
            ))}
          </div>

          <Details rec={rec} />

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

const GROUP_TONE: Record<ProposedGroup["status"], { label: string; pill: string; bar: string }> = {
  new: { label: "New", pill: "bg-brand-soft text-brand", bar: "bg-brand" },
  expand: { label: "Expand", pill: "bg-warn-soft text-warn", bar: "bg-warn" },
  keep: { label: "Keep", pill: "bg-good-soft text-good", bar: "bg-good" },
  brand: { label: "Own campaign", pill: "bg-page text-ink-2 ring-1 ring-inset ring-line-strong", bar: "bg-ink-3" },
};

/** The ad groups keyword research suggests, with what exists today and what to add. */
function ProposedStructure({ groups }: { groups: ProposedGroup[] }) {
  const [all, setAll] = useState(false);
  const max = Math.max(1, ...groups.map((g) => g.searches));
  const shown = all ? groups : groups.slice(0, 5);
  return (
    <section className="mb-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[12px] font-semibold uppercase tracking-wider text-ink-3">Proposed structure · from Keyword Planner</h4>
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {(["keep", "expand", "new"] as const).map((k) => (
            <span key={k} className={`rounded-full px-2 py-px font-medium ${GROUP_TONE[k].pill}`}>
              {GROUP_TONE[k].label} {groups.filter((g) => g.status === k).length}
            </span>
          ))}
        </div>
      </div>
      <ul className="space-y-2">
        {shown.map((g) => {
          const tone = GROUP_TONE[g.status];
          const chips = [...g.existing.slice(0, 4).map((t) => ({ t, have: true })), ...g.add.slice(0, 6).map((t) => ({ t, have: false }))];
          const more = g.existing.length + g.add.length - chips.length;
          return (
            <li key={g.name} className="rounded-xl border border-line bg-surface p-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className={`rounded-full px-2 py-px text-[11px] font-medium ${tone.pill}`}>{tone.label}</span>
                <span className="text-[13.5px] font-semibold">{g.name}</span>
                {g.from.length > 0 && <span className="truncate text-[12px] text-ink-3">in {g.from.slice(0, 2).map((f) => `"${f}"`).join(", ")}{g.from.length > 2 ? ` +${g.from.length - 2}` : ""}</span>}
                <span className="num ml-auto text-[12.5px] font-medium">
                  {g.searches.toLocaleString("en-IN")}
                  <span className="font-normal text-ink-3"> searches/mo</span>
                </span>
                {g.bid && <span className="num rounded-md bg-page px-1.5 py-px text-[11.5px] text-ink-2">bid {g.bid}</span>}
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-page" aria-hidden>
                <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${Math.max(3, (g.searches / max) * 100)}%` }} />
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {chips.map(({ t, have }) => (
                  <span
                    key={t}
                    title={have ? "Already a keyword" : "Researched: add this keyword"}
                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] ${have ? "border border-line text-ink-2" : "bg-brand-soft text-brand"}`}
                  >
                    {have ? <Check size={11} /> : <Plus size={11} />}
                    {t}
                  </span>
                ))}
                {more > 0 && <span className="px-1 py-0.5 text-[12px] text-ink-3">+{more} more</span>}
              </div>
            </li>
          );
        })}
      </ul>
      {groups.length > 5 && (
        <button onClick={() => setAll(!all)} className="mt-2 text-[12.5px] font-medium text-brand hover:underline">
          {all ? "Show fewer" : `Show all ${groups.length} ad groups`}
        </button>
      )}
    </section>
  );
}

/** Icon and colour for a change, from its verb. */
function verb(action: string): { Icon: LucideIcon; tone: string } {
  const a = action.toLowerCase();
  if (/^(keep|hold)/.test(a)) return { Icon: ShieldCheck, tone: "bg-good-soft text-good" };
  if (/observation/.test(a)) return { Icon: Eye, tone: "bg-brand-soft text-brand" };
  if (/negative|pause|exclude|lower|cut|remove/.test(a)) return { Icon: a.startsWith("lower") ? TrendingDown : Ban, tone: "bg-bad-soft text-bad" };
  if (/raise|increase|broaden|scale/.test(a)) return { Icon: TrendingUp, tone: "bg-good-soft text-good" };
  if (/rewrite|headline|ad strength|re-cut/.test(a)) return { Icon: Pencil, tone: "bg-[#f3e8fd] text-[#8430ce]" };
  if (/split|move|merge|one campaign/.test(a)) return { Icon: GitBranch, tone: "bg-warn-soft text-warn" };
  if (/switch|consider/.test(a)) return { Icon: Repeat, tone: "bg-brand-soft text-brand" };
  if (/fix|check|landing/.test(a)) return { Icon: Wrench, tone: "bg-warn-soft text-warn" };
  if (/add|create/.test(a)) return { Icon: Plus, tone: "bg-brand-soft text-brand" };
  return { Icon: Zap, tone: "bg-brand-soft text-brand" };
}

/** The opening of the diagnosis: its first sentence, or two when the first is only a few words. */
const firstSentence = (text: string) => {
  // Split only where a full stop is followed by a space, so "₹6.3L" and "2.15x" stay whole.
  const sentences = text.split(/(?<=[.!?])\s+/);
  const lead = sentences[0].trim();
  return (lead.length < 60 && sentences[1] ? `${lead} ${sentences[1].trim()}` : lead).trim();
};

function Chip({ Icon, children }: { Icon: LucideIcon; children: React.ReactNode }) {
  return (
    <span className="num inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-ink-2">
      <Icon size={13} className="text-brand" /> {children}
    </span>
  );
}

/** One piece of evidence; percentages get a small bar so they read at a glance. */
function Stat({ label, value }: { label: string; value: string }) {
  const m = value.match(/^(-?\d+(?:\.\d+)?)%/);
  const pctValue = m ? Math.max(0, Math.min(100, Number(m[1]))) : null;
  return (
    <div className="rounded-xl border border-line bg-page px-3 py-2.5 transition-colors hover:border-line-strong hover:bg-surface">
      <div className="text-[11.5px] leading-tight text-ink-2">{label}</div>
      <div className="num mt-1 text-[16px] font-semibold tracking-tight">{value}</div>
      {pctValue !== null && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-brand transition-[width] duration-700" style={{ width: `${pctValue}%` }} />
        </div>
      )}
    </div>
  );
}

type TabKey = "steps" | "why" | "after";

/** The explanation, split into tabs so only one part is on screen at a time. Steps can be ticked off. */
function Details({ rec }: { rec: Recommendation }) {
  const [tab, setTab] = useState<TabKey>("steps");
  const [done, setDone] = useState<Set<number>>(new Set());
  const tabs: { key: TabKey; label: string; Icon: LucideIcon }[] = [
    { key: "steps", label: `Steps · ${done.size}/${rec.actions.length}`, Icon: ListChecks },
    { key: "why", label: "Why", Icon: Lightbulb },
    { key: "after", label: "Afterwards", Icon: Eye },
  ];
  const flip = (i: number) =>
    setDone((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  return (
    <div className="rounded-xl border border-line">
      <div role="tablist" className="flex gap-1 border-b border-line p-1.5">
        {tabs.map(({ key, label, Icon }) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${
              tab === key ? "bg-brand-soft text-brand" : "text-ink-2 hover:bg-page hover:text-ink"
            }`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      <div className="p-4">
        {tab === "steps" && (
          <>
            <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-line">
              <div className="h-full rounded-full bg-good transition-[width] duration-500" style={{ width: `${(done.size / Math.max(1, rec.actions.length)) * 100}%` }} />
            </div>
            <ol className="space-y-1">
              {rec.actions.map((a, i) => (
                <li key={i}>
                  <button
                    onClick={() => flip(i)}
                    aria-pressed={done.has(i)}
                    className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13.5px] leading-relaxed transition-colors hover:bg-page"
                  >
                    <span
                      className={`num mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold transition-colors ${
                        done.has(i) ? "bg-good text-white" : "bg-brand-soft text-brand"
                      }`}
                    >
                      {done.has(i) ? <Check size={12} /> : i + 1}
                    </span>
                    <span className={done.has(i) ? "text-ink-3 line-through" : ""}>{a}</span>
                  </button>
                </li>
              ))}
            </ol>
          </>
        )}
        {tab === "why" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-1 text-[12px] font-semibold uppercase tracking-wider text-ink-3">What we see</div>
              <p className="text-[13.5px] leading-relaxed">{rec.diagnosis}</p>
            </div>
            <div>
              <div className="mb-1 text-[12px] font-semibold uppercase tracking-wider text-ink-3">Why it matters</div>
              <p className="text-[13.5px] leading-relaxed">{rec.why}</p>
            </div>
          </div>
        )}
        {tab === "after" && (
          <div className="flex items-start gap-3">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-good-soft text-good">
              <Eye size={16} />
            </span>
            <p className="text-[13.5px] leading-relaxed">{rec.watch}</p>
          </div>
        )}
      </div>
    </div>
  );
}
