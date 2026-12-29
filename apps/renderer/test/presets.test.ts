/**
 * Presets tab model — `presetRows` (pieces, wearers, missing / shared pieces),
 * `evaluatePresetFor` / `bestKnownFor` / `presetLoss` (a preset scored on one
 * hero against their best known outfit) and the `gs.presetHeroes` store.
 * Heroes are hand-built `HeroBase`s (plain baseline/scaling, no compose).
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Character, GameData, GearPiece, Inventory, Preset, RolledStat, StatScaling } from "@gear-solver/core";
import { resolveStat } from "@gear-solver/core";
import { filterPresets, presetClasses, presetGearClass, unwearablePieces, presetRows, presetsByOutfit, presetSignature, type PresetRow } from "../src/lib/presets/presetRows.js";
import { bestKnownFor, evaluateBuildFor, evaluatePresetFor, presetLoss, withGearIndex, type HeroBase, type PresetEvalContext } from "../src/lib/presets/evaluate.js";
import { pickInRealRolls } from "../src/lib/presets/reoptimize.js";
import type { SolveBuild } from "../src/lib/solver/types.js";
import { effectivePriority } from "../src/lib/heroPriority/weights.js";
import { computeFinalStats, type FinalStatsBaseline, type ScalingMap } from "../src/lib/composeBuild.js";
import { computeScore } from "../src/lib/solver/ratings.js";
import { calcBattlePower } from "../src/lib/solver/cp.js";
import {
  addPresetAssociated, loadPresetHeroes, persistPresetHeroes, presetHeroesFor, removePresetAssociated, setPresetReference,
  PRESET_HEROES_KEY,
} from "../src/lib/storage/presetHeroes.js";
import type { SavedBuild } from "../src/lib/storage/savedBuilds.js";

const atk = (value: number): RolledStat => ({ stat: "atk", value, percent: false, source: "option" });

function piece(slot: GearPiece["slot"], uid: string, equippedBy: string | null, main: RolledStat[] = []): GearPiece {
  return {
    uid, itemId: 1, slot, setId: null, armorSetId: null,
    rarity: "unique", star: 6, name: uid, classLimit: null,
    breakthrough: 0, reforgeCount: 0, enhanceLevel: 10, singularityLevel: 0,
    ascended: false, locked: false, equippedBy, main, subs: [],
  } as GearPiece;
}

const hero = (uid: string): Character => ({ uid, charId: 1, name: uid } as unknown as Character);
const preset = (num: number, itemUids: string[]): Preset => ({ num, name: `P${num}`, itemUids, favorite: false, presetType: 0, sortOrder: 0 });

/** Wire order: weapon, accessory, helmet, armor, gloves, boots, EE, talisman. */
const wire = (w: string, ac: string, h: string, a: string, g: string, b: string, ee: string, t: string) => [w, ac, h, a, g, b, ee, t];

// Hero A wears w1 + the common armor; hero B the same with w2 instead of w1.
// Each wears their own EE (+50 / +80 flat ATK).
const GEAR: GearPiece[] = [
  piece("weapon", "w1", "A", [atk(300)]),
  piece("weapon", "w2", "B", [atk(500)]),
  piece("accessory", "ac1", "A"), piece("helmet", "h1", "A"), piece("armor", "a1", "A"),
  piece("gloves", "g1", "A"), piece("boots", "b1", "A"), piece("ooparts", "t1", "A"),
  piece("accessory", "ac2", "B"), piece("helmet", "h2", "B"), piece("armor", "a2", "B"),
  piece("gloves", "g2", "B"), piece("boots", "b2", "B"), piece("ooparts", "t2", "B"),
  piece("exclusive", "eeA", "A", [atk(50)]),
  piece("exclusive", "eeB", "B", [atk(80)]),
  piece("exclusive", "eeX", null, [atk(999)]),
];

