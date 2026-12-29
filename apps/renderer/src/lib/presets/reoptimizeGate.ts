/**
 * The wait between the pass and the window of « Re-optimize presets », step
 * by step: the pass asks (`ask`, its `decide`) and waits; the window's Apply,
 * Skip and Stop answer. Apply runs the preset's « queue » (its Worklist
 * entry) before the answer; when it throws, nothing is answered (the
 * preset still waits) and the error goes to the caller. Stop, or the window
 * going away (`stop` at unmount), answers « stop »; `retry` asks for the same
 * preset again with other filters. Kept out of the hook so it is tested
 * without a DOM (`useReoptimizePresets`).
 */
import type { SolverFilters } from "../solver/builderFilters.js";
import type { ReoptimizeDecision, ReoptimizeOutcome } from "./reoptimize.js";

export interface DecisionGate {
  /** The pass's `decide`: shows `o` (`onAsk`), then waits for the answer.
   *  `queue` runs on Apply, before the pass goes on. */
  ask: (o: ReoptimizeOutcome, index: number, queue: () => void) => Promise<ReoptimizeDecision>;
  /** Each answers the question waiting; false when none waits. `apply`
   *  throws what `queue` throws, the question left waiting. */
  apply: () => boolean;
  skip: () => boolean;
  stop: () => boolean;
  retry: (filters: SolverFilters | null) => boolean;
  waiting: () => boolean;
}

export function createDecisionGate(onAsk: (o: ReoptimizeOutcome, index: number) => void): DecisionGate {
  let pending: { resolve: (d: ReoptimizeDecision) => void; queue: () => void } | null = null;
  const answer = (d: ReoptimizeDecision): boolean => {
    const p = pending;
    if (!p) return false;
    // Queued first: if it throws, the preset still waits — Skip and Stop
    // still answer it, the window never stays stuck (R-164).
    if (d === "apply") p.queue();
    pending = null;
    p.resolve(d);
    return true;
  };
  return {
    ask: (o, index, queue) => new Promise<ReoptimizeDecision>((resolve) => {
      // A question left waiting (never, the pass asks one at a time) stops.
      pending?.resolve("stop");
      pending = { resolve, queue };
      onAsk(o, index);
    }),
    apply: () => answer("apply"),
    skip: () => answer("skip"),
    stop: () => answer("stop"),
    retry: (filters) => answer({ retry: filters }),
    waiting: () => pending != null,
  };
}
