/**
 * « Re-optimize order » (P1 + P3, sevih 16/12): the preset ranks, edited in a
 * panel of their own. The cards keep the game's order; the rank is only the
 * order the presets are processed in — « Re-optimize presets » after the hero
 * ranks, and « Optimize preset → » never taking a piece from a preset above.
 *
 * By default those ranks are the in-game order itself (`effectivePresetRank`,
 * sevih 17/12: a copy made once had drifted from it unseen); turned off, they
 * are the player's own, edited here.
 *
 * The panel lists the in-game presets, ranked first (rank 1 on top), the
 * unranked after them in the game's order. A drag or an arrow key moves a
 * preset among them. Pure: the moves return a new rank map (`reorderRank`,
 * contiguous 1..N).
 */
import type { Preset } from "@gear-solver/core";
import type { PresetHeroesMap } from "../storage/presetHeroes.js";
import { rankOrder, reorderRank, type PriorityRank } from "../storage/rankPriority.js";
import { presetGameOrder } from "./presetHolds.js";
import type { PresetRow } from "./presetRows.js";
import { reoptimizeHeroOf } from "./reoptimize.js";

/** The ranks everything reads: the in-game order while `follows`, else the
 *  player's own (`custom`). */
export function effectivePresetRank(follows: boolean, custom: PriorityRank, presets: readonly Preset[]): PriorityRank {
  if (!follows) return custom;
  // A number can be in both lists: the regular preset, listed first, keeps its place.
  return Object.fromEntries([...new Set(presetGameOrder(presets))].map((key, i) => [key, i + 1]));
}

/** Are the presets processed in another order than the game's? `ordered` from
 *  `reoptimizeOrderRows`, `rows` in the game's order. Each number counts once,
 *  at its first place: a Master League preset shares the rank of the regular
 *  one with its number, the player can't set them apart (R-198). */
export function orderDiffers(ordered: readonly OrderRow[], rows: readonly PresetRow[]): boolean {
  const game = [...new Set(rows.filter((r) => !r.localId).map((r) => r.preset.num))];
  return [...new Set(ordered.map((r) => r.num))].some((num, i) => num !== game[i]);
}

export interface OrderRow {
  /** Rank key: the preset's `num` as a string. */
  key: string;
  num: number;
  name: string;
  /** The stored rank, null when unranked. */
  rank: number | null;
  /** The hero Re-optimize would solve it for, null when it has none (the
   *  pass skips it; its rank still guards its pieces). */
  heroUid: string | null;
}

/** The panel's rows: in-game presets, by rank, unranked last in the
 *  game's order (`rows` come in it). */
export function reoptimizeOrderRows(
  rows: readonly PresetRow[],
  rank: PriorityRank,
  presetHeroes: PresetHeroesMap,
  roster: ReadonlySet<string>,
  classOf?: (heroUid: string) => string | null,
): OrderRow[] {
  return rows
    .map((row, at) => ({ row, at }))
    .filter(({ row }) => !row.localId)
    .map(({ row, at }) => {
      const key = String(row.preset.num);
      return {
        at,
        out: {
          key,
          num: row.preset.num,
          name: row.preset.name,
          rank: rank[key] ?? null,
          heroUid: reoptimizeHeroOf(row, presetHeroes, roster, classOf),
        } satisfies OrderRow,
      };
    })
    .sort((a, b) => {
      const ra = rankOrder(rank, a.out.key);
      const rb = rankOrder(rank, b.out.key);
      return ra === rb ? a.at - b.at : ra - rb;
    })
    .map(({ out }) => out);
}

/** Ranked keys in rank order, without `omit`. */
function rankedWithout(rank: PriorityRank, omit: string): string[] {
  return Object.keys(rank).filter((k) => k !== omit).sort((a, b) => (rank[a] ?? 0) - (rank[b] ?? 0));
}

/** Does a drop of `key` on `target` land below it? When `key` sits above it
 *  in the list (moving down), as in the Chaos panel. */
export function dropsBelow(rows: readonly OrderRow[], key: string, target: string): boolean {
  const i = rows.findIndex((r) => r.key === key);
  const j = rows.findIndex((r) => r.key === target);
  return i >= 0 && j >= 0 && i < j;
}

/** The ranks after `key` is dropped on `target`: just above or below it (see
 *  `dropsBelow`); on an unranked target, last of the ranked. Null when
 *  nothing moves. */
export function rankAfterDrop(rank: PriorityRank, rows: readonly OrderRow[], key: string, target: string): PriorityRank | null {
  if (key === target) return null;
  const at = rows.find((r) => r.key === target);
  if (!at || !rows.some((r) => r.key === key)) return null;
  const order = rankedWithout(rank, key);
  const pos = at.rank == null
    ? order.length + 1
    : order.indexOf(target) + (dropsBelow(rows, key, target) ? 2 : 1);
  return reorderRank(rank, key, pos);
}

/** The ranks after `key` moves one listed place up (-1) or down (+1) — the
 *  keyboard's drag. An unranked preset goes up to the last ranked place. Null
 *  when it can't move. */
export function rankAfterStep(rank: PriorityRank, rows: readonly OrderRow[], key: string, by: -1 | 1): PriorityRank | null {
  const ranked = rows.filter((r) => r.rank != null).map((r) => r.key);
  const order = rankedWithout(rank, key);
  const i = ranked.indexOf(key);
  if (i < 0) return by === -1 && rows.some((r) => r.key === key) ? reorderRank(rank, key, order.length + 1) : null;
  const neighbour = ranked[i + by];
  if (neighbour == null) return null;
  return reorderRank(rank, key, order.indexOf(neighbour) + (by === 1 ? 2 : 1));
}