// Preset 1 = A's outfit, with ANOTHER EE in the wire EE slot (ignored).
// Preset 2 = B's armor with w1 (shared with preset 1) and a vanished helmet.
// Preset 3 = all empty.
const INVENTORY: Inventory = {
  gear: GEAR,
  characters: [hero("A"), hero("B")],
  presets: [
    preset(2, wire("w1", "ac2", "999", "a2", "g2", "b2", "0", "t2")),
    preset(1, wire("w1", "ac1", "h1", "a1", "g1", "b1", "eeX", "t1")),
    preset(3, wire("0", "0", "0", "0", "0", "0", "0", "0")),
  ],
};

describe("presetRows", () => {
  const rows = presetRows(INVENTORY);
  const byNum = (n: number) => rows.find((r) => r.preset.num === n)!;

  it("lists presets in number order when nothing else orders them, the EE slot never part of them", () => {
    expect(rows.map((r) => r.preset.num)).toEqual([1, 2, 3]);
    expect(byNum(1).pieces.map((p) => p.slot)).toEqual(["weapon", "accessory", "helmet", "armor", "gloves", "boots", "ooparts"]);
    expect(byNum(1).pieces.some((p) => p.uid === "eeX")).toBe(false);
  });

  it("the exact wearer is found despite a different EE; one piece off is not a wearer", () => {
    expect(byNum(1).wearerUids).toEqual(["A"]);
    // B wears preset 2's armor but w2, not w1 (and the helmet is gone anyway).
    expect(byNum(2).wearerUids).toEqual([]);
    const swapped: Inventory = { ...INVENTORY, presets: [preset(4, wire("w2", "ac1", "h1", "a1", "g1", "b1", "0", "t1"))] };
    expect(presetRows(swapped)[0]!.wearerUids).toEqual([]);
  });

  it("a piece the inventory no longer holds is flagged, its slot from the wire position", () => {
    const helmet = byNum(2).pieces.find((p) => p.uid === "999")!;
    expect(helmet).toMatchObject({ slot: "helmet", piece: null, missing: true });
    expect(byNum(2).missingCount).toBe(1);
    expect(byNum(2).presentPieces.map((p) => p.uid)).not.toContain("999");
  });

  it("a piece held by two presets is flagged on both", () => {
    expect(byNum(1).pieces.find((p) => p.uid === "w1")!.sharedWith).toEqual([{ id: 2, num: 2, name: "P2" }]);
    expect(byNum(2).pieces.find((p) => p.uid === "w1")!.sharedWith).toEqual([{ id: 1, num: 1, name: "P1" }]);
    expect(byNum(1).sharedCount).toBe(1);
    expect(byNum(1).pieces.find((p) => p.uid === "h1")!.sharedWith).toEqual([]);
  });

  it("an all-empty preset has no piece and no wearer", () => {
    expect(byNum(3)).toMatchObject({ empty: true, pieces: [], chaosPieces: [], wearerUids: [] });
  });

  it("the Chaos reactor and module of a preset: apart from its 8 slots, flagged when missing or shared", () => {
    const reactor = piece("chaosReactor", "r1", "A");
    const inv: Inventory = {
      gear: [...GEAR, reactor],
      characters: [hero("A")],
      presets: [
        { ...preset(1, wire("w1", "ac1", "h1", "a1", "g1", "b1", "0", "t1")), chaosUids: ["r1", "m9"] },
        { ...preset(2, wire("0", "0", "0", "0", "0", "0", "0", "0")), chaosUids: ["r1", "0"] },
      ],
    };
    const [p1, p2] = presetRows(inv);
    expect(p1!.chaosPieces.map((p) => [p.slot, p.uid, p.missing])).toEqual([["chaosReactor", "r1", false], ["chaosModule", "m9", true]]);
    expect(p1!.missingCount).toBe(p1!.pieces.filter((p) => p.missing).length + 1);
    expect(p1!.chaosPieces[0]!.sharedWith).toEqual([{ id: 2, num: 2, name: "P2" }]);
    // The preset's own 8 slots, its wearers and classes are read without them.
    expect(p1!.pieces.some((p) => p.uid === "r1")).toBe(false);
    expect(p1!.wearerUids).toEqual(["A"]);
    expect(p2!.chaosPieces.map((p) => p.uid)).toEqual(["r1"]);
  });

  it("presetsByOutfit keeps every preset of an outfit, the unnamed ones too", () => {
    const p = (num: number, name: string, itemUids: string[], presetType = 0) => ({ num, name, itemUids, favorite: false, presetType, sortOrder: 0 });
    const by = presetsByOutfit([p(1, "Raid", ["w", "a"]), p(2, "", ["a", "w"]), p(1, "ML", ["w"], 1), p(4, "Empty", ["0"])], new Map());
    expect(by.get("a,w")!.map((r) => [r.num, r.name])).toEqual([[1, "Raid"], [2, ""]]);
    expect(by.get("w")).toEqual([{ id: 1_000_001, num: 1, name: "ML" }]);
    expect(by.size).toBe(2);
  });

  it("presetSignature skips the EE and empty slots, order-free", () => {
    const slots = new Map(GEAR.map((g) => [g.uid, g.slot]));
    expect(presetSignature(["h1", "eeA", "0", "w1"], slots)).toBe(presetSignature(["w1", "h1"], slots));
  });

  it("presetSignature skips the Chaos reactor / module a hero wears (a preset is read on 8 slots)", () => {
    const slots = new Map<string, GearPiece["slot"]>([...GEAR.map((g) => [g.uid, g.slot] as const), ["rea", "chaosReactor"], ["mod", "chaosModule"]]);
    expect(presetSignature(["w1", "h1", "rea", "mod"], slots)).toBe(presetSignature(["w1", "h1"], slots));
  });
});

