/**
 * The hero ranks, taken from the preset ranks (sevih, 16/12 16:40: « le rank
 * des héros soit uniquement dû au rank des presets »; 17:22: the reference
 * alone). A hero's rank is the place of their best-ranked preset among the
 * heroes that have one: the reference each preset card shows (the hero
 * picked, else its only current wearer of its class — `reoptimizeHeroOf`),
 * positional 1..N. Every preset counts (no preset lock since 16/12 17:23). A hero with no ranked preset is unranked (lowest, the
 * « ≤ Lower » rule unchanged). The hero ranks are never set by hand any more:
 * `gs.priority.rank` stays stored, unread.
 */
import { effectiveCharacter, type GameData, type Inventory } from "@gear-solver/core";
import type { PresetHeroesMap } from "../storage/presetHeroes.js";
import { rankOrder, type PriorityRank } from "../storage/rankPriority.js";
import { presetRows, type PresetRow } from "./presetRows.js";
import { presetId } from "./presetId.js";
import { reoptimizeHeroOf } from "./reoptimize.js";

export function heroRankFromPresets(input: {
  rows: readonly PresetRow[];
  presetRank: PriorityRank;
  presetHeroes: PresetHeroesMap;
  roster: ReadonlySet<string>;
  classOf?: (heroUid: string) => string | null;
}): PriorityRank {
  /** hero → the best place of their ranked presets. */
  const best = new Map<string, number>();
  for (const row of input.rows) {
    const place = rankOrder(input.presetRank, String(presetId(row.preset)));
    if (!Number.isFinite(place)) continue;
    const hero = reoptimizeHeroOf(row, input.presetHeroes, input.roster, input.classOf);
    if (hero && place < (best.get(hero) ?? Number.POSITIVE_INFINITY)) best.set(hero, place);
  }
  const out: PriorityRank = {};
  [...best].sort((a, b) => a[1] - b[1]).forEach(([hero], i) => { out[hero] = i + 1; });
  return out;
}

/** `heroRankFromPresets` on an inventory: its in-game rows, its roster and
 *  each hero's class (a current wearer of another class is no reference, as
 *  on the card). Empty without an inventory. */
export function heroRanksOf(
  inventory: Inventory | null, game: GameData | null, presetRank: PriorityRank, presetHeroes: PresetHeroesMap,
): PriorityRank {
  if (!inventory) return {};
  const cls = new Map(inventory.characters.map((c) => [c.uid, effectiveCharacter(c, game?.characters).def?.cls ?? null] as const));
  return heroRankFromPresets({
    rows: presetRows(inventory),
    presetRank,
    presetHeroes,
    roster: new Set(cls.keys()),
    classOf: (uid) => cls.get(uid) ?? null,
  });
}
