import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { BarChart3, Eye, ShieldCheck } from "lucide-react";
import { getViewer } from "@/lib/server/auth";
import { authEnabled } from "@/lib/server/google-ads";

const ERRORS: Record<string, string> = {
  declined: "Google sign-in was cancelled, so nothing was connected.",
  state: "The sign-in could not be verified. Please try again.",
};

async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await connection();
  if (!authEnabled() || (await getViewer())) redirect("/");
  const { error } = await searchParams;

  const points = [
    { Icon: BarChart3, title: "Your campaigns, imported in a minute", text: "We read your Google Ads accounts and show performance, budgets and what to improve." },
    { Icon: ShieldCheck, title: "Your account manager can optimise for you", text: "The access you grant lets our team apply budget, bidding and keyword changes on your behalf." },
    { Icon: Eye, title: "You see every change", text: "Each change is logged with what was changed, from what to what, by whom and when." },
  ];

  return (
    <main className="grid min-h-screen place-items-center bg-page px-4 py-10">
      <div className="w-full max-w-[460px]">
        <div className="mb-6 flex items-center justify-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-brand text-[14px] font-bold text-white">A</span>
          <span className="text-[20px] font-medium tracking-tight">AdPilot</span>
        </div>
        <div className="card px-7 py-8">
          <h1 className="text-center text-[24px] font-medium leading-tight tracking-tight">Get started with your Google Ads account</h1>
          <p className="mt-2 text-center text-[14px] text-ink-2">Sign in with the Google account you use for Google Ads. There is nothing else to set up.</p>

          {error && (
            <p role="alert" className="mt-5 rounded-xl bg-bad-soft px-4 py-3 text-[13px] text-bad">{ERRORS[error] ?? error}</p>
          )}

          <a
            href="/api/google/connect"
            className="mt-6 flex items-center justify-center gap-3 rounded-full bg-brand px-5 py-3 text-[15px] font-medium text-white hover:brightness-95"
          >
            <span className="grid h-6 w-6 place-items-center rounded-full bg-white text-[13px] font-bold text-brand">G</span>
            Continue with Google
          </a>

          <ul className="mt-7 space-y-4">
            {points.map(({ Icon, title, text }) => (
              <li key={title} className="flex gap-3">
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-brand"><Icon size={16} /></span>
                <div>
                  <div className="text-[14px] font-medium">{title}</div>
                  <div className="text-[13px] leading-relaxed text-ink-2">{text}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-4 text-center text-[13px]">
          <a href="/api/google/connect?team=1" className="font-medium text-brand hover:underline">Team member? Sign in here</a>
        </p>
        <p className="mt-3 text-center text-[12.5px] leading-relaxed text-ink-2">
          Google will ask you to allow AdPilot to manage your Google Ads campaigns. You can remove this access at any time from your Google account.
        </p>
        <p className="mt-3 text-center text-[12.5px] text-ink-2">
          <a href="/privacy" className="hover:underline">Privacy policy</a> · <a href="/terms" className="hover:underline">Terms of service</a>
        </p>
      </div>
    </main>
  );
}

export default function LoginPage(props: { searchParams: Promise<{ error?: string }> }) {
  return (
    <Suspense>
      <Login {...props} />
    </Suspense>
  );
}
