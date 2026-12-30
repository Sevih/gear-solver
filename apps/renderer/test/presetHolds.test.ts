/// <reference types="node" />
// In-game presets in the solver pool (`lib/presets/presetHolds.ts`):
// "Optimize preset →" on a preset of rank N never takes the pieces of a preset
// not strictly lower priority; without a target preset nothing is held (no
// preset lock since 16/12). Then the same rule through `precomputeContext`
// (`allow()`) on the real contract, stacked with `excludedPieceUids` and
// `worklistClaims`. Its gems: `presetGemHolds.test.ts`.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GameData, GearPiece, Inventory, Preset, StatType } from "@gear-solver/core";
import { presetBlockedUids, presetGameOrder, presetHoldersOf, presetHolds, withoutPresets, type PresetHolds } from "../src/lib/presets/presetHolds.js";
import { presetGemHolds } from "../src/lib/presets/presetGemHolds.js";
import { availableChaos } from "../src/lib/chaos/chaosPick.js";
import { fillUnrankedByOrder } from "../src/lib/storage/rankPriority.js";
import { buildGemPool } from "../src/lib/solver/gems.js";
import { precomputeContext } from "../src/lib/solver/engine.js";
import { solveArgsOf, type SolveInputs } from "../src/lib/solver/solveArgs.js";
import type { SolveFilters, SolveRequest } from "../src/lib/solver/types.js";

const preset = (num: number, itemUids: string[], extra: Partial<Preset> = {}): Preset => ({
  num, name: `P${num}`, itemUids, favorite: false, presetType: 0, sortOrder: 0, ...extra,
});
const piece = (uid: string, slot: GearPiece["slot"] = "ooparts"): GearPiece => ({ uid, slot } as GearPiece);
const holds = (presets: Preset[], rank: Record<string, number>): PresetHolds =>
  presetHolds({ gear: presets.flatMap((p) => p.itemUids).filter((u) => u !== "0").map((u) => piece(u)), presets }, rank);
const blocked = (h: PresetHolds, target: number | null) => [...presetBlockedUids(h, target)].sort();

describe("presetHolds", () => {
  it("indexes each piece's presets, EE and empty slots left out", () => {
    const gear = [piece("w1", "weapon"), piece("ee", "exclusive"), piece("t1")];
    const h = presetHolds({ gear, presets: [preset(1, ["w1", "0", "ee", "t1"]), preset(2, ["t1", ""])] }, { 1: 1 });
    expect(h.holders).toEqual({ w1: [1], t1: [1, 2] });
    expect(h.rank).toEqual({ 1: 1 });
  });
});

describe("the reactor and the module", () => {
  const gear = [piece("r1", "chaosReactor"), piece("m1", "chaosModule"), piece("r3", "chaosReactor")];
  const h = presetHolds({ gear, presets: [preset(1, ["0"], { chaosUids: ["r1", "m1"] }), preset(2, []), preset(3, [], { chaosUids: ["r3", "0"] })] }, { 1: 1, 2: 2, 3: 3 });

  it("held like the other pieces: by the presets above, not by those below (sevih, 30/12)", () => {
    expect([1, 2, 3].map((n) => blocked(h, n))).toEqual([[], ["m1", "r1"], ["m1", "r1"]]);
    expect(availableChaos(gear, { heroUid: "H", heroClass: null, excludedHeroes: [], presetHolds: h, targetPresetNum: 2 }).map((g) => g.uid)).toEqual(["r3"]);
  });

  it("withoutPresets: only the others hold", () => {
    expect(blocked(withoutPresets(h, new Set([1])), 3)).toEqual([]);
    expect(blocked(withoutPresets(h, new Set([2, 3])), 3)).toEqual(["m1", "r1"]);
  });
});

