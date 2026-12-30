/// <reference types="node" />
// Equivalent pieces (sevih, 16/12): one per class of pieces giving the same
// stats stays in the pool, the others become its alternatives — unit tests of
// `equivalents.ts`, then the engine on the real contract (`data/derived/`).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GameData, GearPiece, Inventory, StatType } from "@gear-solver/core";
import { precomputeContext } from "../src/lib/solver/engine.js";
import { alternativesOfBuild, collapseEquivalents, equivalenceKey } from "../src/lib/solver/equivalents.js";
import type { SolveFilters, SolveRequest } from "../src/lib/solver/types.js";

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

/** A 6★ talisman (Tactician's Charm) with one option main stat. */
function talisman(uid: string, stat: StatType, over: Partial<GearPiece> = {}): GearPiece {
  return {
    uid, itemId: 10207, slot: "ooparts", setId: null, armorSetId: null, rarity: "unique", star: 6, name: uid, classLimit: null,
    breakthrough: 4, reforgeCount: 0, enhanceLevel: 10, singularityLevel: 0, ascended: false, locked: false,
    equippedBy: null, main: [{ stat, value: 30, percent: true }], subs: [], gemSlots: [],
    ...over,
  } as unknown as GearPiece;
}

/** A helmet of armor set `set` with one HP main and the given substats. */
function helmet(uid: string, set: string, subs: Array<[StatType, number]>, over: Partial<GearPiece> = {}): GearPiece {
  return {
    uid, itemId: 20001, slot: "helmet", setId: set, armorSetId: set, rarity: "unique", star: 6, name: uid, classLimit: null,
    breakthrough: 4, reforgeCount: 0, enhanceLevel: 10, singularityLevel: 0, ascended: false, locked: false,
    equippedBy: null, main: [{ stat: "hp", value: 2000, percent: false }],
    subs: subs.map(([stat, value]) => ({ stat, value, percent: true, ticks: 2 })),
    ...over,
  } as unknown as GearPiece;
}

const RULES = { heroUid: "H", ownerOf: (g: GearPiece) => g.equippedBy, isLower: () => false };

function precompute(gear: GearPiece[], filters: Partial<SolveFilters>, mode: "score" | "cp" = "score") {
  const hero = {
    uid: "H", charId: 2000001, name: "H", stars: 9, locked: false, exp: 1e12, levelMaxStep: 0, trustExp: 0,
    skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, fusionCharId: 0, fusionLevel: 0,
  };
  const base: SolveFilters = {
    options: { onlyMaxed: false, reforgeMode: "disable", equippedScope: "all", keepCurrent: false, allowBrokenSets: true },
    excludedHeroes: [], statFilters: {}, ratingFilters: {}, priority: {}, topPct: 100, mainPicks: {},
    setPlans: [], excludedSets: [], weaponEffectPicks: {}, accessoryEffectPicks: {}, minQuality: null,
  };
  const req: SolveRequest = {
    type: "solve", solveId: 1, mode, heroUid: "H", game: GAME,
    inventory: { characters: [hero], gear, presets: [], gemsAnyLevel: true } as unknown as Inventory,
    userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: hero.skills,
    topK: 10, chunkIndex: 0, chunkCount: 1,
    filters: { ...base, ...filters },
  };
  return precomputeContext(req);
}

describe("equivalenceKey", () => {
  it("the same lines in another order are the same piece (R-135)", () => {
    const a = helmet("a", "7", [["atkPct", 8], ["critRate", 4]]);
    const b = helmet("b", "7", [["critRate", 4], ["atkPct", 8]]);
    expect(equivalenceKey(a)).toBe(equivalenceKey(b));
  });

  it("talismans: same item, main and level are one, whatever their gems", () => {
    const a = talisman("a", "atkPct", { gemSlots: [15001, 15001, 0, 0, 0], subs: [{ stat: "atkPct", value: 0.3, percent: true }] });
    const b = talisman("b", "atkPct", { gemSlots: [15049, 0, 0, 0, 0], subs: [{ stat: "critRate", value: 3, percent: true }] });
    expect(equivalenceKey(a)).toBe(equivalenceKey(b));
  });

  it("talismans: another main, main value, level or item are not", () => {
    const a = talisman("a", "atkPct");
    expect(equivalenceKey(talisman("b", "hpPct"))).not.toBe(equivalenceKey(a));
    expect(equivalenceKey(talisman("b", "atkPct", { main: [{ stat: "atkPct", value: 25, percent: true }] }))).not.toBe(equivalenceKey(a));
    expect(equivalenceKey(talisman("b", "atkPct", { enhanceLevel: 4 }))).not.toBe(equivalenceKey(a));
    expect(equivalenceKey(talisman("b", "atkPct", { itemId: 10208 }))).not.toBe(equivalenceKey(a));
  });

  it("other pieces: the same set and main are not enough, the substats must match too", () => {
    const a = helmet("a", "7", [["atkPct", 8], ["critRate", 4]]);
    expect(equivalenceKey(helmet("b", "7", [["atkPct", 8], ["critRate", 4]]))).toBe(equivalenceKey(a));
    expect(equivalenceKey(helmet("b", "7", [["atkPct", 8], ["critRate", 8]]))).not.toBe(equivalenceKey(a));
    expect(equivalenceKey(helmet("b", "8", [["atkPct", 8], ["critRate", 4]]))).not.toBe(equivalenceKey(a));
  });

  it("a 100 % match: reforges, level, ticks or Singularity apart are not equivalent", () => {
    const a = helmet("a", "7", [["atkPct", 8]]);
    expect(equivalenceKey(helmet("b", "7", [["atkPct", 8]], { reforgeCount: 3 }))).not.toBe(equivalenceKey(a));
    expect(equivalenceKey(helmet("b", "7", [["atkPct", 8]], { enhanceLevel: 15, ascended: true, singularityLevel: 5 }))).not.toBe(equivalenceKey(a));
    expect(equivalenceKey(helmet("b", "7", [["atkPct", 8]], { breakthrough: 3 }))).not.toBe(equivalenceKey(a));
    const ticked = helmet("b", "7", [["atkPct", 8]]);
    ticked.subs[0] = { ...ticked.subs[0]!, ticks: 3, reforgeTicks: 1 };
    expect(equivalenceKey(ticked)).not.toBe(equivalenceKey(a));
  });
});

