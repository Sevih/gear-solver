/**
 * Settings › Presets & heroes — the order « Re-optimize presets » goes in: the presets'
 * own (default), or the player's, set in the list (`ReoptimizeOrderPanel`) —
 * and the loss past which an associated hero is flagged.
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
import { Divider, HelpText, SectionStrip, Stepper, stepBy, type Setter } from "./SettingsControls.js";

/** How the loss of a line is measured, on hover. */
const LOSS_SCORE_TITLE = "Scores use the priority each hero has in the Optimizer (else their latest saved build's) with the EE gems proposed for them, in real rolls on both sides: a saved build is recomposed from its pieces as captured, with the gems it allocated. A line turns orange past this loss.";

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
  /** From what loss an associated hero turns orange. */
  lossWarn: number;
  setLossWarn: Setter<"presetLossWarn">;
  /** What else orders the presets, shown first. */
  gameOrder?: ReactNode;
}

export function PresetsPane({ presets: { inventory, game, presetHeroes, follows, setFollows, rank, setRank, lossWarn, setLossWarn, gameOrder }, children }: {
  presets: PresetsSettings;
  /** The heroes followed, under the presets. */
  children?: ReactNode;
}) {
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
      {!inventory ? <p className="text-[12.5px] text-zinc-400">No presets captured yet.</p> : (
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
      <Divider />
      <div className="flex items-start justify-between gap-6">
        <div className="max-w-95" title={LOSS_SCORE_TITLE}>
          <div className="text-[13px] font-medium text-zinc-100">Orange past a loss of (%)</div>
          <div className="text-[12.5px] leading-snug text-zinc-400"><HelpText name="presetLossWarn" range /></div>
        </div>
        <Stepper value={lossWarn} onDec={() => setLossWarn(stepBy("presetLossWarn", -1))} onInc={() => setLossWarn(stepBy("presetLossWarn", 1))} />
      </div>
      {children}
    </div>
  );
}