describe("presetRows — the in-game editor's order", () => {
  const p = (num: number, favorite: boolean, sortOrder: number, presetType = 0): Preset => ({
    ...preset(num, wire("0", "0", "0", "0", "0", "0", "0", "0")), favorite, sortOrder, presetType,
  });
  it("favorites first, then the player's order (higher first), then num; Master League after", () => {
    const inv: Inventory = {
      ...INVENTORY,
      presets: [p(6, true, 9, 1), p(1, false, 0), p(4, false, 2), p(2, true, 0), p(3, false, 5), p(5, true, 1)],
    };
    expect(presetRows(inv).map((r) => r.preset.num)).toEqual([5, 2, 3, 4, 1, 6]);
  });
});

describe("presetClasses", () => {
  const restricted = (slot: GearPiece["slot"], uid: string, cls: string | null): GearPiece => ({ ...piece(slot, uid, null), classLimit: cls });
  const gear = [
    restricted("weapon", "wMage", "CCT_MAGE"), restricted("weapon", "wFree", null),
    restricted("accessory", "acRanger", "CCT_RANGER"), restricted("accessory", "acFree", null),
    restricted("helmet", "hX", null),
  ];
  const CLASS: Record<string, string> = { A: "CCT_ATTACKER", B: "CCT_PRIEST", C: "CCT_DEFENDER" };
  const classOf = (uid: string) => CLASS[uid] ?? null;
  const rowOf = (uids: string[], wearerUids: string[] = []): PresetRow => ({
    ...presetRows({ gear, characters: [], presets: [preset(1, wire(uids[0] ?? "0", uids[1] ?? "0", uids[2] ?? "0", "0", "0", "0", "0", "0"))] })[0]!,
    wearerUids,
  });
  const none = { referenceUid: null, associatedUids: [] };

  it("a class-restricted weapon makes the preset that class's, whoever wears it", () => {
    expect(presetClasses(rowOf(["wMage", "acFree", "hX"]), { referenceUid: "A", associatedUids: [] }, classOf)).toEqual(["CCT_MAGE"]);
  });
  it("a class-restricted accessory too", () => {
    expect(presetClasses(rowOf(["wFree", "acRanger"]), none, classOf)).toEqual(["CCT_RANGER"]);
  });
  it("two pieces restricted to two classes keep both", () => {
    expect(presetClasses(rowOf(["wMage", "acRanger"]), none, classOf)).toEqual(["CCT_MAGE", "CCT_RANGER"]);
  });
  it("no restricted piece: the reference hero, else the wearers, else the associated heroes", () => {
    const row = rowOf(["wFree", "acFree", "hX"], ["B"]);
    expect(presetClasses(row, { referenceUid: "A", associatedUids: ["C"] }, classOf)).toEqual(["CCT_ATTACKER"]);
    expect(presetClasses(row, { referenceUid: null, associatedUids: ["C"] }, classOf)).toEqual(["CCT_PRIEST"]);
    expect(presetClasses(rowOf(["wFree"]), { referenceUid: null, associatedUids: ["C", "A"] }, classOf)).toEqual(["CCT_DEFENDER", "CCT_ATTACKER"]);
  });
  it("nothing to tell: unknown", () => {
    expect(presetClasses(rowOf(["wFree"]), none, classOf)).toEqual([]);
    expect(presetClasses(rowOf([]), { referenceUid: "Z", associatedUids: [] }, classOf)).toEqual([]);
  });
});

