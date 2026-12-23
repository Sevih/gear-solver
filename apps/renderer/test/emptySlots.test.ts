/**
 * Empty slots (`options.emptySlots`, sevih 16/12): a slot the hero leaves
 * empty in every build — the engine's pool, the set rule, the build's
 * `emptySlots` and `upg`; then Equip / the Worklist taking off the piece the
 * hero wears there; the filter actions.
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RawUserItem } from "@gear-solver/core";
import { equipAssignments, equipPieces } from "../src/equip.js";
import type { GameData, GearPiece, Inventory, StatScaling } from "@gear-solver/core";
import { emptyPieceOf, finalizeBuilds, precomputeContext, solveChunk, type SolveContext } from "../src/lib/solver/engine.js";
import type { FinalStatsBaseline, ScalingMap } from "../src/lib/composeBuild.js";
import type { SetPlan, SolveFilters, SolveRequest } from "../src/lib/solver/types.js";
import { takeOffsOf } from "../src/lib/buildDiff.js";
import { emptySlotsSetsReason, emptySolveReason } from "../src/lib/solver/emptyReason.js";
import { worklistChangesFor } from "../src/lib/worklist/changes.js";
import { changeState, planWorklist } from "../src/lib/worklist/plan.js";
import { isChangeApplied, remainingChangeCount, worklistClaims, type WorklistEntry } from "../src/lib/storage/worklist.js";
import { INITIAL_FILTERS, solverFiltersReducer } from "../src/lib/solver/builderFilters.js";
import { resolveStat } from "@gear-solver/core";
import { withoutGems } from "../src/lib/solver/gems.js";
import { pieceDelta } from "../src/lib/solver/pieceDelta.js";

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

/** A piece of the real contract — only the fields the engine reads. */
function piece(slot: string, uid: string, over: Partial<GearPiece> = {}): GearPiece {
  return {
    uid, itemId: 1, slot, setId: null, armorSetId: null, rarity: "epic", star: 6, name: uid, classLimit: null,
    breakthrough: 0, reforgeCount: 0, enhanceLevel: 15, singularityLevel: 0, ascended: false, locked: false,
    equippedBy: null, main: [], subs: [],
    ...over,
  } as unknown as GearPiece;
}

const BASE_FILTERS: SolveFilters = {
  options: { onlyMaxed: false, reforgeMode: "disable", equippedScope: "all", keepCurrent: false, allowBrokenSets: true },
  excludedHeroes: [], statFilters: {}, ratingFilters: {}, priority: {}, topPct: 100, mainPicks: {},
  setPlans: [], excludedSets: [], weaponEffectPicks: {}, accessoryEffectPicks: {}, minQuality: null,
};

function precompute(gear: GearPiece[], emptySlots: string[], over: Partial<SolveFilters> = {}, options: Partial<SolveFilters["options"]> = {}, mode: "score" | "cp" = "score") {
  const hero = {
    uid: "H", charId: 2000001, name: "H", stars: 9, locked: false, exp: 1e12, levelMaxStep: 0, trustExp: 0,
    skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, fusionCharId: 0, fusionLevel: 0,
  };
  const req: SolveRequest = {
    type: "solve", solveId: 1, mode, heroUid: "H", game: GAME,
    inventory: { characters: [hero], gear, presets: [] } as unknown as Inventory,
    userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: hero.skills,
    topK: 10, chunkIndex: 0, chunkCount: 1,
    filters: { ...BASE_FILTERS, ...over, options: { ...BASE_FILTERS.options, emptySlots, ...options } },
  };
  return { ...precomputeContext(req), req };
}

describe("precomputeContext — empty slots", () => {
  const gear = [
    piece("helmet", "h1", { equippedBy: "H" }), piece("helmet", "h2"),
    piece("ooparts", "t1"), piece("weapon", "w1"),
    piece("exclusive", "ee", { equippedBy: "H" }),
  ];

  it("an empty slot's pool is the empty piece alone; the others are untouched", () => {
    const ctx = precompute(gear, ["helmet", "ooparts"]);
    expect(ctx.pools.helmet.map((g) => g.uid)).toEqual([""]);
    expect(ctx.pools.ooparts.map((g) => g.uid)).toEqual([""]);
    expect(ctx.pools.weapon.map((g) => g.uid)).toEqual(["w1"]);
    // No gem slot on an empty Talisman: its allocation variant exists.
    expect(ctx.gemDeltaByTalismanSlots.has(0)).toBe(true);
  });

  it("an empty EE slot drops the hero's EE", () => {
    expect(precompute(gear, []).ee?.uid).toBe("ee");
    expect(precompute(gear, ["exclusive"]).ee).toBeNull();
  });
});

