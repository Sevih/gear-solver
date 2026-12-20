/// <reference types="node" />
// A SOLVE keeps, beside its top by Score, the best builds of each rating
// column (sevih, 20/12): sorting the table on Damage shows the most damage the
// search met, so a Min — which only removes builds — can't find more. Real
// engine, real contract, every combo walked (Top % 100).
//
// The priority asks for SPD: per slot A (ATK, no SPD), B (some of both) and
// F (SPD). The top by Score is all F; the damage is in A, the DPS between.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GameData, GearPiece, Inventory, RolledStat } from "@gear-solver/core";
import { finalizeBuilds, mergeResults, precomputeContext, RATING_COLUMNS, solveChunk } from "../src/lib/solver/engine.js";
import type { SolveBuild, SolveFilters, SolveMode, SolveRequest } from "../src/lib/solver/types.js";

const derived = (f: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../data/derived/${f}`, import.meta.url), "utf8"));
const GAME = {
  options: derived("options.json"), equipment: derived("equipment.json"), sets: derived("sets.json"),
  equipmentPassives: derived("equipment-passives.json"), multiTierPassives: derived("multi-tier-passives.json"),
  gems: derived("gems.json"), singularityOptions: derived("singularity-options.json"),
  eePassives: derived("ee-passives.json"), characters: derived("characters.json"), enhance: derived("enhance.json"),
  buffs: derived("buffs.json"), expCharacter: derived("exp-character.json"), charLevelMax: derived("char-level-max.json"),
  codexCurve: derived("codex-curve.json"), archiveBonus: derived("archive-bonus.json"),
  trustCharacter: derived("trust-character.json"), trustBuffs: derived("trust-buffs.json"), subTicks: derived("sub-ticks.json"),
} as unknown as GameData;

const SLOTS = ["weapon", "helmet", "armor", "gloves", "boots", "accessory"];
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
const INV = {
  characters: [{
    uid: "H", charId: 2000001, name: "H", stars: 9, locked: false, exp: 1e12, levelMaxStep: 0, trustExp: 0,
    skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, fusionCharId: 0, fusionLevel: 0,
  }],
  gear, presets: [],
} as unknown as Inventory;

/** The rows of a solve keeping `top` builds by its objective, over `chunks`. */
async function solve(mode: SolveMode, top: number, statFilters: SolveFilters["statFilters"] = {}, chunks = 1): Promise<SolveBuild[]> {
  const req: SolveRequest = {
    type: "solve", solveId: 1, mode, heroUid: "H", game: GAME, inventory: INV,
    userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 },
    topK: top, chunkIndex: 0, chunkCount: chunks,
    filters: {
      options: { onlyMaxed: false, reforgeMode: "disable", equippedScope: "all", keepCurrent: false, allowBrokenSets: true },
      excludedHeroes: [], statFilters, ratingFilters: {}, priority: { spd: 3, atk: 1 }, topPct: 100, mainPicks: {},
      setPlans: [], excludedSets: [], weaponEffectPicks: {}, accessoryEffectPicks: {}, minQuality: null,
    },
  };
  const ctx = { req, ...precomputeContext(req) };
  const parts = await Promise.all(Array.from({ length: chunks }, (_, i) => solveChunk(ctx, i, chunks, top)));
  return mergeResults(
    finalizeBuilds(ctx, parts.flatMap((p) => p.builds), mode), finalizeBuilds(ctx, parts.flatMap((p) => p.columnBuilds), mode), mode, top,
  );
}
const best = (rows: readonly SolveBuild[], by: (typeof RATING_COLUMNS)[number]) => Math.max(...rows.map((b) => b.ratings[by]));

describe("a SOLVE keeps the best builds of each rating column", () => {
  it("finds the best of every column, as a solve that keeps every build", async () => {
    const every = await solve("score", 1000);
    expect(every.length).toBe(3 ** 6);
    const rows = await solve("score", 5);
    for (const by of RATING_COLUMNS) expect(best(rows, by)).toBe(best(every, by));
    // The five by Score alone miss the best damage.
    expect(best(every.slice(0, 5), "dmg")).toBeLessThan(best(every, "dmg"));
  });

  it("no Min on ATK finds more damage than the solve without it", async () => {
    const free = best(await solve("score", 5), "dmg");
    const atk = (await solve("score", 1000)).map((b) => b.finalStats.atk);
    const [low, high] = [Math.min(...atk), Math.max(...atk)];
    for (const k of [0.2, 0.5, 0.8, 1]) {
      const rows = await solve("score", 5, { atk: { min: low + (high - low) * k } });
      expect(rows.length).toBeGreaterThan(0);
      expect(best(rows, "dmg")).toBeLessThanOrEqual(free);
    }
  });

  it("keeps the order by Score, without doubles, whatever the split", async () => {
    const rows = await solve("score", 5);
    const scores = rows.map((b) => b.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(new Set(rows.map((b) => b.pieceUids.join())).size).toBe(rows.length);
    expect((await solve("score", 5, {}, 3)).slice(0, 5)).toEqual(rows.slice(0, 5));
    for (const by of RATING_COLUMNS) expect(best(await solve("score", 5, {}, 3), by)).toBe(best(rows, by));
  });

  it("SOLVE CP keeps its own top only", async () => {
    expect((await solve("cp", 5)).length).toBe(5);
  });
});
