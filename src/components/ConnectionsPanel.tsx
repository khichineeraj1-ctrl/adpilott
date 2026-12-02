"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, CircleCheck, Copy, LoaderCircle, RefreshCw } from "lucide-react";
import { useData } from "./DataProvider";
import { PageHeader, PlatformBadge } from "./ui";

interface GoogleStatus {
  missingEnv: string[];
  redirectUri: string;
  signupUrl: string;
  connectedAt: string | null;
  syncedAt: string | null;
  syncedIds: string[];
}

interface Signup {
  id: string;
  email: string;
  name?: string;
  role: "admin" | "manager" | "client";
  joinedAt: string;
  syncedAt: string | null;
  connected: boolean;
  accounts: string[];
}

interface Account {
  id: string;
  name: string;
  currency: string;
}

const formatId = (id: string) => id.replace(/(\d{3})(\d{3})(\d{4})/, "$1-$2-$3");
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function ConnectionsPanel({ google, signups }: { google: GoogleStatus; signups: Signup[] }) {
  const router = useRouter();
  const { viewer } = useData();
  const connected = Boolean(google.connectedAt);
  const isAdmin = viewer?.role === "admin";

  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set(google.syncedIds));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [result, setResult] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const autoImported = useRef(false);

  const sync = useCallback(
    async (body: { accountIds?: string[]; all?: true; userId?: string }, label: string) => {
      setBusy(label);
      setError(null);
      setResult(null);
      try {
        const res = await fetch("/api/google/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        setNotes(data.failed ?? []);
        if (data.synced > 0) {
          setResult(`Imported ${data.synced} account${data.synced === 1 ? "" : "s"} and ${data.campaigns} campaigns.`);
          router.refresh();
        } else {
          setError("Nothing was imported.");
        }
      } catch (e) {
        setError((e as Error).message || "Import failed.");
      } finally {
        setBusy(null);
      }
    },
    [router],
  );

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    fetch("/api/google/accounts")
      .then(async (res) => ({ ok: res.ok, body: await res.json() }))
      .then(({ ok, body }) => {
        if (cancelled) return;
        if (!ok) return setError(body.error ?? "Could not load accounts.");
        setAccounts(body.accounts);
        setNotes(body.warnings ?? []);
        // First visit after signing up: bring everything in without being asked.
        if (google.syncedIds.length === 0 && body.accounts.length > 0 && !autoImported.current) {
          autoImported.current = true;
          setPicked(new Set(body.accounts.map((a: Account) => a.id)));
          void sync({ all: true }, "sync");
        }
      })
      .catch(() => !cancelled && setError("Could not reach the server."));
    return () => {
      cancelled = true;
    };
  }, [connected, google.syncedIds.length, sync]);

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function disconnect() {
    if (!window.confirm("Disconnect your Google Ads accounts? Their data is removed from AdPilot and you are signed out.")) return;
    setBusy("disconnect");
    await fetch("/api/google/disconnect", { method: "POST" });
    window.location.assign(new URL("/login", window.location.origin)); // full reload on purpose, to drop everything held in memory
  }

  async function copyLink() {
    await navigator.clipboard.writeText(google.signupUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const setupNeeded = google.missingEnv.length > 0;

  return (
    <>
      <PageHeader
        title={viewer?.role === "client" ? "My accounts" : "Connections"}
        subtitle={viewer?.role === "client" ? "The Google Ads accounts your login brought in." : "Onboard clients and link ad accounts so the app runs on real data."}
        showRange={false}
      />

      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-bad/30 bg-bad-soft px-4 py-3 text-[13px] text-bad">
          <CircleAlert size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {result && (
        <div role="status" className="mb-4 flex items-start gap-2 rounded-xl border border-good/30 bg-good-soft px-4 py-3 text-[13px] text-good">
          <CircleCheck size={16} className="mt-0.5 shrink-0" />
          <span>{result}</span>
        </div>
      )}

      {setupNeeded && (
        <section className="card mb-4 px-5 py-4 text-[13.5px] leading-relaxed">
          <h2 className="text-[15px] font-semibold">One-time setup for you, not your clients</h2>
          <p className="mt-1 text-ink-2">
            You register AdPilot with Google once. After that, every client just clicks <b className="font-medium text-ink">Continue with Google</b> and never sees any of this.
          </p>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-ink-2">
            <li>In Google Cloud Console, create an OAuth client of type <b className="font-medium text-ink">Web application</b> and enable the Google Ads API for that project.</li>
            <li>Add this as an authorised redirect URI: <code className="rounded bg-page px-1.5 py-0.5 text-[12.5px] text-ink">{google.redirectUri}</code></li>
            <li>In your Google Ads manager account, open Admin → API Center and copy the developer token.</li>
            <li>
              Copy <code className="rounded bg-page px-1.5 py-0.5 text-[12.5px] text-ink">.env.example</code> to{" "}
              <code className="rounded bg-page px-1.5 py-0.5 text-[12.5px] text-ink">.env.local</code>, fill in these values, and restart the app:
            </li>
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            {google.missingEnv.map((name) => (
              <code key={name} className="rounded-lg border border-line bg-page px-2 py-1 text-[12.5px]">{name}</code>
            ))}
          </div>
        </section>
      )}

      {isAdmin && (
        <section className="card mb-4 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h2 className="text-[15px] font-semibold">Onboard a client</h2>
              <p className="mt-1 text-[13px] text-ink-2">Send this link. They sign in with Google and their accounts appear here.</p>
            </div>
            <div className="flex items-center gap-2">
              <code className="rounded-full border border-line bg-page px-3 py-1.5 text-[12.5px]">{google.signupUrl}</code>
              <button onClick={copyLink} className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-[13px] font-medium text-white hover:brightness-95">
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy link"}
              </button>
            </div>
          </div>
          {signups.length === 0 ? (
            <p className="px-5 py-6 text-[13px] text-ink-2">No clients have signed up yet.</p>
          ) : (
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[12px] text-ink-2">
                  <th className="py-2.5 pl-5 pr-3 font-medium">Client login</th>
                  <th className="px-3 py-2.5 font-medium">Google Ads accounts</th>
                  <th className="px-3 py-2.5 font-medium">Joined</th>
                  <th className="px-3 py-2.5 font-medium">Last import</th>
                  <th className="py-2.5 pl-3 pr-5" />
                </tr>
              </thead>
              <tbody>
                {signups.map((s) => (
                  <tr key={s.id} className="border-b border-line last:border-b-0">
                    <td className="py-3 pl-5 pr-3">
                      <div className="font-medium">{s.name ?? s.email}</div>
                      <div className="text-[12px] text-ink-2">{s.email}{s.role === "admin" && " · admin"}</div>
                    </td>
                    <td className="px-3 py-3">
                      {s.accounts.length ? s.accounts.join(", ") : <span className="text-ink-3">{s.connected ? "None imported yet" : "Disconnected"}</span>}
                    </td>
                    <td className="num px-3 py-3 text-ink-2">{when(s.joinedAt)}</td>
                    <td className="num px-3 py-3 text-ink-2">{s.syncedAt ? when(s.syncedAt) : "–"}</td>
                    <td className="py-3 pl-3 pr-5 text-right">
                      <button
                        onClick={() => sync({ userId: s.id }, s.id)}
                        disabled={busy !== null || !s.connected}
                        className="inline-flex items-center gap-1.5 rounded-full border border-line-strong px-3 py-1.5 text-[12.5px] font-medium hover:bg-page disabled:opacity-50"
                      >
                        {busy === s.id ? <LoaderCircle size={13} className="animate-spin" /> : <RefreshCw size={13} />} Refresh data
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {connected && (
        <section className="card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h2 className="flex items-center gap-2 text-[15px] font-semibold">
                <PlatformBadge platform="google" /> <span className="font-normal text-ink-2">· {viewer?.email}</span>
              </h2>
              <p className="mt-1 text-[13px] text-ink-2">{google.syncedAt ? `Last imported ${when(google.syncedAt)}` : "Not imported yet"}</p>
            </div>
            <button onClick={disconnect} disabled={busy !== null} className="rounded-full border border-line-strong px-3 py-1.5 text-[13px] font-medium hover:bg-page disabled:opacity-50">
              Disconnect
            </button>
          </div>
          <div className="px-5 py-4">
            {busy === "sync" && google.syncedIds.length === 0 && (
              <p className="mb-3 flex items-center gap-2 rounded-xl bg-brand-soft px-4 py-3 text-[13px] font-medium text-brand">
                <LoaderCircle size={15} className="animate-spin" /> Importing your Google Ads accounts. This usually takes under a minute.
              </p>
            )}
            {!accounts && !error && (
              <p className="flex items-center gap-2 text-[13px] text-ink-2">
                <LoaderCircle size={15} className="animate-spin" /> Finding your Google Ads accounts…
              </p>
            )}
            {accounts && accounts.length === 0 && (
              <p className="text-[13px] text-ink-2">
                {viewer?.email} has no active Google Ads accounts. Sign in with the Google account that has access to Google Ads.
              </p>
            )}
            {accounts && accounts.length > 0 && (
              <>
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {accounts.map((a) => (
                    <li key={a.id}>
                      <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-page">
                        <input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={picked.has(a.id)} onChange={() => toggle(a.id)} />
                        <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{a.name}</span>
                        <span className="num text-[12.5px] text-ink-2">{formatId(a.id)} · {a.currency}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    onClick={() => sync({ accountIds: [...picked] }, "sync")}
                    disabled={busy !== null || picked.size === 0}
                    className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-[13px] font-medium text-white hover:brightness-95 disabled:opacity-50"
                  >
                    {busy === "sync" ? <LoaderCircle size={15} className="animate-spin" /> : <RefreshCw size={14} />}
                    {busy === "sync" ? "Importing…" : `Import ${picked.size} account${picked.size === 1 ? "" : "s"}`}
                  </button>
                  <span className="text-[12.5px] text-ink-2">Pulls the last 90 days.</span>
                </div>
              </>
            )}
            {notes.length > 0 && (
              <ul className="mt-4 space-y-1 rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-[12.5px] text-warn">
                {notes.map((n) => <li key={n}>{n}</li>)}
              </ul>
            )}
          </div>
        </section>
      )}

      <section className="card mt-4 flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <h2 className="text-[15px] font-semibold"><PlatformBadge platform="meta" /></h2>
          <p className="mt-1 text-[13px] text-ink-2">Not available yet.</p>
        </div>
        <span className="rounded-full bg-page px-2.5 py-1 text-[12px] text-ink-2">Coming next</span>
      </section>
    </>
  );
}
