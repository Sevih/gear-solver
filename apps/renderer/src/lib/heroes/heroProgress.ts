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
import { axisTarget, giftExcluded, isAxisExcluded, NO_GOALS, type HeroGoals } from "../storage/heroGoals.js";
import type { PresetHeroesMap } from "../storage/presetHeroes.js";
import { rankOrder, type PriorityRank } from "../storage/rankPriority.js";
import { displayNameOf } from "./heroName.js";
import { presetId } from "../presets/presetId.js";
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
  /** The level aimed for, raw (each skill's, a `TransStar`): the maximum, or
   *  the player's target below it (`heroGoals.ts › targets`). Not on the
   *  Personal Gift, aimed node by node. */
  aim?: number;
  /** The maximum as shown, when the aim is below it. */
  max?: string;
  /** The targets the player can pick, above the level held and below the
   *  maximum; the target set, if any, among them. */
  choices?: Array<{ value: number; label: string }>;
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
    .map((row, i) => ({ row, i, rank: rankOrder(presetRank, String(presetId(row.preset))) }))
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
    /** The player's target if below the maximum, else the maximum. */
    const aimOf = (id: AxisId, max: number) => Math.min(axisTarget(goals, char.charId, id) ?? max, max);
    /** The targets offered: the steps above `now` (the lowest level held,
     *  for the skills) and below the maximum, the one set included. */
    const choicesOf = (id: AxisId, now: number, max: number, steps: readonly number[], label: (n: number) => string = String) => {
      const set = axisTarget(goals, char.charId, id);
      const values = [...new Set([...steps.filter((n) => n > now && n < max), ...(set != null && set < max ? [set] : [])])].sort((a, b) => a - b);
      return values.map((value) => ({ value, label: label(value) }));
    };
    const axis = (id: AxisId, label: string, now: number, max: number, steps: readonly number[], show: (n: number) => string = String): ProgressAxis => {
      const aim = aimOf(id, max);
      return {
        id, label, levels: [now], now: show(now), goal: show(aim), aim, ...(aim < max ? { max: show(max) } : {}),
        done: aim <= 0 ? 1 : Math.max(0, Math.min(1, now / aim)), choices: choicesOf(id, now, max, steps, show),
      };
    };
    const range = (from: number, to: number, step = 1) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
    const plus = (n: number) => `+${n}`;
    const skills = [e.skills.s1, e.skills.s2, e.skills.s3, e.skills.chain_passive];
    const skillAim = aimOf("skills", GOAL.skill);
    const all: ProgressAxis[] = [
      axis("level", "Level", e.level, GOAL.level, [...range(50, 100, 10), 105, 110, 115]),
      e.core_fusion
        ? axis("fusion", "Core Fusion", e.core_fusion.level, GOAL.fusion, range(1, GOAL.fusion))
        : {
          id: "skills", label: "Skills", levels: skills, aim: skillAim,
          now: skills.join(" · "), goal: skills.map((s) => Math.max(s, skillAim)).join(" · "),
          ...(skillAim < GOAL.skill ? { max: skills.map(() => GOAL.skill).join(" · ") } : {}),
          done: skills.reduce((n, s) => n + Math.min(s, skillAim) - 1, 0) / (skills.length * Math.max(1, skillAim - 1)),
          choices: choicesOf("skills", Math.min(...skills), GOAL.skill, range(2, GOAL.skill)),
        },
      axis("affinity", "Affinity", e.affinity, GOAL.affinity, range(10, 90, 10)),
      ...(giftTable ? [giftAxis(giftNodes(giftTable, char.personalGift, giftExcluded(goals, char.charId)))] : []),
      axis("transcend", "Transcendence", e.transcend_star, GOAL.transcend, range(1, GOAL.transcend), (n) => shownStars(game, char.charId, n)),
      axis("ee", e.core_fusion ? "EE, base hero" : "Exclusive Equipment", e.ee, GOAL.ee, range(1, GOAL.ee), plus),
      ...(e.core_fusion ? [axis("eeFusion", "EE, Core Fusion", e.core_fusion.ee, GOAL.ee, range(1, GOAL.ee), plus)] : []),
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
