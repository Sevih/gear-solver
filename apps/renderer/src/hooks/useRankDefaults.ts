/**
 * useRankDefaults — `App` gives the presets never offered a rank their
 * default one (the in-game order) on each imported inventory, so the preset
 * holds read ranked keys without Presets ever being opened. Before that, once,
 * and again after each backup import or sync,
 * what was stored under a typed preset's number alone moves to its id
 * (`withTypedPresetKeys`). The recipe is
 * `lib/storage/rankDefaults.ts`; this hook only loads/persists `seen` and
 * pushes the ranks. The heroes get no default any more: their ranks come
 * from the presets (`heroRanksOf`, sevih 16/12).
 */
import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type { Inventory } from "@gear-solver/core";
import { withTypedPresetKeys, withTypedPresetSeen } from "../lib/presets/presetId.js";
import type { PresetRules } from "../lib/presets/reoptimize.js";
import type { PresetHeroesMap } from "../lib/storage/presetHeroes.js";
import { loadSeenPresets, markTypedPresetKeysDone, persistSeenPresets, typedPresetKeysDone, type PresetRank } from "../lib/storage/presetPriority.js";
import { onBackupImported } from "../lib/storage/importSignal.js";
import { presetRankOrder, rankDefaults } from "../lib/storage/rankDefaults.js";

export function useRankDefaults({ inventory, presetRank, onPresetRankChange, setPresetRules, setPresetHeroes }: {
  inventory: Inventory | null;
  presetRank: PresetRank;
  onPresetRankChange: (next: PresetRank) => void;
  setPresetRules: Dispatch<SetStateAction<PresetRules>>;
  setPresetHeroes: Dispatch<SetStateAction<PresetHeroesMap>>;
}): void {
  // The preset order follows the inventory; a rank edit only re-runs the
  // cheap `rankDefaults`, a no-op once every key is seen.
  const presetOrder = useMemo(() => (inventory ? presetRankOrder(inventory) : []), [inventory]);
  // An import brings no new inventory: the effect runs again on this.
  const [imports, setImports] = useState(0);
  useEffect(() => onBackupImported(() => setImports((n) => n + 1)), []);
  useEffect(() => {
    let rank = presetRank;
    if (inventory && presetOrder.length > 0 && !typedPresetKeysDone()) {
      const { presets } = inventory;
      rank = withTypedPresetKeys(rank, presets);
      persistSeenPresets(withTypedPresetSeen(loadSeenPresets(), presets));
      setPresetRules((m) => withTypedPresetKeys(m, presets));
      setPresetHeroes((m) => withTypedPresetKeys(m, presets));
      markTypedPresetKeysDone();
    }
    const r = rankDefaults({ rank, seen: loadSeenPresets(), ordered: presetOrder });
    if (!r.changed) {
      if (rank !== presetRank) onPresetRankChange(rank);
      return;
    }
    persistSeenPresets(r.seen);
    onPresetRankChange(r.rank);
  }, [imports, inventory, presetOrder, presetRank, onPresetRankChange, setPresetRules, setPresetHeroes]);
}