describe("filterPresets", () => {
  const card = (num: number, classes: string[], empty = false) => ({ row: { preset: preset(num, []), empty } as PresetRow, classes });
  // Game order: 1 (mage), 2 (unknown), 3 (striker), 4 (empty, healer by its reference), 5 (mage + ranger).
  const CARDS = [card(1, ["CCT_MAGE"]), card(2, []), card(3, ["CCT_ATTACKER"]), card(4, ["CCT_PRIEST"], true), card(5, ["CCT_MAGE", "CCT_RANGER"])];
  const nums = (cards: ReturnType<typeof card>[]) => cards.map((c) => c.row.preset.num);

  it("no filter: everything, in the game's order (the only order shown)", () => {
    expect(nums(filterPresets(CARDS, new Set()))).toEqual([1, 2, 3, 4, 5]);
  });
  it("a filter keeps the cards with one of the classes, never an empty or unknown one, in the game's order", () => {
    expect(nums(filterPresets(CARDS, new Set(["CCT_MAGE"])))).toEqual([1, 5]);
    expect(nums(filterPresets(CARDS, new Set(["CCT_PRIEST", "CCT_RANGER"])))).toEqual([5]);
    expect(nums(filterPresets(CARDS, new Set(["CCT_MAGE", "CCT_ATTACKER"])))).toEqual([1, 3, 5]);
  });
});

const sc = (baseValue: number): StatScaling => ({
  baseValue, evoValue: 0, awakValue: 0, awakPct: 0, transcendPct: 0, codexPct: 0, buffPct: 0, buffValue: 0,
});
const SCALING: ScalingMap = { atk: sc(1200), def: sc(600), hp: sc(6000), eff: sc(100), res: sc(100) };
const BASELINE: FinalStatsBaseline = { spd: 100, chc: 5, chd: 50, pen: 0, dmgInc: 0, dmgRed: 0 };
const PRIORITY = { atk: 1 };

function base(uid: string, priority: Record<string, number> | null = PRIORITY): HeroBase {
  return { uid, baseline: BASELINE, scaling: SCALING, dmgStat: "atk", noCrit: false, skillFactor: 1, turnFactor: 1, priority };
}

function ctxWith(heroes: HeroBase[], savedBuilds: PresetEvalContext["savedBuilds"] = {}): PresetEvalContext {
  return { inventory: INVENTORY, game: null, heroes: new Map(heroes.map((h) => [h.uid, h])), savedBuilds };
}

const compose = (uids: string[]) => computeFinalStats(BASELINE, SCALING, GEAR.filter((g) => uids.includes(g.uid)), null);
const preset1 = () => presetRows(INVENTORY).find((r) => r.preset.num === 1)!.presentPieces;

