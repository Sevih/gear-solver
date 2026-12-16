/**
 * Talisman families (R-148): the talismans sharing a name, one `setId` per
 * star. The Unique gear panel shows a family as one piece; a pick on one star
 * (an older filter preset, a session saved before the panel) counts for the
 * whole family, in the panel and in the solve alike. When the stars disagree,
 * required wins over excluded (coord's decision, 16/12), and a choice of the
 * player over the reco's `preferred`.
 */
import type { GameData } from "@gear-solver/core";
import type { ChipState } from "./builderFilters.js";

/** The `setId`s of each talisman family of the equipment table. */
export function talismanFamilies(equipment: GameData["equipment"] | undefined): string[][] {
  const byName = new Map<string, Set<string>>();
  for (const def of Object.values(equipment ?? {})) {
    if (def.slot !== "ooparts" || !def.setId) continue;
    const name = (def.name ?? "").trim();
    let keys = byName.get(name);
    if (!keys) byName.set(name, keys = new Set());
    keys.add(def.setId);
  }
  return [...byName.values()].map((s) => [...s]);
}

const RANK: Record<ChipState, number> = { required: 3, excluded: 2, preferred: 1, off: 0 };

/** The state of a family from the picks on its stars. */
export function familyState(states: ReadonlyArray<ChipState | undefined>): ChipState {
  let best: ChipState = "off";
  for (const s of states) if (s && RANK[s] > RANK[best]) best = s;
  return best;
}

/** `picks` with every family's state spread over all its stars; the same
 *  object when nothing changes. */
export function spreadFamilyPicks<T extends Record<string, ChipState>>(picks: T, families: readonly (readonly string[])[]): T {
  let out: Record<string, ChipState> | null = null;
  for (const keys of families) {
    const state = familyState(keys.map((k) => picks[k]));
    if (state === "off") continue;
    for (const k of keys) {
      if (picks[k] === state) continue;
      out ??= { ...picks };
      out[k] = state;
    }
  }
  return (out ?? picks) as T;
}
