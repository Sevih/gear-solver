/**
 * Heroes › Progress — where each hero stands against the maximum, read from
 * the capture alone: level, skills (or the Core Fusion tier that raises them
 * together), affinity, transcendence, Exclusive Equipment (two on a fused
 * hero). The goal is everything maxed (sevih, 17/12), but what the player
 * leaves out of it (`heroGoals.ts`, 18/12). The costs: heroCosts.ts.
 */
import { effectiveCharacter, type Character, type GameData, type Inventory } from "@gear-solver/core";
import { buildHeroTrackerExport } from "../heroTracker.js";
import { presetRows } from "../presets/presetRows.js";
import { reoptimizeHeroOf } from "../presets/reoptimize.js";
import { giftExcluded, isAxisExcluded, NO_GOALS, type HeroGoals } from "../storage/heroGoals.js";
import type { PresetHeroesMap } from "../storage/presetHeroes.js";
import { rankOrder, type PriorityRank } from "../storage/rankPriority.js";
import { displayNameOf } from "./heroName.js";
import { giftNodes, type GiftNodeState } from "./personalGift.js";

export const GOAL = { level: 120, skill: 5, fusion: 5, affinity: 100, transcend: 9, ee: 10 } as const;

export type AxisId = "level" | "skills" | "fusion" | "affinity" | "gift" | "transcend" | "ee" | "eeFusion";

export interface ProgressAxis {
  id: AxisId;
  label: string;
  /** Shown values: « 100 » → « 120 ». */
  now: string;
  goal: string;
  /** The raw levels behind `now`: the four skills, one value otherwise
   *  (`TransStar` for the transcendence). */
  levels: number[];
  /** 0..1, share of the way done. */
  done: number;
  /** Personal Gift only: each node, its level and the one aimed for. */
  gift?: GiftNodeState[];
  /** Left out of the maximum by the player (`heroGoals.ts`): never in `left`,
   *  so neither paid nor marked. */
  excluded?: true;
}

export interface HeroProgressRow {
  char: Character;
  name: string;
  /** Id of the sheet shown (the Core Fusion's once fused), for the portrait. */
  displayCharId: number | string;
  element: string | null;
  cls: string | null;
  /** The base hero's rarity, the one the costs go by. */
  baseStar: number | null;
  level: number;
  /** Place among the preset heroes (`presetHeroPlaces`); null = in no preset. */
  rank: number | null;
  axes: ProgressAxis[];
  /** The axes below their maximum, the excluded ones aside. */
  left: ProgressAxis[];
}

/** « 4 » / « 6 » : the stars the game shows for a `TransStar` (1..9). */
function shownStars(game: GameData, charId: number, transStar: number): string {
  const row = game.characters[String(charId)]?.ingredients?.transcendByStar?.[String(transStar)];
  if (!row) return String(transStar);
  return `${row.showUIStar ?? transStar}★${row.starPlus ? "+".repeat(row.starPlus) : ""}`;
}

/** The preset heroes' places, 1..N in preset rank order (the presets never
 *  ranked last, in-game order). A preset's hero is the reference its card
 *  shows, else the owner of the Exclusive Equipment it holds: here every
 *  preset must name its hero, unlike the hero ranks (`heroRankFromPresets`),
 *  which count references alone. */
export function presetHeroPlaces(
  inventory: Inventory, game: GameData | null, presetRank: PriorityRank, presetHeroes: PresetHeroesMap,
): PriorityRank {
  const cls = new Map(inventory.characters.map((c) => [c.uid, effectiveCharacter(c, game?.characters).def?.cls ?? null] as const));
  const roster = new Set(cls.keys());
  const pieceByUid = new Map(inventory.gear.map((g) => [g.uid, g] as const));
  // An EE's item id is its hero's id, the Core Fusion's own one included.
  const heroOfEe = new Map(inventory.characters.flatMap((c) => [[c.charId, c.uid] as const, ...(c.fusionCharId ? [[c.fusionCharId, c.uid] as const] : [])]));
  const rows = presetRows(inventory)
    .map((row, i) => ({ row, i, rank: rankOrder(presetRank, String(row.preset.num)) }))
    .sort((a, b) => (a.rank === b.rank ? a.i - b.i : a.rank - b.rank));
  const places: PriorityRank = {};
  let next = 1;
  for (const { row } of rows) {
    const ee = row.preset.itemUids.map((uid) => pieceByUid.get(uid)).find((p) => p?.slot === "exclusive");
    const hero = reoptimizeHeroOf(row, presetHeroes, roster, (uid) => cls.get(uid) ?? null) ?? (ee ? heroOfEe.get(ee.itemId) : undefined);
    if (hero && places[hero] === undefined) places[hero] = next++;
  }
  return places;
}