describe("no gems (`options.noGems`)", () => {
  // An ATK gem of the game's table, on the Talisman, the EE and a free Talisman.
  const id = 15001;
  const gem = resolveStat(id, 1, GAME.options)!;
  const holding = (slot: string, uid: string, over: Partial<GearPiece> = {}) =>
    piece(slot, uid, { gemSlots: [id, id, 0, 0, 0], subs: [gem, gem], ...over } as unknown as Partial<GearPiece>);
  const gear = [
    ...["weapon", "helmet", "armor", "gloves", "boots", "accessory"].map((s) => piece(s, s)),
    holding("ooparts", "t1", { equippedBy: "H" }), holding("exclusive", "ee", { equippedBy: "H" }), holding("exclusive", "free"),
  ];
  const solve = async (g: GearPiece[], noGems: boolean, priority: Record<string, number>, mode: "score" | "cp" = "score") => {
    const ctx = precompute(g, [], { priority }, noGems ? { noGems } : {}, mode);
    const { builds } = await solveChunk(ctx, 0, 1, 10);
    return finalizeBuilds(ctx, builds, mode)[0]!;
  };

  it.each([["score", { atk: 3 }], ["score", {}], ["cp", {}]] as const)("%s %o: the build is the one of the same gear with every socket empty", async (mode, priority) => {
    const bare = await solve(gear.map(withoutGems), false, priority, mode);
    const off = await solve(gear, true, priority, mode);
    expect([off.finalStats, off.score, off.cp]).toEqual([bare.finalStats, bare.score, bare.cp]);
    expect(off.pieceUids).toEqual(["weapon", "helmet", "armor", "gloves", "boots", "accessory", "ee", "t1"]);
    expect([...off.gemAllocation.talisman, ...off.gemAllocation.ee].some((x) => x)).toBe(false);
    expect(off.noGems).toBe(true);
    const on = await solve(gear, false, priority, mode);
    expect(on.finalStats.atk).toBeGreaterThan(off.finalStats.atk);
    expect("noGems" in on).toBe(false);
  });

  it("asks for no gem in the Worklist, and « Why this piece? » counts none on either side", async () => {
    const off = await solve(gear, true, { atk: 3 });
    const talisman = gear.find((g) => g.uid === "t1")!;
    const diff = [{ slot: "ooparts", proposed: talisman, worn: null, changed: false }] as unknown as Parameters<typeof worklistChangesFor>[0];
    expect(worklistChangesFor(diff, off.gemAllocation, GAME, [])).toEqual([]);
    const ctx = precompute(gear, []);
    const delta = (noGems: boolean) => pieceDelta(talisman, null, { atk: 1 }, { baseline: ctx.baseline, scaling: ctx.scaling, game: GAME, noGems }).rows.find((r) => r.key === "atk")!.candidate;
    expect(delta(false)).toBeGreaterThan(0);
    expect(delta(true)).toBe(0);
  });

  it("the box puts the option on, then leaves the stored filters as they were; « clear » takes it off too", () => {
    const on = solverFiltersReducer(INITIAL_FILTERS, { type: "toggleGems" });
    expect(on.options.noGems).toBe(true);
    expect(solverFiltersReducer(on, { type: "toggleGems" })).toEqual(INITIAL_FILTERS);
    expect("noGems" in solverFiltersReducer(on, { type: "toggleGems" }).options).toBe(false);
    expect(solverFiltersReducer(on, { type: "clearEmptySlots" })).toEqual(INITIAL_FILTERS);
  });
});

const STUB_GAME = { options: {}, equipment: {}, sets: {}, equipmentPassives: {}, multiTierPassives: {},
  gems: {}, singularityOptions: {}, eePassives: {}, characters: {},
  enhance: { enhanceFactor: 0, tierFactor: 0, maxEnhanceLevel: 15, singularity: { activation: 0, steps: [] }, expCurves: {} },
  buffs: {}, expCharacter: [], charLevelMax: {}, codexCurve: [], archiveBonus: [],
  trustCharacter: [], trustBuffs: [] } as unknown as GameData;

