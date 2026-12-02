import { Suspense } from "react";
import { connection } from "next/server";
import { ArrowRight, CircleAlert, CircleCheck } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { getViewer } from "@/lib/server/auth";
import { activityFor, authEnabled } from "@/lib/server/google-ads";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

/** Every change applied to an ad account from the app. Clients see their own accounts; admins see all. */
async function Log() {
  await connection();
  const viewer = authEnabled() ? await getViewer() : null;
  const entries = viewer ? await activityFor(viewer) : [];

  if (entries.length === 0) {
    return (
      <div className="card px-5 py-10 text-center text-ink-2">
        {viewer
          ? "No changes have been applied yet. When your account manager applies a recommendation, it appears here."
          : "Changes applied to connected accounts appear here. Nothing is connected yet."}
      </div>
    );
  }

  return (
    <section className="card overflow-x-auto">
      <table className="w-full min-w-[820px] text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[12px] text-ink-2">
            <th className="py-2.5 pl-5 pr-3 font-medium">When</th>
            <th className="px-3 py-2.5 font-medium">Account · campaign</th>
            <th className="px-3 py-2.5 font-medium">Change</th>
            <th className="px-3 py-2.5 font-medium">Why</th>
            <th className="py-2.5 pl-3 pr-5 font-medium">Applied by</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e, i) => (
            <tr key={i} className="border-b border-line align-top last:border-b-0">
              <td className="num whitespace-nowrap py-3 pl-5 pr-3 text-ink-2">{when(e.at)}</td>
              <td className="px-3 py-3">
                <div className="font-medium">{e.client}</div>
                <div className="text-[12px] text-ink-2">{e.campaign}</div>
              </td>
              <td className="px-3 py-3">
                <div className="flex items-start gap-1.5">
                  {e.ok ? <CircleCheck size={15} className="mt-0.5 shrink-0 text-good" aria-label="Applied" /> : <CircleAlert size={15} className="mt-0.5 shrink-0 text-bad" aria-label="Failed" />}
                  <div>
                    <span className="font-medium">{e.action}</span> {e.item}
                    <div className="num mt-0.5 flex flex-wrap items-center gap-1.5 text-[12.5px]">
                      {e.from && <span className="text-ink-2">{e.from}</span>}
                      {e.from && e.to && <ArrowRight size={12} className="text-ink-3" />}
                      {e.to && <span className="font-medium">{e.to}</span>}
                    </div>
                    {!e.ok && <div className="mt-0.5 text-[12px] text-bad">Failed: {e.error}</div>}
                  </div>
                </div>
              </td>
              <td className="max-w-[260px] px-3 py-3 text-ink-2">{e.recommendation}</td>
              <td className="py-3 pl-3 pr-5 text-ink-2">{e.by}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export default function ActivityPage() {
  return (
    <>
      <PageHeader title="Activity" subtitle="Every change applied to your ad accounts from AdPilot: what changed, from what to what, why, and who did it." showRange={false} />
      <Suspense>
        <Log />
      </Suspense>
    </>
  );
}