describe("a preset without a reactor or a module: those its hero wears (R-599)", () => {
  const gear = [{ ...piece("r1", "chaosReactor"), equippedBy: "A" }, { ...piece("m1", "chaosModule"), equippedBy: "A" }, piece("r9", "chaosReactor")] as GearPiece[];
  // 1 holds a reactor, no module; 2 is another preset of A; 3 is B's.
  const h = presetHolds({ gear, presets: [preset(1, [], { chaosUids: ["r9", "0"] }), preset(2, []), preset(3, []), preset(4, [])] }, { 1: 1, 2: 2, 3: 3 }, new Map([[1, "A"], [2, "A"], [3, "B"]]));
  it("held from the presets below of the other heroes, a hero's own next preset aside (R-589)", () => {
    expect([1, 2, 3, 4].map((n) => blocked(h, n))).toEqual([[], ["r9"], ["m1", "r1", "r9"], ["m1", "r1", "r9"]]);
  });
  it("the first preset alone holds only the slot it leaves empty; decided in the pass, none", () => {
    expect(blocked(withoutPresets(h, new Set([2])), 3)).toEqual(["m1", "r9"]);
    expect(blocked(withoutPresets(h, new Set([1, 2])), 3)).toEqual([]);
  });
  it("without the reference heroes: the presets' own pieces only", () => {
    expect(blocked({ holders: h.holders, rank: h.rank }, 3)).toEqual(["r9"]);
  });
});

describe("presetBlockedUids", () => {
  // Ranks 1..4, preset 9 unranked; one piece each.
  const P = [preset(1, ["a"]), preset(2, ["b"]), preset(3, ["c"]), preset(4, ["d"]), preset(9, ["u"])];
  const RANK = { 1: 1, 2: 2, 3: 3, 4: 4 };

  it("no table → nothing blocked", () => {
    expect(presetBlockedUids(undefined, 3).size).toBe(0);
  });
  it("target rank 3: the pieces of ranks 1 and 2 are out, rank 4 and the unranked stay", () => {
    expect(blocked(holds(P, RANK), 3)).toEqual(["a", "b"]);
  });
  it("target rank 1 takes everything; an unranked target takes nothing of another preset", () => {
    expect(blocked(holds(P, RANK), 1)).toEqual([]);
    expect(blocked(holds(P, RANK), 9)).toEqual(["a", "b", "c", "d"]);
  });
  it("without a target preset nothing is held", () => {
    expect(blocked(holds(P, RANK), null)).toEqual([]);
  });
  it("a piece held by two presets: the best-ranked holder other than the target counts", () => {
    // s1: rank 4 + rank 1; s2: rank 4 + unranked 9; s3: the target + rank 4.
    const two = [preset(1, ["s1"]), preset(3, ["s3"]), preset(4, ["s1", "s2", "s3"]), preset(9, ["s2"])];
    const h = holds(two, RANK);
    expect(blocked(h, 3)).toEqual(["s1"]);
    expect(blocked(h, null)).toEqual([]);
    expect(blocked(h, 4)).toEqual(["s1", "s3"]); // s3: preset 3 outranks 4
  });
});

describe("presetHoldersOf", () => {
  const h = holds([preset(1, ["x"]), preset(2, ["x"]), preset(3, ["x"]), preset(5, ["y"])], { 3: 1, 1: 2 });
  it("the presets other than the target holding the piece, best-ranked first", () => {
    expect(presetHoldersOf(h, "x", null)).toEqual([3, 1, 2]);
    expect(presetHoldersOf(h, "x", 3)).toEqual([1, 2]);
    expect(presetHoldersOf(h, "y", 5)).toEqual([]);
    expect(presetHoldersOf(h, "free", null)).toEqual([]);
    expect(presetHoldersOf(undefined, "x", null)).toEqual([]);
  });
});

describe("default preset rank = the in-game order", () => {
  const presets = [
    preset(1, [], { sortOrder: 1 }),
    preset(2, [], { favorite: true }),
    preset(3, [], { sortOrder: 5 }),
    preset(4, [], { presetType: 1, favorite: true }),
    preset(5, []),
  ];
  it("favorites first, then sortOrder descending, then num; Master League last", () => {
    expect(presetGameOrder(presets)).toEqual(["2", "3", "1", "5", "1000004"]);
  });
  it("fills the presets never offered a rank below the ranked ones, a cleared one stays cleared", () => {
    expect(fillUnrankedByOrder({}, presetGameOrder(presets))).toEqual({ 2: 1, 3: 2, 1: 3, 5: 4, 1000004: 5 });
    expect(fillUnrankedByOrder({ 5: 1 }, presetGameOrder(presets), new Set(["3"]))).toEqual({ 5: 1, 2: 2, 1: 3, 1000004: 4 });
  });
});