const sc = (baseValue: number): StatScaling => ({
  baseValue, evoValue: 0, awakValue: 0, awakPct: 0, transcendPct: 0, codexPct: 0, buffPct: 0, buffValue: 0,
});
const SCALING: ScalingMap = { atk: sc(1200), def: sc(600), hp: sc(6000), eff: sc(100), res: sc(100) };
const BASELINE: FinalStatsBaseline = { spd: 100, chc: 5, chd: 50, pen: 0, dmgInc: 0, dmgRed: 0 };
const SKILLS = { first: 3, second: 2, ultimate: 4, chainPassive: 1 };
const STAR_META = { showUIStar: 5, starPlus: 1, fused: false };

const FILTERS: SolveFilters = {
  options: { onlyMaxed: false, reforgeMode: "disable", equippedScope: "all", keepCurrent: false, allowBrokenSets: true },
  excludedHeroes: [], statFilters: {}, ratingFilters: {}, priority: {}, topPct: 100,
  mainPicks: {}, setPlans: [], excludedSets: [], weaponEffectPicks: {}, accessoryEffectPicks: {}, minQuality: null,
};

function makeCtx(pools: SolveContext["pools"], filters: Partial<SolveFilters>, gear: GearPiece[] = []): SolveContext {
  const setPlans: SetPlan[] = filters.setPlans ?? [];
  const req: SolveRequest = {
    type: "solve", solveId: 1, mode: "score", heroUid: "hero",
    inventory: { gear, characters: [], presets: [] } as unknown as Inventory,
    game: STUB_GAME, userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: SKILLS,
    filters: { ...FILTERS, ...filters, setPlans }, topK: 1000, chunkIndex: 0, chunkCount: 1,
  };
  return {
    req, pools, baseline: BASELINE, scaling: SCALING, ee: null, chaos: [],
    poolSizes: {}, scoredGems: [],
    gemDeltaByTalismanSlots: new Map([[0, null], [4, null], [5, null]]),
    gemAllocByTalismanSlots: new Map([[0, { talisman: [], ee: [] }], [4, { talisman: [], ee: [] }], [5, { talisman: [], ee: [] }]]),
    skills: SKILLS, starMeta: STAR_META, dmgStat: "atk", noCrit: false, skillFactor: 1, turnFactor: 1,
    setPlans, allowBrokenSets: filters.options?.allowBrokenSets ?? true,
    reforgeTickWeights: null,
  };
}

describe("solveChunk / finalizeBuilds — empty slots", () => {
  const pools = (): SolveContext["pools"] => ({
    weapon: [piece("weapon", "w1")],
    helmet: [emptyPieceOf("helmet")],
    armor: [piece("armor", "a_A", { armorSetId: "A" })],
    gloves: [piece("gloves", "g_A", { armorSetId: "A" })],
    boots: [piece("boots", "b_A", { armorSetId: "A" })],
    accessory: [piece("accessory", "ac1")],
    ooparts: [emptyPieceOf("ooparts")],
  });
  const noBroken = { ...FILTERS.options, allowBrokenSets: false, emptySlots: ["helmet", "ooparts"] };

  it("an empty slot is \"\" in pieceUids, and \"no broken sets\" counts the filled armor slots only", async () => {
    const res = await solveChunk(makeCtx(pools(), { options: noBroken }), 0, 1, 1000);
    expect(res.builds.map((b) => b.pieceUids)).toEqual([["w1", "", "a_A", "g_A", "b_A", "ac1", ""]]);
  });

  it("a set plan counts on the remaining pieces (3 of 4 armor slots, a 4-piece set is out of reach)", async () => {
    const two = await solveChunk(makeCtx(pools(), { options: noBroken, setPlans: [[{ setId: "A", count: 2 }]] }), 0, 1, 1000);
    expect(two.builds).toHaveLength(1);
    const four = await solveChunk(makeCtx(pools(), { options: noBroken, setPlans: [[{ setId: "A", count: 4 }]] }), 0, 1, 1000);
    expect(four.builds).toHaveLength(0);
  });

  it("the build carries its empty slots, and the worn piece taken off counts as a change", async () => {
    const worn = [piece("helmet", "hW", { equippedBy: "hero" }), piece("weapon", "w1", { equippedBy: "hero" })];
    const ctx = makeCtx(pools(), { options: noBroken }, worn);
    const res = await solveChunk(ctx, 0, 1, 1000);
    const [b] = finalizeBuilds(ctx, res.builds, "score");
    expect(b!.emptySlots).toEqual(["helmet", "ooparts"]);
    // a_A, g_A, b_A, ac1 put on + hW taken off; w1 is worn already, "" is no piece.
    expect(b!.upg).toBe(5);
  });
});

