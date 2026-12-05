/** AdPilot mark: a paper plane climbing over a rising trend line. */
export function LogoMark({ size = 32 }: { size?: number }) {
  // The gradient is CSS, not an SVG <linearGradient>: an SVG gradient id breaks when the copy holding it is display:none.
  return (
    <span
      aria-hidden="true"
      className="grid shrink-0 place-items-center bg-gradient-to-tr from-[#1a73e8] to-[#4f9bff] shadow-[0_4px_12px_-4px_rgb(26_115_232/0.6)]"
      style={{ width: size, height: size, borderRadius: size * 0.28 }}
    >
      <svg width={size} height={size} viewBox="0 0 32 32">
        <path d="M7 22.5l5-5 3.5 3 6.5-7" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M25.5 7.5L14 12.2l4.1 1.7 1.7 4.1z" fill="#fff" />
      </svg>
    </span>
  );
}

/** "AdPilot by Adtrafix" lockup used on the login, legal pages and sidebar. */
export function Logo({ size = "md" }: { size?: "sm" | "md" }) {
  const sm = size === "sm";
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark size={sm ? 28 : 34} />
      <span className="flex flex-col leading-none">
        <span className={`${sm ? "text-[17px]" : "text-[20px]"} font-semibold tracking-tight text-ink`}>AdPilot</span>
        <span className={`${sm ? "text-[10.5px]" : "text-[11.5px]"} mt-1 font-medium text-ink-3`}>
          by <span className="text-brand">Adtrafix</span>
        </span>
      </span>
    </span>
  );
}
