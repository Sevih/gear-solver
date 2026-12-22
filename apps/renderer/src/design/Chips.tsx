import type { ReactNode } from "react";
import { cx } from "./cx.js";

/** Generic small pill. */
export function Pill({
  children, tone = "neutral", className,
}: { children: ReactNode; tone?: "neutral" | "violet" | "amber" | "emerald" | "rose"; className?: string }) {
  const tones: Record<string, string> = {
    neutral: "border-white/7 bg-white/4 text-zinc-300",
    violet: "border-violet-400/30 bg-violet-500/15 text-violet-100",
    amber: "border-amber-400/25 bg-amber-500/10 text-amber-200",
    emerald: "border-emerald-400/25 bg-emerald-500/10 text-emerald-200",
    rose: "border-rose-400/25 bg-rose-500/10 text-rose-200",
  };
  return (
    <span className={cx(
      "inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[10px] font-medium uppercase tracking-wider",
      tones[tone], className,
    )}>{children}</span>
  );
}
