/**
 * The build pinned for Compare. It belongs to the hero, not to a solve (sevih,
 * 27/12): it stays through the next solves of that hero, scored again with
 * each one's filters, and goes when the hero changes, when unpinned, or when
 * one of its pieces is gone.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Inventory } from "@gear-solver/core";
import { buildSig } from "../../lib/solver/buildSlots.js";
import type { SolveBuild } from "../../lib/solver/types.js";

/** Why the pinned build isn't one of the rows: not scored again yet, or not
 *  listed by the solve, or ruled out by its filters. */
export type PinNote = "pending" | "unlisted" | "outside";

interface Pin {
  heroUid: string;
  /** Its numbers: those of the solve that made `results`. */
  build: SolveBuild;
  outside: boolean;
  results: readonly SolveBuild[];
  inventory: Inventory | null;
  /** The rows on screen come from no solve it can be scored with (a saved
   *  build, another preset of the hero): not shown until the next one. */
  hidden: boolean;
}

/** The row that is `build` in `results`: same pieces, gems picked for the same
 *  column (`buildSig`), else its pieces alone. */
export function rowOf(results: readonly SolveBuild[], build: SolveBuild): SolveBuild | undefined {
  const pieces = build.pieceUids.join();
  return results.find((b) => b === build) ?? results.find((b) => buildSig(b) === buildSig(build)) ?? results.find((b) => b.pieceUids.join() === pieces);
}

export function usePinnedBuild({ heroUid, results, solving, inventory, rate, onLost }: {
  heroUid: string | null;
  results: readonly SolveBuild[];
  solving: boolean;
  inventory: Inventory | null;
  /** `useSolverSession`'s `rateAsResults`. */
  rate: (build: SolveBuild) => Promise<{ build: SolveBuild; outside: boolean } | null> | undefined;
  /** One of its pieces is gone: it was unpinned. */
  onLost?: () => void;
}) {
  const [pin, setPin] = useState<Pin | null>(null);
  const onLostRef = useRef(onLost);
  useEffect(() => { onLostRef.current = onLost; });
  const mine = pin && pin.heroUid === heroUid ? pin : null;
  const current = mine != null && mine.results === results && mine.inventory === inventory;

  useEffect(() => {
    if (pin && pin.heroUid !== heroUid) setPin(null);
  }, [pin, heroUid]);

  // A solve ended, or the gear moved in game: the pinned build follows.
  useEffect(() => {
    if (!mine || current || solving) return;
    const owned = new Set(inventory?.gear.map((g) => g.uid));
    const lose = () => { setPin(null); onLostRef.current?.(); };
    if (inventory && mine.build.pieceUids.some((u) => u && !owned.has(u))) { lose(); return; }
    const now = { ...mine, results, inventory };
    const row = rowOf(results, mine.build);
    const rated = row ? undefined : rate(mine.build);
    if (row) { setPin({ ...now, build: row, outside: false, hidden: false }); return; }
    if (!rated) { setPin(now); return; }
    let left = false;
    rated.then(
      (r) => { if (!left) { if (r) setPin({ ...now, ...r, hidden: false }); else lose(); } },
      () => { if (!left) setPin(now); },
    );
    return () => { left = true; };
  }, [mine, current, solving, results, inventory, rate]);

  const togglePin = useCallback((build: SolveBuild) => {
    if (heroUid) setPin((p) => (p?.build === build ? null : { heroUid, build, outside: false, results, inventory, hidden: false }));
  }, [heroUid, results, inventory]);
  const unpin = useCallback(() => setPin(null), []);
  /** The rows are replaced by some no solve made: out of sight until the next. */
  const hidePin = useCallback(() => setPin((p) => p && { ...p, hidden: true }), []);

  const shown = mine && !mine.hidden ? mine : null;
  const note: PinNote | null = !shown ? null : !current ? (solving ? null : "pending") : shown.outside ? "outside" : results.includes(shown.build) ? null : "unlisted";
  return { pinnedBuild: shown?.build ?? null, pinNote: note, togglePin, unpin, hidePin };
}
