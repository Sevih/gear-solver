/**
 * Builder footer — per-slot pool sizes and solve counts.
 */
import { useSyncExternalStore } from "react";
import { SlotIcon } from "../../design/EquipmentIcon.js";
import { HoverHint } from "../../design/HoverHint.js";
import type { SlotId } from "../../design/tokens.js";
import type { PoolSizes } from "../../lib/solver/types.js";
import { RETRY_TEXT, type SolveCountsStore } from "./solveCounts.js";
import { compact } from "../../lib/format.js";

/* ─────────────────────────────────────────────────────────────────────────
 * Filter / Search details footer — horizontal stat strip pinned at the
 * bottom of the screen. Same data the right-sidebar block used to carry,
 * just laid out left-to-right with `|` separators so it fits on one line.
 * ───────────────────────────────────────────────────────────────────────── */
export function FilterFooter({
  progress, poolSizes, solving, workerCount, durationMs,
}: {
  /** Live counts — subscribed here, not passed down, so a tick doesn't
   *  re-render the Builder screen. */
  progress: SolveCountsStore;
  poolSizes: PoolSizes | null;
  solving: boolean;
  /** Resolved solver worker-pool size — pinned at the far right so the user
   *  can confirm the search parallelism at a glance. */
  workerCount: number;
  /** Wall-clock of the last completed solve (ms), or null while solving / before
   *  the first solve. Shown so the user can gauge solver speed at a glance. */
  durationMs: number | null;
}) {
  const { permutations, retry } = useSyncExternalStore(progress.subscribe, progress.get, progress.get);
  // Slots rendered in the same order the inventory tab uses so the user's
  // eye-flow is identical across tabs.
  const slots: SlotId[] = ["weapon", "helmet", "armor", "gloves", "boots", "accessory", "exclusive", "talisman"];
  return (
    <footer className="fixed bottom-0 left-0 right-0 z-30 flex flex-nowrap items-center gap-x-3 overflow-x-auto [scrollbar-width:none] whitespace-nowrap border-t border-white/8 bg-bg-elev-2/95 px-3 py-1.5 text-[12px] tabular-nums backdrop-blur-sm">
      <HoverHint
        className="text-[12px] font-semibold text-white/70"
        name="Pieces kept"
        text="Live counts of how many pieces survive each filter, plus total permutations explored."
      />
      {slots.map((slot) => {
        const ps = poolSizes?.[slot];
        return <FilterChip key={slot} slot={slot} hit={ps?.hit ?? 0} of={ps?.of ?? 0} />;
      })}
      <span className="text-white/20">|</span>
      {permutations > 0 && (
        <span title="Combinations of the pieces kept: what the search covers">
          <span className="text-white">{compact(permutations)}</span> <span className="text-white/70">{solving ? "checked" : "possible"}</span>
        </span>
      )}
      <span className="ml-auto inline-flex items-center gap-3">
        {solving && retry && <span role="status" className="text-[12px] text-amber-200">{RETRY_TEXT}</span>}
        {solving && (
          <span className="text-[12px] text-cyan-300/80 animate-pulse">solving…</span>
        )}
        {!solving && durationMs != null && (
          <span
            className="inline-flex items-center gap-1 text-white/70"
            title="Full wall-clock of the last solve — main-thread precompute + worker search. Turn on Settings › Advanced › Solver fan-out logging for the precompute/search split via Copy debug info, beside it."
          >
            <span className="text-white/80">{durationMs < 1000 ? `${durationMs} ms` : `${(durationMs / 1000).toFixed(2)} s`}</span>
          </span>
        )}
        <span
          className="inline-flex items-center gap-1 text-white/70"
          title={`Solver worker pool — parallel search threads (one per processor thread but one, unless set in Settings › Solver › Worker threads). ${workerCount} worker${workerCount === 1 ? "" : "s"}.`}
        >
          <span className="text-white/80">{workerCount}</span>
          <span className="text-white/65">{workerCount === 1 ? "worker" : "workers"}</span>
        </span>
      </span>
    </footer>
  );
}

/** Single per-slot chip — slot icon + hit/total + percent in dim parens.
 *  Uses the same `SlotIcon` as the Inventory tab so the icon language stays
 *  consistent across the app. */
function FilterChip({ slot, hit, of }: { slot: SlotId; hit: number; of: number }) {
  const pct = of > 0 ? Math.round((hit / of) * 100) : 0;
  return (
    <span className="inline-flex items-center gap-1" title={`${hit} of ${of} pieces kept (${pct}%)`}>
      <SlotIcon slot={slot} size={14} />
      <span className="text-white">{hit}/{of}</span>
    </span>
  );
}
