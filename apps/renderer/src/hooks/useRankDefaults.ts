/**
 * useRankDefaults — `App` gives the presets never offered a rank their
 * default one (the in-game order) on each imported inventory, so the preset
 * holds read ranked keys without Presets ever being opened. The recipe is
 * `lib/storage/rankDefaults.ts`; this hook only loads/persists `seen` and
 * pushes the ranks. The heroes get no default any more: their ranks come
 * from the presets (`heroRanksOf`, sevih 16/12).
 */
import { useEffect, useMemo } from "react";
import type { Inventory } from "@gear-solver/core";
import { loadSeenPresets, persistSeenPresets, type PresetRank } from "../lib/storage/presetPriority.js";
import { presetRankOrder, rankDefaults } from "../lib/storage/rankDefaults.js";

export function useRankDefaults({ inventory, presetRank, onPresetRankChange }: {
  inventory: Inventory | null;
  presetRank: PresetRank;
  onPresetRankChange: (next: PresetRank) => void;
}): void {
  // The preset order follows the inventory; a rank edit only re-runs the
  // cheap `rankDefaults`, a no-op once every key is seen.
  const presetOrder = useMemo(() => (inventory ? presetRankOrder(inventory) : []), [inventory]);
  useEffect(() => {
    const r = rankDefaults({ rank: presetRank, seen: loadSeenPresets(), ordered: presetOrder });
    if (!r.changed) return;
    persistSeenPresets(r.seen);
    onPresetRankChange(r.rank);
  }, [presetOrder, presetRank, onPresetRankChange]);
}
