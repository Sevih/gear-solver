/// <reference types="node" />
// Shared by `ratingColumns` and `secondSearch`: the real contract, one hero and
// three pieces per slot — A (ATK, no SPD), B (some of both), F (SPD).
import { readFileSync } from "node:fs";
import type { GameData, GearPiece, Inventory, RolledStat } from "@gear-solver/core";
import type { SolveFilters } from "../src/lib/solver/types.js";

const derived = (f: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../data/derived/${f}`, import.meta.url), "utf8"));
export const GAME = {
  options: derived("options.json"), equipment: derived("equipment.json"), sets: derived("sets.json"),
  equipmentPassives: derived("equipment-passives.json"), multiTierPassives: derived("multi-tier-passives.json"),
  gems: derived("gems.json"), singularityOptions: derived("singularity-options.json"),
  eePassives: derived("ee-passives.json"), characters: derived("characters.json"), enhance: derived("enhance.json"),
  buffs: derived("buffs.json"), expCharacter: derived("exp-character.json"), charLevelMax: derived("char-level-max.json"),
  codexCurve: derived("codex-curve.json"), archiveBonus: derived("archive-bonus.json"),
  trustCharacter: derived("trust-character.json"), trustBuffs: derived("trust-buffs.json"), subTicks: derived("sub-ticks.json"),
} as unknown as GameData;

export const SLOTS = ["weapon", "helmet", "armor", "gloves", "boots", "accessory"];
const KINDS = { A: { atk: 260, spd: 0 }, B: { atk: 140, spd: 6 }, F: { atk: 20, spd: 11 } };
const gear: GearPiece[] = [];
const add = (uid: string, slot: string, main: RolledStat, subs: RolledStat[]) => gear.push({
  uid, itemId: 0, slot, setId: null, armorSetId: null, rarity: "unique", star: 6, name: uid, classLimit: null,
  breakthrough: 4, reforgeCount: 0, enhanceLevel: 10, singularityLevel: 0, ascended: false, locked: false,
  equippedBy: null, main: [main], subs, gemSlots: [],
} as unknown as GearPiece);
for (const slot of SLOTS) {
  for (const [kind, k] of Object.entries(KINDS)) {
    add(`${slot}-${kind}`, slot, { stat: "hp", value: 1000, percent: false }, [
      { stat: "atk", value: k.atk, percent: false, ticks: 1 }, { stat: "spd", value: k.spd, percent: false, ticks: 1 },
    ] as RolledStat[]);
  }
}
add("ooparts-T", "ooparts", { stat: "atk", value: 300, percent: false }, []);
export const INV = {
  characters: [{
    uid: "H", charId: 2000001, name: "H", stars: 9, locked: false, exp: 1e12, levelMaxStep: 0, trustExp: 0,
    skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, fusionCharId: 0, fusionLevel: 0,
  }],
  gear, presets: [],
} as unknown as Inventory;

/** Priority on SPD first: the top by Score is all F, the damage is in A. */
export const FILTERS: SolveFilters = {
  options: { onlyMaxed: false, reforgeMode: "disable", equippedScope: "all", keepCurrent: false, allowBrokenSets: true },
  excludedHeroes: [], statFilters: {}, ratingFilters: {}, priority: { spd: 3, atk: 1 }, topPct: 100, mainPicks: {},
  setPlans: [], excludedSets: [], weaponEffectPicks: {}, accessoryEffectPicks: {}, minQuality: null,
};
export const SKILLS = { first: 5, second: 5, ultimate: 5, chainPassive: 5 };