describe("evaluatePresetFor", () => {
  it("composes the preset's pieces with the hero's OWN EE — not the preset's", () => {
    const ctx = ctxWith([base("B")]);
    const r = evaluatePresetFor("B", preset1(), ctx)!;
    expect(r.finalStats).toEqual(compose(["w1", "ac1", "h1", "a1", "g1", "b1", "t1", "eeB"]));
    // B's own gear has w2 (+500) instead of w1 (+300): the preset costs 200 ATK.
    const current = compose(GEAR.filter((g) => g.equippedBy === "B").map((g) => g.uid));
    expect(current.atk - r.finalStats.atk).toBe(200);
    expect(r.score).toBe(computeScore(r.finalStats, PRIORITY));
    expect(r.ratings.dmg).toBeGreaterThan(0);
  });

  it("loss is 0 when the preset IS the hero's best known outfit (current gear)", () => {
    const ctx = ctxWith([base("A")]);
    const r = evaluatePresetFor("A", preset1(), ctx)!;
    const best = bestKnownFor("A", ctx)!;
    expect(best.source).toBe("current");
    expect(presetLoss(r.score, best.score)).toBe(0);
  });

  it("no priority → no score, no loss", () => {
    const ctx = ctxWith([base("B", null)]);
    const r = evaluatePresetFor("B", preset1(), ctx)!;
    expect(r.score).toBeNull();
    expect(presetLoss(r.score, bestKnownFor("B", ctx)!.score)).toBeNull();
    expect(effectivePriority({ atk: 0 })).toBeNull();
  });

  it("presetLoss: 1 − preset / best, null when best isn't positive", () => {
    expect(presetLoss(77, 100)).toBeCloseTo(0.23);
    expect(presetLoss(50, 0)).toBeNull();
  });

  it("a hero without a composed base is not evaluated", () => {
    expect(evaluatePresetFor("B", preset1(), ctxWith([]))).toBeNull();
  });

  it("the CP of the outfit, its EE and Talisman included, when the hero's constant terms are known (sevih 16/12)", () => {
    const terms = { showUIStar: 6, starPlus: 2, skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, fused: false };
    const ctx = ctxWith([{ ...base("B"), cp: terms }]);
    const r = evaluatePresetFor("B", preset1(), ctx)!;
    const ee = GEAR.find((g) => g.uid === "eeB")!;
    const t1 = GEAR.find((g) => g.uid === "t1")!;
    expect(r.cp).toBe(calcBattlePower({ ...terms, stats: r.finalStats, ee, ooparts: t1 }));
    expect(r.cp).toBeGreaterThan(0);
    expect(evaluatePresetFor("B", preset1(), ctxWith([base("B")]))!.cp).toBeNull();
  });

  it("R-160: the gear index reads the very same stats as the inventory scan", () => {
    const ctx = ctxWith([base("A"), base("B")]);
    const indexed = withGearIndex(ctx);
    expect(withGearIndex(indexed)).toBe(indexed);
    for (const heroUid of ["A", "B"]) {
      expect(evaluatePresetFor(heroUid, preset1(), indexed)).toEqual(evaluatePresetFor(heroUid, preset1(), ctx));
      for (const uids of [["w2", "ac1", "h1"], ["w1", "eeX", "t2"], ["w2", "", "999"]]) {
        expect(evaluateBuildFor(heroUid, { pieceUids: uids }, indexed)).toEqual(evaluateBuildFor(heroUid, { pieceUids: uids }, ctx));
      }
    }
  });
});

