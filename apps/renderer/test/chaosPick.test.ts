/// <reference types="node" />
// The Chaos reactor and module a solve puts on the hero (client 1.4.23):
// `pickChaos` on its own, then through `precomputeContext` on the real
// contract (`data/derived/`) — availability, keep-current, and the build's
// sheet counting the picked reactor.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ChaosEffect, GameData, GearPiece, Inventory, RolledStat } from "@gear-solver/core";
import { moduleEffectMissed, pickChaos, reactorTierScores } from "../src/lib/chaos/chaosPick.js";
import { finalizeBuilds, precomputeContext } from "../src/lib/solver/engine.js";
import type { SolveBuild, SolveFilters, SolveRequest } from "../src/lib/solver/types.js";

const line = (stat: string, value: number, elem = false): RolledStat =>
  (elem
    ? { stat, value, percent: true, fromBuff: true, combatOnly: true, source: "option", name: `${stat} vs Fire` }
    : { stat, value, percent: true, source: "option" }) as RolledStat;

function reactor(uid: string, main: RolledStat[], equippedBy: string | null = null): GearPiece {
  return {
    uid, itemId: 300000, slot: "chaosReactor", setId: null, armorSetId: null, rarity: "unique", star: null, name: "Chaos Reactor",
    classLimit: null, breakthrough: 0, reforgeCount: 0, enhanceLevel: 0, singularityLevel: 0, ascended: false, locked: false,
    equippedBy, main, subs: [],
  } as unknown as GearPiece;
}

function module(uid: string, effect: string, level: number, cls = "CCT_DEFENDER", equippedBy: string | null = null, grade?: number): GearPiece {
  const chaosEffect: ChaosEffect = { effect, level, ...(grade !== undefined ? { grade } : {}), name: "Module Effects", desc: effect, combatOnly: true };
  return {
    uid, itemId: 310001, slot: "chaosModule", setId: null, armorSetId: null, rarity: "unique", star: null, name: "Chaos Module",
    classLimit: cls, breakthrough: 0, reforgeCount: 0, enhanceLevel: 0, singularityLevel: 0, ascended: false, locked: false,
    equippedBy, main: [], subs: [], chaosEffect,
  } as unknown as GearPiece;
}

const uids = (list: GearPiece[]) => list.map((p) => p.uid);
/** Objective = the reactor's ATK% line (a Score on ATK). */
const atkObjective = (r: GearPiece) => r.main.filter((m) => m.stat === "atkPct" && !m.combatOnly).reduce((s, m) => s + m.value, 0);

describe("pickChaos — a module's damage against a target", () => {
  const dealing = (uid: string, grade: number, value: number) => {
    const m = module(uid, `E_${uid}`, 1, "CCT_ATTACKER", null, grade);
    return { ...m, chaosEffect: { ...m.chaosEffect!, dmg: [{ value, skills: ["S1" as const] }] } };
  };
  const pick = (candidates: GearPiece[], damage: Record<string, number>, module?: string[]) =>
    uids(pickChaos({ candidates, heroUid: "h", prefs: module ? { reactor: [], module } : undefined, reactorObjective: () => 0, moduleObjective: (m) => damage[m.uid] ?? 0 }));

  it("goes before the rank; the reco's effect still goes first", () => {
    const pool = [dealing("strong", 1, 500), dealing("useful", 5, 250)];
    expect(pick(pool, { strong: 10, useful: 20 })).toEqual(["useful"]);
    expect(pick(pool, { strong: 10, useful: 20 }, ["E_strong"])).toEqual(["strong"]);
  });

  it("without any, the rank goes first as before", () => {
    const pool = [module("a", "X", 1, "CCT_RANGER", null, 1), module("b", "Y", 1, "CCT_RANGER", null, 5)];
    expect(pick(pool, { a: 10, b: 20 })).toEqual(["a"]);
  });
});

describe("moduleEffectMissed (R-600)", () => {
  const prefs = { reactor: [], module: ["A", "B"] };
  it("a module with none of the effects asked for, none at all; never without one asked", () => {
    expect([module("m", "C", 1), module("m", "B", 1), undefined].map((m) => moduleEffectMissed(prefs, m))).toEqual(["other", null, "none"]);
    expect([undefined, { reactor: [["atkPct"]], module: [] }].map((p) => moduleEffectMissed(p, module("m", "C", 1)))).toEqual([null, null]);
  });
});

