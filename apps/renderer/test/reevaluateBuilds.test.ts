/// <reference types="node" />
// The Optimizer's rows after the game moved on (sevih 18/12, choice b): each
// build of the earlier solve scored again on the new inventory, re-sorted, a
// build that lost a piece dropped. Real contract (`data/derived/`).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GameData, GearPiece, Inventory, RolledStat } from "@gear-solver/core";
import { finalizeBuilds, prepareContext, rateBuild, reevaluateBuilds, solveChunk } from "../src/lib/solver/engine.js";
import type { SolveBuild, SolveFilters, SolveRequest } from "../src/lib/solver/types.js";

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

const SLOTS = ["weapon", "helmet", "armor", "gloves", "boots", "accessory", "ooparts"] as const;

function piece(slot: string, uid: string, atk: number): GearPiece {
  return {
    uid, itemId: 1, slot, setId: null, armorSetId: null, rarity: "unique", star: 6, name: uid, classLimit: null,
    breakthrough: 4, reforgeCount: 0, enhanceLevel: 15, singularityLevel: 0, ascended: false, locked: false,
    equippedBy: null, main: [], subs: [{ stat: "atk", value: atk, percent: false, ticks: 1 } as RolledStat], gemSlots: [],
  } as unknown as GearPiece;
}

const hero = {
  uid: "H", charId: 2000001, name: "H", stars: 9, locked: false, exp: 1e12, levelMaxStep: 0, trustExp: 0,
  skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, fusionCharId: 0, fusionLevel: 0,
};
const filters: SolveFilters = {
  options: { onlyMaxed: false, reforgeMode: "disable", equippedScope: "all", keepCurrent: false, allowBrokenSets: true },
  excludedHeroes: [], statFilters: {}, ratingFilters: {}, priority: { atk: 1 }, topPct: 100, mainPicks: {},
  setPlans: [], excludedSets: [], weaponEffectPicks: {}, accessoryEffectPicks: {}, minQuality: null,
};
const reqOf = (gear: GearPiece[]): SolveRequest => ({
  type: "solve", solveId: 1, mode: "score", heroUid: "H", game: GAME,
  inventory: { characters: [hero], gear, presets: [] } as unknown as Inventory,
  userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: hero.skills,
  topK: 10, chunkIndex: 0, chunkCount: 1, filters,
});
/** Two pieces per slot: `<slot>a` (atk 100) and `<slot>b` (atk 50). */
const gear = () => SLOTS.flatMap((s) => [piece(s, `${s}a`, 100), piece(s, `${s}b`, 50)]);

async function solve(req: SolveRequest): Promise<SolveBuild[]> {
  const ctx = prepareContext(req);
  const { builds } = await solveChunk(ctx, 0, 1, 10);
  return finalizeBuilds(ctx, builds, "score");
}
const weapon = (b: SolveBuild) => b.pieceUids[0];

describe("reevaluateBuilds", () => {
  it("unchanged inventory: the same builds, the same scores", async () => {
    const req = reqOf(gear());
    const before = await solve(req);
    const after = await reevaluateBuilds(req, before);
    expect(after.map((b) => [b.pieceUids.join(), b.score])).toEqual(before.map((b) => [b.pieceUids.join(), b.score]));
  });

  it("a piece levelled in game: its rows score higher and move up", async () => {
    const before = await solve(reqOf(gear()));
    const worst = before.findIndex((b) => weapon(b) === "weaponb");
    expect(worst).toBeGreaterThan(0);
    const levelled = gear().map((g) => (g.uid === "weaponb" ? piece("weapon", "weaponb", 400) : g));
    const after = await reevaluateBuilds(reqOf(levelled), before);
    expect(after).toHaveLength(before.length);
    expect(weapon(after[0]!)).toBe("weaponb");
    expect(after[0]!.score).toBeGreaterThan(before[0]!.score);
  });

  it("a piece gone (sold, dissolved): every row that held it is dropped", async () => {
    const before = await solve(reqOf(gear()));
    const after = await reevaluateBuilds(reqOf(gear().filter((g) => g.uid !== "helmeta")), before);
    expect(after.length).toBe(before.filter((b) => !b.pieceUids.includes("helmeta")).length);
    expect(after.every((b) => !b.pieceUids.includes("helmeta"))).toBe(true);
  });
});

describe("rateBuild: a build pinned through a solve with other filters", () => {
  const asked = (over: Partial<SolveFilters>, more: Partial<SolveRequest> = {}): SolveRequest => ({ ...reqOf(gear()), filters: { ...filters, ...over }, ...more });
  const pinned = async () => (await solve(reqOf(gear()))).find((b) => weapon(b) === "weaponb")!;

  it("scored with the new solve's priority and buffs, its pieces kept", async () => {
    const b = await pinned();
    const r = (await rateBuild(asked({ priority: { atk: 2, spd: 1 }, buffs: { "buff:atk": 30 } }), b))!;
    expect(r.outside).toBe(false);
    expect(r.build.pieceUids).toEqual(b.pieceUids);
    expect(r.build.score).not.toBe(b.score);
    expect(r.build.ratings.dmg / b.ratings.dmg).toBeGreaterThan(1.2);
  });

  it("the same numbers as the row the solve lists", async () => {
    const req = asked({ priority: { atk: 1, hp: 2 } });
    const b = await pinned();
    const row = (await solve(req)).find((x) => x.pieceUids.join() === b.pieceUids.join())!;
    // But for the equivalent pieces: its own are the ones asked.
    const { alternatives: _alternatives, ...listed } = row;
    expect((await rateBuild(req, b))!.build).toEqual(listed);
  });

  it("outside the filters: said, and scored all the same", async () => {
    const b = await pinned();
    const free = (await rateBuild(asked({}), b))!.build;
    for (const req of [
      asked({ statFilters: { atk: { min: b.finalStats.atk + 1 } } }),
      asked({ ratingFilters: { cp: { min: b.cp! + 1 } } }),
      asked({ excludedSets: ["none"], setPlans: [[{ setId: "S", count: 2 }]] }),
      asked({}, { excludedPieceUids: ["weaponb"] }),
      asked({ options: { ...filters.options, emptySlots: ["weapon"] } }),
      asked({ options: { ...filters.options, allowBrokenSets: false } }),
    ]) {
      const r = (await rateBuild(req, b))!;
      expect(r.outside).toBe(true);
      expect(r.build).toMatchObject({ pieceUids: b.pieceUids, score: free.score, cp: free.cp, finalStats: free.finalStats });
    }
  });

  it("a slot it leaves empty stays empty", async () => {
    const req = asked({ options: { ...filters.options, emptySlots: ["boots"] } });
    const b = (await solve(req))[0]!;
    expect(b.pieceUids[4]).toBe("");
    expect(await rateBuild(asked({}), b)).toMatchObject({ outside: true, build: { pieceUids: b.pieceUids, score: b.score } });
  });

  it("a piece gone: nothing to score", async () => {
    const b = await pinned();
    expect(await rateBuild(reqOf(gear().filter((g) => g.uid !== "weaponb")), b)).toBeNull();
  });
});