describe("pickInRealRolls (Skadi, 16/12)", () => {
  const solved = (uids: string[], dmg: number): SolveBuild => ({
    pieceUids: [...uids, ...Array(8 - uids.length).fill("")], gemAllocation: { talisman: [], ee: [] },
    finalStats: {} as SolveBuild["finalStats"], ratings: { dmg } as SolveBuild["ratings"], score: 0, cp: 0, upg: 0,
  });
  it("Damage: the best outfit in real rolls, not the solver's best (its projected ratings)", () => {
    const ctx = ctxWith([base("A")]);
    // The solver ranks w1 (+300 ATK) first on its own ratings; in real rolls w2 (+500) deals more.
    const projectedBest = solved(["w1", "ac1", "h1", "a1", "g1", "b1", "t1"], 999_999);
    const realBest = solved(["w2", "ac1", "h1", "a1", "g1", "b1", "t1"], 1);
    const real = (b: SolveBuild) => evaluateBuildFor("A", b, ctx)!.ratings.dmg;
    expect(real(realBest)).toBeGreaterThan(real(projectedBest));
    expect(pickInRealRolls([projectedBest, realBest], "A", "dmg", {}, ctx)).toBe(realBest);
    expect(pickInRealRolls([realBest, projectedBest], "A", "dmg", {}, ctx)).toBe(realBest);
  });
});

describe("bestKnownFor", () => {
  // Stored stats deliberately wrong (ATK ×10): a saved build is recomposed from
  // its pieces as captured, never read from `finalStats` (projected by the solve).
  const saved = (id: string, createdAt: number, pieceUids: string[], ee: number[] = []): SavedBuild => {
    const stats = compose(pieceUids);
    return {
      id, name: id, heroUid: "B", mode: "score", createdAt,
      build: { pieceUids, gemAllocation: { talisman: [], ee }, finalStats: { ...stats, atk: stats.atk * 10 }, ratings: {} as SavedBuild["build"]["ratings"], score: 12345, cp: null, upg: 0 },
      reforge: { reforgeMode: "disable", priority: { hp: 3 } },
    };
  };

  it("takes the most recent saved build over the current gear, recomposed from its pieces", () => {
    const ctx = ctxWith([base("B")], { B: [saved("old", 1, ["w2", "eeB"]), saved("new", 2, ["w1", "eeB"])] });
    const best = bestKnownFor("B", ctx)!;
    expect(best.source).toBe("saved");
    expect(best.finalStats).toEqual(compose(["w1", "eeB"]));
  });

  it("re-scores the saved build with the CURRENT priority, not the saved one", () => {
    const ctx = ctxWith([base("B")], { B: [saved("new", 2, ["w1", "eeB"])] });
    const best = bestKnownFor("B", ctx)!;
    expect(best.score).toBe(computeScore(compose(["w1", "eeB"]), PRIORITY));
    expect(best.score).not.toBe(12345);
  });

  it("puts the gems the saved build allocated on its EE", () => {
    const options = { 9001: { st: "ST_ATK", ap: "OAT_ADD", v: 40 } };
    const game = { options, sets: {} } as unknown as GameData;
    const ctx = { ...ctxWith([base("B")], { B: [saved("new", 2, ["w1", "eeB"], [9001, 9001, 0])] }), game };
    const gem = resolveStat(9001, 1, game.options)!;
    const withGems = GEAR.filter((g) => g.uid === "w1" || g.uid === "eeB")
      .map((g) => (g.uid === "eeB" ? { ...g, subs: [{ ...gem, source: "option" }, { ...gem, source: "option" }] as RolledStat[] } : g));
    const best = bestKnownFor("B", ctx)!;
    expect(best.source).toBe("saved");
    expect(best.finalStats).toEqual(computeFinalStats(BASELINE, SCALING, withGems, game));
    expect(best.finalStats.atk).toBeGreaterThan(compose(["w1", "eeB"]).atk);
  });

  it("a saved build with a piece no longer in the inventory falls back to the current gear", () => {
    const best = bestKnownFor("B", ctxWith([base("B")], { B: [saved("new", 2, ["w1", "eeB"])] }))!;
    expect(best.source).toBe("saved");
    const gone = saved("gone", 3, ["w1", "eeB"]);
    gone.build.pieceUids = ["w1", "sold", "eeB"];
    const fallback = bestKnownFor("B", ctxWith([base("B")], { B: [saved("new", 2, ["w1", "eeB"]), gone] }))!;
    expect(fallback.source).toBe("current");
    expect(fallback.finalStats).toEqual(compose(GEAR.filter((g) => g.equippedBy === "B").map((g) => g.uid)));
  });

  it("falls back to the current gear without a saved build", () => {
    const best = bestKnownFor("B", ctxWith([base("B")]))!;
    expect(best.source).toBe("current");
    expect(best.finalStats).toEqual(compose(GEAR.filter((g) => g.equippedBy === "B").map((g) => g.uid)));
  });
});

