import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ArrowRight, BarChart3, Eye, ShieldCheck, Sparkles } from "lucide-react";
import { Logo } from "@/components/Logo";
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

  const bars = [38, 52, 45, 63, 58, 74, 69, 86, 80, 95];

  return (
    <main className="relative min-h-screen overflow-clip bg-page px-4 py-10">
      {/* Soft moving colour behind everything. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="drift absolute -left-32 -top-32 h-[420px] w-[420px] rounded-full bg-[#1a73e8]/15 blur-3xl" />
        <div className="drift absolute -bottom-40 -right-24 h-[460px] w-[460px] rounded-full bg-[#7c4dff]/10 blur-3xl [animation-delay:-7s]" />
      </div>

      <div className="relative mx-auto grid w-full max-w-[1040px] items-center gap-10 lg:min-h-[calc(100vh-5rem)] lg:grid-cols-[1fr_440px]">
        {/* Left: what AdPilot does, with a live-looking preview. Hidden on small screens. */}
        <section className="hidden lg:block">
          <div className="rise">
            <Logo />
          </div>
          <h2 className="rise mt-8 max-w-[460px] text-[38px] font-semibold leading-[1.1] tracking-tight [animation-delay:80ms]">
            Better Google Ads results, <span className="bg-gradient-to-r from-[#1a73e8] to-[#7c4dff] bg-clip-text text-transparent">without the guesswork</span>
          </h2>
          <p className="rise mt-4 max-w-[440px] text-[15px] leading-relaxed text-ink-2 [animation-delay:160ms]">
            AdPilot reads your campaigns, spots wasted spend and suggests clear fixes. Nothing changes until you or your account manager clicks Apply.
          </p>

          <div className="rise group mt-8 max-w-[460px] [animation-delay:240ms] [perspective:1000px]">
            <div className="card p-5 shadow-[0_20px_50px_-20px_rgb(26_115_232/0.35)] transition-transform duration-500 group-hover:[transform:rotateX(4deg)_rotateY(-6deg)_translateY(-4px)]">
              <div className="flex items-center justify-between">
                <div className="text-[13px] font-medium text-ink-2">Conversions, last 30 days</div>
                <span className="flex items-center gap-1.5 rounded-full bg-good-soft px-2.5 py-1 text-[12px] font-medium text-good">
                  <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-good" /> +24%
                </span>
              </div>
              <div className="num mt-1 text-[28px] font-semibold tracking-tight">1,284</div>
              <div className="mt-4 flex h-28 items-end gap-2">
                {bars.map((h, i) => (
                  <div
                    key={i}
                    className="grow flex-1 rounded-t-md bg-gradient-to-t from-[#1a73e8] to-[#6aa8ff] opacity-80 transition-opacity hover:opacity-100"
                    style={{ height: `${h}%`, animationDelay: `${300 + i * 60}ms` }}
                  />
                ))}
              </div>
              <div className="mt-4 flex items-center gap-3 rounded-xl bg-brand-soft px-3.5 py-2.5 text-[13px]">
                <Sparkles size={16} className="shrink-0 text-brand" />
                <span><span className="font-medium">Suggestion:</span> raise the budget on your best campaign by 15%</span>
              </div>
            </div>
          </div>
        </section>

        {/* Right: sign in. */}
        <div className="mx-auto w-full max-w-[440px]">
          <div className="rise mb-6 flex justify-center lg:hidden">
            <Logo />
          </div>
          <div className="rise card px-7 py-8 shadow-[0_24px_60px_-30px_rgb(31_35_40/0.25)] [animation-delay:120ms]">
            <h1 className="text-center text-[24px] font-semibold leading-tight tracking-tight">Get started with your Google Ads account</h1>
            <p className="mt-2 text-center text-[14px] text-ink-2">Sign in with the Google account you use for Google Ads. There is nothing else to set up.</p>

            {error && (
              <p role="alert" className="mt-5 rounded-xl bg-bad-soft px-4 py-3 text-[13px] text-bad">{ERRORS[error] ?? error}</p>
            )}

            <a
              href="/api/google/connect"
              className="shine group relative mt-6 flex items-center justify-center gap-3 overflow-hidden rounded-full bg-brand px-5 py-3 text-[15px] font-medium text-white shadow-[0_8px_20px_-8px_rgb(26_115_232/0.8)] transition-all hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-8px_rgb(26_115_232/0.9)] active:translate-y-0"
            >
              <span className="grid h-6 w-6 place-items-center rounded-full bg-white text-[13px] font-bold text-brand">G</span>
              Continue with Google
              <ArrowRight size={17} className="-ml-1 transition-transform group-hover:translate-x-1" />
            </a>

            <ul className="mt-6 space-y-1">
              {points.map(({ Icon, title, text }, i) => (
                <li
                  key={title}
                  className="rise group flex cursor-default gap-3 rounded-xl p-2.5 transition-colors hover:bg-page"
                  style={{ animationDelay: `${240 + i * 90}ms` }}
                >
                  <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-soft text-brand transition-all duration-300 group-hover:scale-110 group-hover:bg-brand group-hover:text-white">
                    <Icon size={17} />
                  </span>
                  <div>
                    <div className="text-[14px] font-medium">{title}</div>
                    <div className="text-[13px] leading-relaxed text-ink-2">{text}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <p className="rise mt-4 text-center text-[13px] [animation-delay:500ms]">
            <a href="/api/google/connect?team=1" className="font-medium text-brand hover:underline">Team member? Sign in here</a>
          </p>
          <p className="mt-3 text-center text-[12.5px] leading-relaxed text-ink-2">
            Google will ask you to allow AdPilot to manage your Google Ads campaigns. You can remove this access at any time from your Google account.
          </p>
          <p className="mt-3 text-center text-[12.5px] text-ink-2">
            <a href="/privacy" className="hover:underline">Privacy policy</a> · <a href="/terms" className="hover:underline">Terms of service</a>
          </p>
        </div>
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
