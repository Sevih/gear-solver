/**
 * Default ranks — the recipe that gives every preset never offered a rank one
 * (below the ranked ones, in the in-game order), applied by `App` on each
 * imported inventory (`hooks/useRankDefaults.ts`) so the Builder reads ranked
 * presets without the Presets tab ever being opened. The heroes get none: their
 * ranks come from the presets (`lib/presets/heroRankFromPresets.ts`, 16/12).
 *
 * Pure: the caller loads and persists the `seen` list (`presetPriority`) and
 * pushes the ranks.
 */
import type { Inventory } from "@gear-solver/core";
import { presetGameOrder } from "../presets/presetHolds.js";
import { fillUnrankedByOrder, type PriorityRank } from "./rankPriority.js";

export interface RankDefaults {
  rank: PriorityRank;
  seen: ReadonlySet<string>;
  /** False when no key of `ordered` is new: `rank` and `seen` are then the
   *  input objects, untouched (no write, no render). */
  changed: boolean;
}

/** Every key of `ordered` absent from `seen` gets a rank below the ranked ones,
 *  in the given order (`fillUnrankedByOrder`), and joins `seen`. A key already
 *  in `seen` with no rank was cleared on purpose and stays unranked. */
export function rankDefaults({ rank, seen, ordered }: { rank: PriorityRank; seen: ReadonlySet<string>; ordered: readonly string[] }): RankDefaults {
  if (!ordered.some((k) => !seen.has(k))) return { rank, seen, changed: false };
  return {
    rank: fillUnrankedByOrder(rank, [...ordered], seen) ?? rank,
    seen: new Set([...seen, ...ordered]),
    changed: true,
  };
}

/** Preset keys (num as a string) in the in-game order — the preset default
 *  rank order. */
export function presetRankOrder(inventory: Inventory): string[] {
  return presetGameOrder(inventory.presets);
}
