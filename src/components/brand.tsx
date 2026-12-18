import Link from "next/link";

/** Hard-hat mark in the portfolio's style (charcoal tile, safety-yellow line art). */
export function BrandMark({ className = "size-10 shrink-0" }: { className?: string }) {
  return (
    <svg viewBox="0 0 46 46" className={className} aria-hidden="true">
      <rect x="2" y="2" width="42" height="42" rx="13" fill="var(--charcoal)" />
      <g transform="translate(-0.3,-1.7) scale(0.28)" fill="none" stroke="var(--yellow)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M34 80 C34 46 54 24 80 24 C106 24 126 46 126 80" />
        <path d="M22 80 L138 80 C140 80 141 82 141 85 C141 90 136 93 128 93 L32 93 C24 93 19 90 19 85 C19 82 20 80 22 80 Z" />
        <path d="M80 24 V54" />
        <path d="M62 30 C58 40 56 50 56 62" />
        <path d="M98 30 C102 40 104 50 104 62" />
        <circle cx="80" cy="122" r="16" />
        <path d="M92 134 L106 148" />
      </g>
    </svg>
  );
}

export function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5">
      <BrandMark />
      <span className="leading-tight">
        <span className="block text-[15px] font-extrabold text-navy-deep">HSE Career Hunter</span>
        <span className="block text-[9.5px] font-bold uppercase tracking-[0.04em] whitespace-nowrap text-yellow-ink">Discover · Analyse · Apply · Track</span>
      </span>
    </Link>
  );
}