describe("pickChaos — reactor", () => {
  const atk = reactor("atk", [line("atkPct", 14), line("defPct", 4)]);
  const crit = reactor("crit", [line("critDmg", 16), line("atkPct", 6)]);
  const elem = reactor("elem", [line("dmgUp", 40, true), line("atkPct", 7)]);

  it("without reco tiers: the best objective", () => {
    expect(uids(pickChaos({ candidates: [crit, atk, elem], heroUid: "H", prefs: undefined, reactorObjective: atkObjective }))).toEqual(["atk"]);
  });

  it("with tiers: the lines the reco asks for, ELEM lines included", () => {
    const pick = (reactorTiers: string[][]) =>
      uids(pickChaos({ candidates: [crit, atk, elem], heroUid: "H", prefs: { reactor: reactorTiers, module: [] }, reactorObjective: atkObjective }));
    expect(pick([["critDmg"]])).toEqual(["crit"]);
    expect(pick([["dmgUp@elem"], ["atkPct"]])).toEqual(["elem"]);
    // A plain dmgUp tier does not match an ELEM line: every reactor scores 0, the objective decides.
    expect(pick([["dmgUp"]])).toEqual(["atk"]);
  });

  it("tier score: Σ tier weight × value over the best value of the line", () => {
    const s = reactorTierScores([atk, crit], [["atkPct"], ["critDmg"]]);
    expect(s.get("atk")).toBeCloseTo(3 * 1);
    expect(s.get("crit")).toBeCloseTo(3 * (6 / 14) + 2 * 1);
  });

  it("R-149: a reco's tied lines weigh the same; a line no reactor carries takes no place", () => {
    const tied = reactorTierScores([atk, crit], [["critDmg", "atkPct"]]);
    expect(tied.get("atk")).toBeCloseTo(3 * 1);
    expect(tied.get("crit")).toBeCloseTo(3 * 1 + 3 * (6 / 14));
    // hpPct and effRes first, carried by none: critDmg weighs 3, atkPct 2.
    const skipped = reactorTierScores([atk, crit], [["hpPct"], ["effRes"], ["critDmg"], ["atkPct"]]);
    expect(skipped.get("crit")).toBeCloseTo(3 * 1 + 2 * (6 / 14));
    expect(skipped.get("atk")).toBeCloseTo(2 * 1);
  });

  it("a tie keeps the worn reactor", () => {
    const worn = reactor("z-worn", [line("atkPct", 14)], "H");
    const free = reactor("a-free", [line("atkPct", 14)]);
    expect(uids(pickChaos({ candidates: [free, worn], heroUid: "H", prefs: undefined, reactorObjective: atkObjective }))).toEqual(["z-worn"]);
  });
});

describe("pickChaos — module", () => {
  const lv3 = module("lv3", "UO_MODULE_DEFFENDER_01", 3);
  const lv1 = module("lv1", "UO_MODULE_DEFFENDER_03", 1);
  const lv2 = module("lv2", "UO_MODULE_DEFFENDER_01", 2);
  const pick = (modulePrefs: string[] | null, list = [lv3, lv1, lv2]) => uids(pickChaos({
    candidates: list, heroUid: "H", prefs: modulePrefs ? { reactor: [], module: modulePrefs } : undefined, reactorObjective: () => 0,
  }));

  it("without reco: the best level, whatever the effect", () => {
    expect(pick(null)).toEqual(["lv1"]);
  });

  it("with reco: the first effect owned, at its best level", () => {
    expect(pick(["UO_MODULE_DEFFENDER_01", "UO_MODULE_DEFFENDER_03"])).toEqual(["lv2"]);
    // The first effect isn't owned: the next one.
    expect(pick(["UO_MODULE_DEFFENDER_04", "UO_MODULE_DEFFENDER_03"])).toEqual(["lv1"]);
    // None owned: the best level.
    expect(pick(["UO_MODULE_DEFFENDER_04"])).toEqual(["lv1"]);
  });

  it("by rank when the table carries it: a Unique level 1 (SSS) beats a Rare level 1 (A), worn or not", () => {
    // "a-rare" sorts first by uid and is worn: only the rank can put the Unique ahead.
    const rare = module("a-rare", "UO_MODULE_DEFFENDER_01", 1, "CCT_DEFENDER", "H", 6);
    const unique = module("b-unique", "UO_MODULE_DEFFENDER_01", 1, "CCT_DEFENDER", null, 1);
    expect(pick(null, [rare, unique])).toEqual(["b-unique"]);
    expect(pick(["UO_MODULE_DEFFENDER_01"], [rare, unique])).toEqual(["b-unique"]);
    // A Rare level 1 and a Unique level 6 are both rank A: the worn one stays.
    expect(pick(null, [rare, module("c-unique", "UO_MODULE_DEFFENDER_01", 6, "CCT_DEFENDER", null, 6)])).toEqual(["a-rare"]);
  });
});