describe("gs.presetHeroes store", () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    } as Storage;
  });

  it("round-trips through localStorage", () => {
    const map = addPresetAssociated(setPresetReference({}, 1, "A"), 1, "B");
    persistPresetHeroes(map);
    expect(JSON.parse(store.get(PRESET_HEROES_KEY)!)).toEqual({ 1: { referenceUid: "A", associatedUids: ["B"] } });
    expect(loadPresetHeroes()).toEqual(map);
  });

  it("a uid that left the roster is ignored on read", () => {
    const map = { 1: { referenceUid: "gone", associatedUids: ["B", "gone2"] } };
    expect(presetHeroesFor(map, 1, new Set(["A", "B"]))).toEqual({ referenceUid: null, associatedUids: ["B"] });
    expect(presetHeroesFor(map, 7, new Set(["A"]))).toEqual({ referenceUid: null, associatedUids: [] });
  });

  it("one role per hero: the reference leaves the associated list, no duplicate", () => {
    let map = addPresetAssociated({}, 1, "A");
    map = addPresetAssociated(map, 1, "A");
    expect(map[1]!.associatedUids).toEqual(["A"]);
    map = setPresetReference(map, 1, "A");
    expect(map[1]).toEqual({ referenceUid: "A", associatedUids: [] });
    expect(addPresetAssociated(map, 1, "A")).toBe(map);
    map = removePresetAssociated(addPresetAssociated(map, 1, "B"), 1, "B");
    expect(map[1]!.associatedUids).toEqual([]);
  });

  it("garbage in storage reads as empty", () => {
    store.set(PRESET_HEROES_KEY, "{not json");
    expect(loadPresetHeroes()).toEqual({});
  });
});

describe("presetGearClass / unwearablePieces (sevih 16/12)", () => {
  const rowOf = (pieces: Array<[string, string | null]>) => ({ presentPieces: pieces.map(([slot, classLimit], i) => ({ uid: `u${i}`, slot, classLimit })) }) as unknown as PresetRow;
  it("the class of its restricted weapon and accessory; none without one, or when they disagree", () => {
    expect(presetGearClass(rowOf([["weapon", "CCT_ATTACKER"], ["accessory", "CCT_ATTACKER"], ["helmet", null]]))).toBe("CCT_ATTACKER");
    expect(presetGearClass(rowOf([["weapon", null], ["accessory", "CCT_MAGE"]]))).toBe("CCT_MAGE");
    expect(presetGearClass(rowOf([["weapon", null], ["accessory", null]]))).toBeNull();
    expect(presetGearClass(rowOf([["weapon", "CCT_ATTACKER"], ["accessory", "CCT_MAGE"]]))).toBeNull();
    // A Chaos module's class doesn't count.
    expect(presetGearClass(rowOf([["chaosModule", "CCT_MAGE"]]))).toBeNull();
  });
  it("the restricted pieces a class can't wear; none for an unknown class", () => {
    const r = rowOf([["weapon", "CCT_ATTACKER"], ["accessory", null]]);
    expect(unwearablePieces(r, "CCT_MAGE")).toEqual([{ slot: "weapon", classLimit: "CCT_ATTACKER" }]);
    expect(unwearablePieces(r, "CCT_ATTACKER")).toEqual([]);
    expect(unwearablePieces(r, null)).toEqual([]);
  });
});
