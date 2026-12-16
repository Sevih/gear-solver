/**
 * « Re-optimize order » (P1 + P3, sevih 16/12): the preset ranks, edited in a
 * panel of their own. The cards keep the game's order; the rank is only the
 * order the presets are processed in — « Re-optimize presets » after the hero
 * ranks, and « Optimize preset → » never taking a piece from a preset above.
 *
 * The panel lists the unlocked in-game presets (a locked one is never solved
 * and holds its pieces anyway), ranked first (rank 1 on top), the unranked
 * after them in the game's order. A drag or an arrow key moves a preset among
 * the listed ones; a locked preset keeps its rank, between them. Pure: the
 * moves return a new rank map (`reorderRank`, contiguous 1..N).
 */
import type { PresetHeroesMap } from "../storage/presetHeroes.js";
import { rankOrder, reorderRank, type PriorityRank } from "../storage/rankPriority.js";
import type { PresetRow } from "./presetRows.js";
import { reoptimizeHeroOf } from "./reoptimize.js";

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

/** The panel's rows: unlocked in-game presets, by rank, unranked last in the
 *  game's order (`rows` come in it). */
export function reoptimizeOrderRows(
  rows: readonly PresetRow[],
  rank: PriorityRank,
  locked: readonly number[],
  presetHeroes: PresetHeroesMap,
  roster: ReadonlySet<string>,
  classOf?: (heroUid: string) => string | null,
): OrderRow[] {
  const lockedSet = new Set(locked);
  return rows
    .map((row, at) => ({ row, at }))
    .filter(({ row }) => !row.localId && !lockedSet.has(row.preset.num))
    .map(({ row, at }) => {
      const key = String(row.preset.num);
      return {
        at,
        out: {
          key,
          num: row.preset.num,
          name: row.preset.name,
          rank: rank[key] ?? null,
          heroUid: reoptimizeHeroOf(row, presetHeroes, lockedSet, roster, classOf),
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