/* ── through the engine, on the real contract ───────────────────────────── */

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

/** A 6★ talisman (Tactician's Charm), free unless `equippedBy`. */
function talisman(uid: string, equippedBy: string | null = null, gemSlots: number[] = []): GearPiece {
  return {
    uid, itemId: 10207, slot: "ooparts", setId: null, armorSetId: null, rarity: "unique", star: 6, name: uid, classLimit: null,
    breakthrough: 4, reforgeCount: 0, enhanceLevel: 10, singularityLevel: 0, ascended: false, locked: false,
    equippedBy, main: [{ stat: "atkPct" as StatType, value: 30, percent: true }], subs: [], gemSlots,
  } as unknown as GearPiece;
}

function talismanPool(gear: GearPiece[], presets: Preset[], extra: Partial<SolveRequest> & { rank?: Record<string, number>; scope?: "none" | "lower" | "all"; seen?: (kept: string[]) => void }): string[] {
  const hero = {
    uid: "H", charId: 2000001, name: "H", stars: 9, locked: false, exp: 1e12, levelMaxStep: 0, trustExp: 0,
    skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, fusionCharId: 0, fusionLevel: 0,
  };
  const filters: SolveFilters = {
    options: { onlyMaxed: false, reforgeMode: "disable", equippedScope: extra.scope ?? "all", keepCurrent: false, allowBrokenSets: true },
    excludedHeroes: [], statFilters: {}, ratingFilters: {}, priority: {}, topPct: 100, mainPicks: {},
    setPlans: [], excludedSets: [], weaponEffectPicks: {}, accessoryEffectPicks: {}, minQuality: null,
  };
  const inventory = { characters: [hero], gear, presets } as unknown as Inventory;
  const req: SolveRequest = {
    type: "solve", solveId: 1, mode: "score", heroUid: "H", game: GAME, inventory,
    userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: hero.skills,
    topK: 10, chunkIndex: 0, chunkCount: 1, filters,
    presetHolds: presetHolds(inventory, extra.rank ?? {}),
    ...extra,
  };
  // The talismans here are identical: the engine keeps one and lists the
  // others as its equivalents (`equivalents.ts`) — every one `allow` let in.
  const ctx = precomputeContext(req);
  extra.seen?.(ctx.pools.ooparts.map((g) => g.uid));
  return ctx.pools.ooparts.flatMap((g) => [g.uid, ...(ctx.alternatives?.[g.uid] ?? [])]).sort();
}

describe("allow() with presetHolds", () => {
  // t1 rank 1 · t3 rank 2 · t4 rank 3 · t5 rank 4 · t9 unranked · free = in no preset.
  const GEAR = ["t1", "t3", "t4", "t5", "t9", "free"].map((u) => talisman(u));
  const PRESETS = [preset(1, ["t1"]), preset(3, ["t3"]), preset(4, ["t4"]), preset(5, ["t5"]), preset(9, ["t9"])];
  const opts = { rank: { 1: 1, 3: 2, 4: 3, 5: 4 } };

  it("no target preset: every piece stays in the pool", () => {
    expect(talismanPool(GEAR, PRESETS, { ...opts, targetPresetNum: null })).toEqual(["free", "t1", "t3", "t4", "t5", "t9"]);
  });
  it("optimizing preset 3 (rank 2): rank 1 out, the lower and unranked ones in", () => {
    expect(talismanPool(GEAR, PRESETS, { ...opts, targetPresetNum: 3 })).toEqual(["free", "t3", "t4", "t5", "t9"]);
  });
  it("a request without the table (older payload) keeps every piece", () => {
    expect(talismanPool(GEAR, PRESETS, { ...opts, presetHolds: undefined, targetPresetNum: 3 })).toEqual(["free", "t1", "t3", "t4", "t5", "t9"]);
  });
  it("stacks with excludedPieceUids and worklistClaims", () => {
    // t4 is fair game for preset 3 but excluded by hand; `free` is reserved by
    // the Worklist for hero X, not lower priority than H under "lower".
    expect(talismanPool(GEAR, PRESETS, {
      ...opts, targetPresetNum: 3, scope: "lower", excludedPieceUids: ["t4"], worklistClaims: { free: "X" },
    })).toEqual(["t3", "t5", "t9"]);
  });
  it("applies to the solving hero's own pieces too (a better-ranked preset holds them)", () => {
    const worn = [talisman("mine", "H"), talisman("other")];
    expect(talismanPool(worn, [preset(2, ["mine"]), preset(3, [])], { rank: { 2: 1, 3: 2 }, targetPresetNum: 3 })).toEqual(["other"]);
  });
});