describe("collapseEquivalents", () => {
  it("keeps one per class, the others as its alternatives; distinct pieces untouched", () => {
    const pool = [talisman("3", "atkPct"), talisman("1", "atkPct"), talisman("2", "atkPct"), talisman("9", "hpPct")];
    const out = collapseEquivalents(pool, RULES);
    expect(out.pool.map((p) => p.uid)).toEqual(["1", "9"]);
    expect(out.alternatives).toEqual({ "1": ["2", "3"] });
  });

  it("the representative: pinned, then worn by the hero, then free, then the lowest-ranked wearer", () => {
    const worn = talisman("5", "atkPct", { equippedBy: "H" });
    const free = talisman("4", "atkPct");
    const onHigh = talisman("1", "atkPct", { equippedBy: "HIGH" });
    const onLow = talisman("2", "atkPct", { equippedBy: "LOW" });
    const isLower = (a: string, b: string) => a === "LOW" && b === "HIGH";
    expect(collapseEquivalents([onHigh, free, worn], RULES).pool[0]!.uid).toBe("5");
    expect(collapseEquivalents([onHigh, onLow, free], RULES).pool[0]!.uid).toBe("4");
    expect(collapseEquivalents([onHigh, onLow], { ...RULES, isLower }).pool[0]!.uid).toBe("2");
    expect(collapseEquivalents([worn, free], { ...RULES, pinned: new Set(["4"]) }).pool[0]!.uid).toBe("4");
  });

  it("two pinned pieces of one class both stay", () => {
    const out = collapseEquivalents([talisman("1", "atkPct"), talisman("2", "atkPct"), talisman("3", "atkPct")], { ...RULES, pinned: new Set(["1", "3"]) });
    expect(out.pool.map((p) => p.uid)).toEqual(["1", "3"]);
    expect(out.alternatives).toEqual({ "1": ["2"] });
  });

  it("a build's share of the alternatives", () => {
    expect(alternativesOfBuild(["w", "t"], { t: ["t2"], x: ["x2"] })).toEqual({ t: ["t2"] });
    expect(alternativesOfBuild(["w"], { t: ["t2"] })).toBeUndefined();
  });
});

describe("the engine collapses equivalent pieces before the search", () => {
  const rogue = [
    talisman("r1", "atkPct", { equippedBy: "OTHER" }),
    talisman("r2", "atkPct", { gemSlots: [15001, 0, 0, 0, 0] }),
    talisman("r3", "atkPct", { equippedBy: "H" }),
    talisman("hp", "hpPct"),
  ];

  it("level 6 gems only, and too few to fill a build: the gems that stay tell them apart", () => {
    const key = (staying?: (g: GearPiece) => readonly number[]) => collapseEquivalents(rogue.filter((g) => g.slot === "ooparts" && g.uid !== "hp"), { heroUid: "H", ownerOf: (g) => g.equippedBy ?? null, isLower: () => false, ...(staying ? { staying } : {}) }).pool.length;
    expect([key(), key((g) => (g.uid === "r2" ? [15037] : []))]).toEqual([1, 2]);
  });

  it("one Rogue ATK talisman in the pool — the worn one — the others as its alternatives", () => {
    const ctx = precompute(rogue, {});
    expect(ctx.pools.ooparts.map((g) => g.uid).sort()).toEqual(["hp", "r3"]);
    expect(ctx.alternatives).toEqual({ r3: ["r2", "r1"] });
  });

  it("a keep-current lock is left alone", () => {
    const ctx = precompute(rogue, { options: { onlyMaxed: false, reforgeMode: "disable", equippedScope: "all", keepCurrent: true, allowBrokenSets: true } });
    expect(ctx.pools.ooparts.map((g) => g.uid)).toEqual(["r3"]);
    expect(ctx.alternatives).toEqual({});
  });

  it("helmets of one set with other substats all stay", () => {
    const ctx = precompute([helmet("h1", "7", [["atkPct", 8]]), helmet("h2", "7", [["atkPct", 4]]), helmet("h3", "7", [["atkPct", 8]])], {});
    expect(ctx.pools.helmet.map((g) => g.uid).sort()).toEqual(["h1", "h2"]);
    expect(ctx.alternatives).toEqual({ h1: ["h3"] });
  });
});