// ── through the engine ───────────────────────────────────────────────────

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
  bossTargets: { modes: { "dimensional-singularity": { bosses: { b: { element: "CET_FIRE", tiers: { SSS: { def: 2000, dmgRed: 0 } } } } } } },
} as unknown as GameData;

const GAME_TARGET = { mode: "dimensional-singularity", boss: "b" } as NonNullable<SolveFilters["target"]>;

/** Hero "H" = charId 2000001, a Defender; "O" another hero. */
function requestOf(gear: GearPiece[], filters: Partial<SolveFilters> = {}, priority: Record<string, number> = { atk: 3 }, column?: SolveRequest["column"]): SolveRequest {
  const hero = (uid: string) => ({
    uid, charId: 2000001, name: uid, stars: 9, locked: false, exp: 1e12, levelMaxStep: 0, trustExp: 0,
    skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, fusionCharId: 0, fusionLevel: 0,
  });
  const base: SolveFilters = {
    options: { onlyMaxed: false, reforgeMode: "disable", equippedScope: "all", keepCurrent: false, allowBrokenSets: true },
    excludedHeroes: [], statFilters: {}, ratingFilters: {}, priority, topPct: 100, mainPicks: {},
    setPlans: [], excludedSets: [], weaponEffectPicks: {}, accessoryEffectPicks: {}, minQuality: null,
  };
  const h = hero("H");
  return {
    type: "solve", solveId: 1, mode: "score", heroUid: "H", game: GAME, ...(column ? { column } : {}),
    inventory: { characters: [h, hero("O")], gear, presets: [] } as unknown as Inventory,
    userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: h.skills,
    topK: 10, chunkIndex: 0, chunkCount: 1,
    filters: { ...base, ...filters, options: { ...base.options, ...filters.options } },
  };
}
const precompute = (...args: Parameters<typeof requestOf>) => precomputeContext(requestOf(...args));

describe("a result whose module lacks the effect asked for (R-600)", () => {
  const of = (effect: string, options: Partial<SolveFilters["options"]> = {}, gear = [module("def", "UO_MODULE_DEFFENDER_01", 4)]) => {
    const req = requestOf(gear, { chaos: { reactor: [], module: [effect] }, options: options as SolveFilters["options"] });
    const ctx = { ...precomputeContext(req), req };
    const build = { pieceUids: [], gemAllocation: { talisman: [], ee: [] }, finalStats: ctx.baseline, ratings: {}, score: 1, cp: 1, upg: 0 } as unknown as SolveBuild;
    return finalizeBuilds(ctx, [build], "score")[0]!;
  };
  it("carries it, with the module taken instead", () => {
    expect(of("UO_MODULE_DEFFENDER_02")).toMatchObject({ chaosUids: ["def"], moduleMissed: "other" });
    expect(of("UO_MODULE_DEFFENDER_01").moduleMissed).toBeUndefined();
  });
  it("said when no module is free at all, not when it is kept or left out on purpose (R-602)", () => {
    const worn = { ...module("worn", "UO_MODULE_DEFFENDER_01", 4), equippedBy: "H" };
    expect(of("UO_MODULE_DEFFENDER_02", {}, []).moduleMissed).toBe("none");
    expect(of("UO_MODULE_DEFFENDER_02", { emptySlots: ["chaosModule"] }, []).moduleMissed).toBeUndefined();
    expect(of("UO_MODULE_DEFFENDER_02", { keepCurrent: true }, [worn]).moduleMissed).toBeUndefined();
    expect(of("UO_MODULE_DEFFENDER_02", {}, [worn]).moduleMissed).toBe("other");
  });
});

