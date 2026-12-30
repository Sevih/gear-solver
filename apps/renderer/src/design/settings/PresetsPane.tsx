/**
 * Settings › Presets — the order « Re-optimize presets » goes in: the presets'
 * own (default), or the player's, set in the list (`ReoptimizeOrderPanel`).
 * Applied at once; App owns the ranks (`gs.presets.rank`, `.rankFollowsOrder`).
 */
import { useMemo, type ReactNode } from "react";
import type { GameData, Inventory } from "@gear-solver/core";
import { heroLookups } from "../../lib/presets/reoptimize.js";
import { numberedPresets } from "../../lib/presets/presetNumber.js";
import { presetId } from "../../lib/presets/presetId.js";
import { presetRows } from "../../lib/presets/presetRows.js";
import { orderDiffers, reoptimizeOrderRows } from "../../lib/presets/reoptimizeOrder.js";
import type { PresetHeroesMap } from "../../lib/storage/presetHeroes.js";
import type { PresetRank } from "../../lib/storage/presetPriority.js";
import { ReoptimizeOrderPanel } from "../../screens/presets/ReoptimizeOrderPanel.js";
import { SectionStrip } from "./SettingsControls.js";

export interface PresetsSettings {
  inventory: Inventory | null;
  game: GameData | null;
  presetHeroes: PresetHeroesMap;
  /** The order is the presets' own (`gs.presets.rankFollowsOrder`). */
  follows: boolean;
  setFollows: (next: boolean) => void;
  /** The ranks in use (`effectivePresetRank`), and the setter of the player's. */
  rank: PresetRank;
  setRank: (next: PresetRank) => void;
  /** What else orders the presets, shown first. */
  gameOrder?: ReactNode;
}

export function PresetsPane({ presets: { inventory, game, presetHeroes, follows, setFollows, rank, setRank, gameOrder } }: { presets: PresetsSettings }) {
  const { rows, numbered, order, nameOf } = useMemo(() => {
    const all = inventory ? presetRows(inventory) : [];
    const look = heroLookups(inventory ?? { characters: [] }, game);
    return {
      rows: all, nameOf: look.nameOf,
      numbered: numberedPresets(all.map(({ preset }) => ({ id: presetId(preset), name: preset.name }))),
      order: reoptimizeOrderRows(all, rank, presetHeroes, new Set(inventory?.characters.map((c) => c.uid) ?? []), look.classOf),
    };
  }, [inventory, game, rank, presetHeroes]);
  return (
    <div className="flex flex-col gap-3.5">
      <SectionStrip title="Presets" note="applied at once" />
      {!inventory ? <p className="text-[12px] text-zinc-400">No presets captured yet.</p> : (
        <>
          {gameOrder}
          <ReoptimizeOrderPanel
            follows={follows}
            onFollowsChange={setFollows}
            differs={!follows && orderDiffers(order, rows)}
            rows={order}
            numbered={numbered}
            rank={rank}
            onRankChange={setRank}
            heroName={nameOf}
          />
        </>
      )}
    </div>
  );
}
