import { cn } from "@/lib/utils";

export function scoreTone(score: number) {
  if (score >= 85) return { ring: "var(--teal)", text: "text-teal-ink", label: "Strong match" };
  if (score >= 70) return { ring: "var(--cyan)", text: "text-cyan-ink", label: "Good match" };
  if (score >= 55) return { ring: "var(--gold)", text: "text-yellow-ink", label: "Possible match" };
  return { ring: "#94a3b8", text: "text-muted-foreground", label: "Low match" };
}

export function ScoreRing({ score, size = 64, className }: { score: number | null; size?: number; className?: string }) {
  if (score === null) {
    return (
      <div className={cn("grid place-items-center rounded-full border-2 border-dashed border-border text-[11px] font-bold text-muted-foreground", className)} style={{ width: size, height: size }}>
        n/a
      </div>
    );
  }
  const tone = scoreTone(score);
  return (
    <div
      className={cn("relative grid shrink-0 place-items-center rounded-full", className)}
      style={{ width: size, height: size, background: `conic-gradient(${tone.ring} ${score * 3.6}deg, var(--grey) 0deg)` }}
      role="img"
      aria-label={`${score}% match, ${tone.label}`}
    >
      <div className="grid place-items-center rounded-full bg-white" style={{ width: size - 10, height: size - 10 }}>
        <span className={cn("font-extrabold leading-none", tone.text)} style={{ fontSize: size / 3.6 }}>{score}%</span>
      </div>
    </div>
  );
}

export function EligibilityPill({ status }: { status: string | null | undefined }) {
  if (status === "eligible") return <span className="pill-teal">Eligible</span>;
  if (status === "needs_verification") return <span className="pill-yellow !px-2.5 !py-0.5 !text-[11px]">Check requirements</span>;
  if (status === "not_eligible") return <span className="pill-red">Mandatory gap</span>;
  return <span className="pill-grey">Not scored</span>;
}

export function ClassificationPill({ score }: { score: number | null }) {
  if (score === null) return null;
  const t = scoreTone(score);
  const cls = score >= 85 ? "pill-teal" : score >= 70 ? "pill-cyan" : score >= 55 ? "pill-yellow !px-2.5 !py-0.5 !text-[11px]" : "pill-grey";
  return <span className={cls}>{t.label}</span>;
}