describe("Equip / Worklist — taking off the piece of an empty slot", () => {
  const hW = piece("helmet", "hW", { equippedBy: "H" });
  const tW = piece("ooparts", "tW", { equippedBy: "H" });
  const other = piece("helmet", "hO", { equippedBy: "X" });
  const byUid = new Map([hW, tW, other].map((g) => [g.uid, g]));

  it("takeOffsOf: what the hero wears in the build's empty slots", () => {
    expect(takeOffsOf(["helmet"], "H", byUid).map((g) => g.uid)).toEqual(["hW"]);
    expect(takeOffsOf(["helmet", "ooparts", "boots"], "H", byUid).map((g) => g.uid).sort()).toEqual(["hW", "tW"]);
    expect(takeOffsOf(undefined, "H", byUid)).toEqual([]);
  });

  const lines = worklistChangesFor([], undefined, null, [hW]);
  const takeOff = lines[0]!;
  const entry: WorklistEntry = { id: "e", heroUid: "H", heroName: "H", charId: 0, mode: "score", cp: null, upg: 1, changes: lines, createdAt: 0 };
  const inv = (owner: string | null) => ({ gear: [{ ...hW, equippedBy: owner }] }) as unknown as Inventory;

  it("worklistChangesFor: one take-off line (toUid \"\", fromUid the worn piece)", () => {
    expect(lines).toHaveLength(1);
    expect(takeOff).toMatchObject({ slot: "helmet", toUid: "", fromUid: "hW", toName: "Leave empty" });
  });

  it("applied once the piece is off the hero, never stale, claims nothing", () => {
    expect(isChangeApplied(takeOff, new Set(["hW"]), new Map())).toBe(false);
    expect(isChangeApplied(takeOff, new Set(), new Map())).toBe(true);
    const st = changeState(takeOff, { equippedOnHero: new Set(["hW"]), invUids: new Set(["hW"]), contended: new Map() });
    expect(st).toEqual({ applied: false, stale: false, conflict: false });
    expect(worklistClaims([entry], inv("H"))).toEqual({});
    expect(remainingChangeCount([entry], inv("H"))).toBe(1);
    expect(remainingChangeCount([entry], inv(null))).toBe(0);
  });

  it("the plan unequips it (hero \"0\"), and frees it for another entry", () => {
    const plan = planWorklist([entry], inv("H"));
    expect(plan.assignments).toEqual([{ uid: "hW", heroUid: "0", from: "H", entryId: "e", slot: "helmet" }]);
    expect(planWorklist([entry], inv(null)).assignments).toEqual([]);
    const wants: WorklistEntry = { ...entry, id: "f", heroUid: "Y", changes: [{ slot: "helmet", toUid: "hW", toName: "hW", fromUid: null, fromName: null, done: false }] };
    const both = planWorklist([wants, entry], inv("H"));
    expect(both.order).toEqual(["e", "f"]);
    expect(both.contended.size).toBe(0);
  });
});