describe("a preset's own pieces, in a solve aimed at it", () => {
  const gear = [talisman("t1"), talisman("t2"), talisman("t3")];
  const presets = [preset(1, ["t2"]), preset(3, ["t1"])];
  const pinsFor = (num: number | null, pins?: string[]) => solveArgsOf(
    { filters: {}, hero: { uid: "H", skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 } }, presetHolds: holds(presets, { 1: 1, 3: 2 }), targetPresetNum: num } as unknown as SolveInputs, { topN: 1, topK: 1, ...(pins ? { pinPieceUids: pins } : {}) },
  ).pinPieceUids;
  it("are asked for, with those of a result's row; none without a preset", () => {
    expect(pinsFor(1)).toEqual(["t2"]);
    expect(pinsFor(3, ["x"])).toEqual(["x", "t1"]);
    expect(pinsFor(null)).toBeUndefined();
  });
  it("stay rather than a twin, another preset's or a free one", () => {
    // The first uid stands for the three when nothing is asked for.
    const first = (pinPieceUids?: string[]) => {
      let kept: string[] = [];
      talismanPool(gear, presets, { ...(pinPieceUids ? { pinPieceUids } : {}), seen: (uids) => { kept = uids; } });
      return kept;
    };
    expect(first()).toEqual(["t1"]);
    expect(first(pinsFor(1))).toEqual(["t2"]);
  });
});

describe("the gems of a held Talisman", () => {
  it("in the pool when nothing says which gems the presets hold", () => {
    const inv = { gear: [talisman("tl", null, [15001]), talisman("tf", null, [15004])], characters: [], presets: [] } as unknown as Inventory;
    const opts = { heroUid: "H", equippedScope: "all" as const, heroPriority: {}, excludedHeroes: new Set<string>() };
    expect([...buildGemPool(inv, opts).keys()].sort()).toEqual([15001, 15004]);
  });
  it("through the engine: a better-ranked preset's Talisman leaves the piece pool, and its gems with it (sevih, 30/12)", () => {
    // tf's wearer is in no preset: on offer though « Equipped items » is None.
    const gear = [talisman("tl", null, [15001]), talisman("tf", "nobody's", [15004])];
    const presets = [preset(2, ["tl"]), preset(3, [])];
    expect(talismanPool(gear, presets, { rank: { 2: 1, 3: 2 }, targetPresetNum: 3 })).toEqual(["tf"]);
    const hero = {
      uid: "H", charId: 2000001, name: "H", stars: 9, locked: false, exp: 1e12, levelMaxStep: 0, trustExp: 0,
      skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, fusionCharId: 0, fusionLevel: 0,
    };
    const inventory = { characters: [hero], gear, presets, gemsAnyLevel: true } as unknown as Inventory;
    const ctx = precomputeContext({
      type: "solve", solveId: 1, mode: "score", heroUid: "H", game: GAME, inventory,
      userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: hero.skills,
      topK: 10, chunkIndex: 0, chunkCount: 1,
      filters: {
        options: { onlyMaxed: false, reforgeMode: "disable", equippedScope: "none", keepCurrent: false, allowBrokenSets: true },
        excludedHeroes: [], statFilters: {}, ratingFilters: {}, priority: { atk: 1 }, topPct: 100, mainPicks: {},
        setPlans: [], excludedSets: [], weaponEffectPicks: {}, accessoryEffectPicks: {}, minQuality: null,
      },
      presetHolds: { ...presetHolds(inventory, { 2: 1, 3: 2 }), gems: presetGemHolds({ inventory, rank: { 2: 1, 3: 2 }, presetHeroes: {}, references: new Map(), kept: {} }) },
      targetPresetNum: 3,
    });
    expect(ctx.scoredGems.map((g) => g.id).sort()).toEqual([15004]);
  });
});
