/**
 * The wait between the pass and the window of « Re-optimize presets », step
 * by step: the pass asks (`ask`, its `decide`) and waits; the window's Apply,
 * Skip and Stop answer. Apply runs the preset's « queue » (its Worklist
 * entry) before the answer. Stop, or the window going away (`stop` at
 * unmount), answers « stop ». Kept out of the hook so it is tested without a
 * DOM (`useReoptimizePresets`).
 */
import type { ReoptimizeDecision, ReoptimizeOutcome } from "./reoptimize.js";

export interface DecisionGate {
  /** The pass's `decide`: shows `o` (`onAsk`), then waits for the answer.
   *  `queue` runs on Apply, before the pass goes on. */
  ask: (o: ReoptimizeOutcome, index: number, queue: () => void) => Promise<ReoptimizeDecision>;
  /** Each answers the question waiting; false when none waits. */
  apply: () => boolean;
  skip: () => boolean;
  stop: () => boolean;
  waiting: () => boolean;
}

export function createDecisionGate(onAsk: (o: ReoptimizeOutcome, index: number) => void): DecisionGate {
  let pending: { resolve: (d: ReoptimizeDecision) => void; queue: () => void } | null = null;
  const answer = (d: ReoptimizeDecision): boolean => {
    const p = pending;
    if (!p) return false;
    pending = null;
    if (d === "apply") p.queue();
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
    waiting: () => pending != null,
  };
}
