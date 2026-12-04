import Link from "next/link";

/** Public pages (privacy policy, terms) that anyone can read without signing in. */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-page px-4 py-10">
      <div className="mx-auto w-full max-w-[720px]">
        <Link href="/login" className="mb-6 flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-brand text-[14px] font-bold text-white">A</span>
          <span className="text-[20px] font-medium tracking-tight">AdPilot</span>
        </Link>
        <article className="card px-7 py-8 text-[14px] leading-relaxed text-ink [&_h1]:text-[26px] [&_h1]:font-medium [&_h1]:tracking-tight [&_h2]:mt-7 [&_h2]:text-[17px] [&_h2]:font-medium [&_li]:mt-1.5 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
          {children}
        </article>
        <p className="mt-4 text-center text-[13px] text-ink-2">
          <Link href="/privacy" className="hover:underline">Privacy policy</Link> · <Link href="/terms" className="hover:underline">Terms of service</Link>
        </p>
      </div>
    </main>
  );
}