describe("precomputeContext — the solve's Chaos pieces", () => {
  const worn = reactor("worn", [line("defPct", 10)], "H");
  const better = reactor("better", [line("atkPct", 14)]);
  const onOther = reactor("other", [line("atkPct", 20)], "O");

  it("an ATK priority swaps the worn DEF% reactor for the free ATK% one", () => {
    expect(uids(precompute([worn, better]).chaos)).toEqual(["better"]);
  });

  it("the owner scope gates a reactor another hero wears", () => {
    expect(uids(precompute([worn, better, onOther]).chaos)).toEqual(["other"]);
    expect(uids(precompute([worn, better, onOther], { options: { equippedScope: "none" } as SolveFilters["options"] }).chaos)).toEqual(["better"]);
    expect(uids(precompute([worn, better, onOther], { excludedHeroes: ["O"] }).chaos)).toEqual(["better"]);
  });

  it("keep-current keeps the worn reactor; a module of another class never enters", () => {
    const keep = precompute([worn, better], { options: { keepCurrent: true } as SolveFilters["options"] });
    expect(uids(keep.chaos)).toEqual(["worn"]);
    const striker = module("striker", "UO_MODULE_ATTACKER_01", 1, "CCT_ATTACKER");
    const defender = module("def", "UO_MODULE_DEFFENDER_01", 4);
    expect(uids(precompute([striker, defender]).chaos)).toEqual(["def"]);
    expect(uids(precompute([striker]).chaos)).toEqual([]);
  });

  it("\"Maxed only\" doesn't drop a Chaos piece (no enhancement)", () => {
    expect(uids(precompute([better], { options: { onlyMaxed: true, reforgeMode: "classic" } as SolveFilters["options"] }).chaos)).toEqual(["better"]);
  });

  it("the reco's tiers win over the priority", () => {
    const def = reactor("def", [line("defPct", 12)]);
    expect(uids(precompute([def, better], { chaos: { reactor: [["defPct"]], module: [] } }).chaos)).toEqual(["def"]);
  });
});

describe("precomputeContext — Chaos pieces against a target", () => {
  const boss = GAME_TARGET;
  const prisms = (p: GearPiece, value: number, content = "BT_STAT_SINGULARITY"): GearPiece => {
    const stat = GAME.characters["2000001"]!.dmgStat ?? "atk";
    return { ...p, prisms: [1, 2, 3].map((itemId) => ({ itemId, element: "CET_FIRE", level: 3, content, stat: `${stat}Pct`, value, percent: true })) } as GearPiece;
  };
  const plain = reactor("plain", [line("atkPct", 14)]);
  const withPrisms = prisms(reactor("prisms", [line("atkPct", 10)]), 7.5);
  const against = (gear: GearPiece[], column: SolveRequest["column"], filters: Partial<SolveFilters> = {}) =>
    uids(precompute(gear, { target: boss, ...filters }, { atk: 3 }, column).chaos);

  it("the prisms of the mode count for a hero built for damage", () => {
    expect(against([plain, withPrisms], "dmg")).toEqual(["prisms"]);
    expect(against([plain, prisms(withPrisms, 7.5, "BT_STAT_CHAOS_LIFT")], "dmg")).toEqual(["plain"]);
  });

  it("not without a target, nor for another rule; the reco's tiers still come first", () => {
    expect(uids(precompute([plain, withPrisms], {}, { atk: 3 }, "dmg").chaos)).toEqual(["plain"]);
    expect(against([plain, withPrisms], "ehp")).toEqual(["plain"]);
    expect(against([plain, withPrisms], "dmg", { chaos: { reactor: [["atkPct"]], module: [] } })).toEqual(["plain"]);
  });

  it("between two modules of one level, the prisms; a better level stays ahead", () => {
    const one = module("one", "UO_MODULE_DEFFENDER_01", 2), two = prisms(module("two", "UO_MODULE_DEFFENDER_01", 2), 5);
    expect(against([one, two], "dmg")).toEqual(["two"]);
    expect(against([two, module("best", "UO_MODULE_DEFFENDER_01", 1)], "dmg")).toEqual(["best"]);
  });
});