/** The Personal Gift axis: the levels of the nodes counted, against the ones
 *  aimed for; every node left out, the axis is too. */
function giftAxis(nodes: GiftNodeState[]): ProgressAxis {
  const counted = nodes.filter((n) => !n.excluded);
  const now = counted.reduce((s, n) => s + n.now, 0);
  const goal = counted.reduce((s, n) => s + n.goal, 0);
  return {
    id: "gift", label: "Personal Gift", levels: nodes.map((n) => n.now), gift: nodes,
    now: String(now), goal: String(goal), done: goal === 0 ? 1 : now / goal,
    ...(counted.length === 0 ? { excluded: true as const } : {}),
  };
}

/** One row per hero of the roster, capture order. */
export function heroProgressRows(inventory: Inventory, game: GameData, rank: PriorityRank, goals: HeroGoals = NO_GOALS): HeroProgressRow[] {
  const { heroes } = buildHeroTrackerExport(inventory, game);
  const giftTable = game.heroGrowth?.personalGift?.nodes;
  return inventory.characters.flatMap((char): HeroProgressRow[] => {
    const e = heroes[String(char.charId)];
    if (!e) return [];
    const { charId: displayCharId, def } = effectiveCharacter(char, game.characters);
    const axis = (id: AxisId, label: string, now: number, goal: number, floor = 0): ProgressAxis =>
      ({ id, label, levels: [now], now: String(now), goal: String(goal), done: Math.max(0, Math.min(1, (now - floor) / (goal - floor))) });
    const ee = (id: AxisId, label: string, level: number): ProgressAxis =>
      ({ ...axis(id, label, level, GOAL.ee), now: `+${level}`, goal: `+${GOAL.ee}` });
    const skills = [e.skills.s1, e.skills.s2, e.skills.s3, e.skills.chain_passive];
    const all: ProgressAxis[] = [
      axis("level", "Level", e.level, GOAL.level),
      e.core_fusion
        ? axis("fusion", "Core Fusion", e.core_fusion.level, GOAL.fusion)
        : {
          id: "skills", label: "Skills", levels: skills,
          now: skills.join(" · "), goal: skills.map(() => GOAL.skill).join(" · "),
          done: skills.reduce((n, s) => n + s - 1, 0) / (skills.length * (GOAL.skill - 1)),
        },
      axis("affinity", "Affinity", e.affinity, GOAL.affinity),
      ...(giftTable ? [giftAxis(giftNodes(giftTable, char.personalGift, giftExcluded(goals, char.charId)))] : []),
      {
        ...axis("transcend", "Transcendence", e.transcend_star, GOAL.transcend),
        now: shownStars(game, char.charId, e.transcend_star), goal: shownStars(game, char.charId, GOAL.transcend),
      },
      ee("ee", e.core_fusion ? "EE, base hero" : "Exclusive Equipment", e.ee),
      ...(e.core_fusion ? [ee("eeFusion", "EE, Core Fusion", e.core_fusion.ee)] : []),
    ];
    const axes = all.map((a): ProgressAxis => (isAxisExcluded(goals, char.charId, a.id) ? { ...a, excluded: true } : a));
    return [{
      char, name: displayNameOf(char, def), displayCharId,
      element: def?.element ?? null, cls: def?.cls ?? null,
      baseStar: game.characters[String(char.charId)]?.star ?? null,
      level: e.level, rank: rank[char.uid] ?? null,
      axes, left: axes.filter((a) => a.done < 1 && !a.excluded),
    }];
  });
}

/** The preset heroes first, in rank order (they also get the stock first),
 *  then the others: still to raise, fewest axes left first, then maxed. */
export function progressOrder(rows: readonly HeroProgressRow[]): { preset: HeroProgressRow[]; others: HeroProgressRow[] } {
  const weight = (r: HeroProgressRow) => (r.left.length === 0 ? Number.POSITIVE_INFINITY : r.left.length);
  return {
    preset: rows.filter((r) => r.rank != null).sort((a, b) => a.rank! - b.rank!),
    others: rows.filter((r) => r.rank == null)
      .map((r, i) => ({ r, i, w: weight(r) }))
      .sort((a, b) => (a.w === b.w ? b.r.level - a.r.level || a.i - b.i : a.w - b.w))
      .map(({ r }) => r),
  };
}
