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
 *  listed by the solve, or ruled out by its filters. `unscored`: it could not be
 *  scored with that solve, its numbers are an earlier one's (R-534). */
export type PinNote = "pending" | "unlisted" | "outside" | "unscored";

interface Pin {
  heroUid: string;
  /** Its numbers: those of the solve that made `results`, unless `unscored`. */
  build: SolveBuild;
  outside: boolean;
  unscored: boolean;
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

type Rated = { build: SolveBuild; outside: boolean };

/** `build` with the numbers `rating` gives it; when it fails or gives none, as
 *  it was and marked so. */
export async function rescored(build: SolveBuild, rating: Promise<Rated | null>): Promise<Rated & { unscored: boolean }> {
  try {
    const r = await rating;
    if (r) return { ...r, unscored: false };
  } catch (e) {
    console.error("pinned build not scored", e);
  }
  return { build, outside: false, unscored: true };
}

/** What to say of the pinned build. `current`: it followed the rows on screen;
 *  `listed`: it is one of them. */
export function pinNoteOf(s: { solving: boolean; current: boolean; unscored: boolean; outside: boolean; listed: boolean }): PinNote | null {
  if (!s.current && !s.solving) return "pending";
  if (s.unscored) return "unscored";
  if (!s.current) return null;
  return s.outside ? "outside" : s.listed ? null : "unlisted";
}

export function usePinnedBuild({ heroUid, results, solving, inventory, rate, onLost }: {
  heroUid: string | null;
  results: readonly SolveBuild[];
  solving: boolean;
  inventory: Inventory | null;
  /** `useSolverSession`'s `rateAsResults`. */
  rate: (build: SolveBuild) => Promise<Rated | null> | undefined;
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
    if (inventory && mine.build.pieceUids.some((u) => u && !owned.has(u))) { setPin(null); onLostRef.current?.(); return; }
    const now = { ...mine, results, inventory };
    const row = rowOf(results, mine.build);
    const rated = row ? undefined : rate(mine.build);
    if (row) { setPin({ ...now, build: row, outside: false, unscored: false, hidden: false }); return; }
    if (!rated) { setPin({ ...now, unscored: true }); return; }
    let left = false;
    void rescored(mine.build, rated).then((r) => { if (!left) setPin({ ...now, ...r, hidden: false }); });
    return () => { left = true; };
  }, [mine, current, solving, results, inventory, rate]);

  const togglePin = useCallback((build: SolveBuild) => {
    if (heroUid) setPin((p) => (p?.build === build ? null : { heroUid, build, outside: false, unscored: false, results, inventory, hidden: false }));
  }, [heroUid, results, inventory]);
  const unpin = useCallback(() => setPin(null), []);
  /** The rows are replaced by some no solve made: out of sight until the next. */
  const hidePin = useCallback(() => setPin((p) => p && { ...p, hidden: true }), []);

  const shown = mine && !mine.hidden ? mine : null;
  const note = shown && pinNoteOf({ solving, current, unscored: shown.unscored, outside: shown.outside, listed: results.includes(shown.build) });
  return { pinnedBuild: shown?.build ?? null, pinNote: note, togglePin, unpin, hidePin };
}