describe("R-133 — a take-off never undoes another entry's equip", () => {
  afterEach(() => vi.unstubAllGlobals());
  const game = { equipment: { 30: { slot: "weapon" }, 40: { slot: "helmet" } } } as unknown as GameData;
  /** Snapshot: A wears weapon P, B wears helmet Q. */
  const raw = {
    ItemList: [
      { ItemUID: "P", ItemID: 30, CharUID: "A" },
      { ItemUID: "Q", ItemID: 40, CharUID: "B" },
    ],
  } as unknown as RawUserItem;
  function stubSnapshot(): () => RawUserItem {
    let written: RawUserItem | null = null;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: string }) => {
      if (url === "/captured/user_item.json") return new Response(JSON.stringify(raw));
      written = JSON.parse(init!.body!) as RawUserItem;
      return new Response("{}");
    }));
    return () => written!;
  }
  const owner = (r: RawUserItem, u: string) => r.ItemList.find((it) => it.ItemUID === u)?.CharUID;
  // A: weapon left empty (take P off), helmet Q from B. B: weapon P.
  const a: WorklistEntry = { id: "a", heroUid: "A", heroName: "A", charId: 0, mode: "score", cp: null, upg: 2, createdAt: 0, changes: [
    { slot: "weapon", toUid: "", toName: "Leave empty", fromUid: "P", fromName: "P", done: false },
    { slot: "helmet", toUid: "Q", toName: "Q", fromUid: null, fromName: null, done: false },
  ] };
  const b: WorklistEntry = { id: "b", heroUid: "B", heroName: "B", charId: 0, mode: "score", cp: null, upg: 1, createdAt: 0, changes: [
    { slot: "weapon", toUid: "P", toName: "P", fromUid: null, fromName: null, done: false },
  ] };
  const inventory = { gear: [{ uid: "P", equippedBy: "A" }, { uid: "Q", equippedBy: "B" }] } as unknown as Inventory;

  it("the plan lists the take-offs first, with the hero they come off", () => {
    const plan = planWorklist([b, a], inventory);
    expect(plan.assignments[0]).toMatchObject({ uid: "P", heroUid: "0", from: "A" });
  });

  it("Apply all: B ends with P, A with Q, whatever the entry order", async () => {
    for (const list of [[b, a], [a, b]]) {
      const written = stubSnapshot();
      expect(await equipAssignments(game, planWorklist(list, inventory).assignments)).toBe("ok");
      expect([owner(written(), "P"), owner(written(), "Q")]).toEqual(["B", "A"]);
    }
  });

  it("a take-off listed after the equip still leaves the piece on its new hero", async () => {
    const written = stubSnapshot();
    await equipAssignments(game, [{ uid: "P", heroUid: "B" }, { uid: "P", heroUid: "0", from: "A" }]);
    expect(owner(written(), "P")).toBe("B");
  });

  it("equipPieces takes off before it equips", async () => {
    const written = stubSnapshot();
    await equipPieces(game, ["Q"], "A", ["P"]);
    expect([owner(written(), "P"), owner(written(), "Q")]).toEqual(["0", "A"]);
  });
});

describe("R-134 — sets out of reach of the slots left empty", () => {
  it("names the empty slots and what the sets need; null while a plan fits", () => {
    expect(emptySlotsSetsReason(["helmet"], [[{ setId: "A", count: 4 }]])).toBe("Helmet left empty: 3 armor slots left, the sets required need 4 pieces");
    expect(emptySlotsSetsReason(["helmet", "boots"], [[{ setId: "A", count: 2 }, { setId: "B", count: 2 }]])).toBe("Helmet, Boots left empty: 2 armor slots left, the sets required need 4 pieces");
    // One plan of the OR list still fits: nothing to say.
    expect(emptySlotsSetsReason(["helmet"], [[{ setId: "A", count: 4 }], [{ setId: "B", count: 2 }]])).toBeNull();
    expect(emptySlotsSetsReason(["weapon"], [[{ setId: "A", count: 4 }]])).toBeNull();
    expect(emptySlotsSetsReason(["helmet"], [[]])).toBeNull();
    expect(emptySlotsSetsReason(undefined, [[{ setId: "A", count: 4 }]])).toBeNull();
  });

  it("a team member's \"no build\" line says it, after an emptied pool", () => {
    const why = emptySlotsSetsReason(["helmet"], [[{ setId: "A", count: 4 }]]);
    expect(emptySolveReason(null, null, why)).toBe(`The sets required can't fit — ${why}`);
    expect(emptySolveReason({ weapon: { hit: 0, total: 3 } } as never, null, why)).toMatch(/^A slot has no pieces left/);
  });
});

describe("filter actions — empty slots", () => {
  it("toggle adds and removes a slot; the key is dropped when none is left", () => {
    let f = solverFiltersReducer(INITIAL_FILTERS, { type: "toggleEmptySlot", slot: "helmet" });
    f = solverFiltersReducer(f, { type: "toggleEmptySlot", slot: "exclusive" });
    expect(f.options.emptySlots).toEqual(["helmet", "exclusive"]);
    f = solverFiltersReducer(f, { type: "toggleEmptySlot", slot: "helmet" });
    expect(f.options.emptySlots).toEqual(["exclusive"]);
    f = solverFiltersReducer(f, { type: "clearEmptySlots" });
    expect("emptySlots" in f.options).toBe(false);
  });
});
