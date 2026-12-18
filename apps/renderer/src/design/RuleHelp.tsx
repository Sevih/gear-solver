/**
 * The (?) after a one-line headline (sevih 18/12): the rule in a title, its
 * detail as a list, on hover or focus (`HoverCard`). Used by the Optimizer's
 * line above the results, the team banner and Re-optimize presets.
 */
import type { ReactNode } from "react";
import { HoverCard } from "./HoverCard.js";

export function RuleHelp({ title, details, extra }: { title: string; details: readonly string[]; extra?: ReactNode }) {
  return (
    <HoverCard
      maxWidth={360}
      content={
        <div className="flex flex-col gap-1 text-left text-[11px] leading-snug">
          <div className="font-semibold text-white">{title.charAt(0).toUpperCase() + title.slice(1)}</div>
          <ul className="flex flex-col gap-0.5 text-white/75">
            {details.map((d, i) => <li key={i}>• {d}</li>)}
          </ul>
          {extra}
        </div>
      }
    >
      <span
        role="img"
        aria-label={`${title}: ${details.join(" ")}`}
        data-rule-help=""
        className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-cyan-300/50 bg-cyan-400/10 text-[10px] font-semibold text-cyan-200"
      >?</span>
    </HoverCard>
  );
}
