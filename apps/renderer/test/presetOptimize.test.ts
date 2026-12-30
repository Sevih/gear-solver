/**
 * "Optimize preset →" — `presetOptimizePatch`: the outfit's weapon / accessory
 * / talisman effects required (talisman widened to its family), priority
 * substats merged from the outfit and the reco (cut to five), mains from the
 * reco, sets chosen (`setChoices`: the outfit's checked, the reco's offered);
 * and the status line `presetOptimizeNote`.
 * Synthetic equipment table: the ids only matter through `setId` / family.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { gameRulesOf, type GameData, type GearPiece, type RolledStat, type StatType } from "@gear-solver/core";
import { outfitSetPlan, pendingSetChoice, presetOptimizeNote, presetOptimizePatch, setPlanLabel, withSetChoices } from "../src/lib/presets/optimize.js";
import { talismanFamilyKeys, type StructuredCharacterReco } from "../src/lib/reco/translateReco.js";
import { poolAdmission } from "../src/lib/solver/poolAdmission.js";
import { buildSolveFilters, INITIAL_FILTERS, solverFiltersReducer } from "../src/lib/solver/builderFilters.js";

const EQUIPMENT = {
  "1": { slot: "weapon", name: "Blade", setId: "wEff" },
  "2": { slot: "accessory", name: "Amulet", setId: "aEff" },
  "3": { slot: "weapon", name: "Plain sword", setId: null },
  // One talisman family over three stars, and another one.
  "10": { slot: "ooparts", name: "Charm", setId: "t4" },
  "11": { slot: "ooparts", name: "Charm", setId: "t5" },
  "12": { slot: "ooparts", name: "Charm", setId: "t6" },
  "20": { slot: "ooparts", name: "Other", setId: "o6" },
} as unknown as GameData["equipment"];
const GAME = { equipment: EQUIPMENT } as unknown as GameData;
const FAMILY = talismanFamilyKeys(EQUIPMENT);

const sub = (stat: StatType): RolledStat => ({ stat, value: 1, percent: false, source: "option" } as RolledStat);

function piece(slot: GearPiece["slot"], itemId: number, subs: StatType[] = []): GearPiece {
  return {
    uid: `${slot}-${itemId}`, itemId, slot, setId: null, armorSetId: null,
    rarity: "unique", star: 6, name: slot, classLimit: null,
    breakthrough: 0, reforgeCount: 0, enhanceLevel: 10, singularityLevel: 0,
    ascended: false, locked: false, equippedBy: null, main: [], subs: subs.map(sub),
  } as GearPiece;
}

/** Weapon, accessory, 4 armor pieces, talisman (subs ignored) and EE (ignored). */
function outfit(armorSubs: StatType[][], extra: { weapon?: StatType[]; accessory?: StatType[] } = {}): GearPiece[] {
  const slots: GearPiece["slot"][] = ["helmet", "armor", "gloves", "boots"];
  return [
    piece("weapon", 1, extra.weapon),
    piece("accessory", 2, extra.accessory),
    ...armorSubs.map((subs, i) => piece(slots[i]!, 100 + i, subs)),
    piece("ooparts", 11, ["spd", "spd"]),
    piece("exclusive", 50, ["spd"]),
  ];
}

const reco = (builds: StructuredCharacterReco["builds"]): StructuredCharacterReco => ({ id: "1", builds });

describe("presetOptimizePatch — effects", () => {
  it("requires the weapon's and accessory's effects, and the talisman's whole family", () => {
    const { patch, notes } = presetOptimizePatch({ pieces: outfit([]), reco: null, game: GAME, talismanFamily: FAMILY });
    expect(patch.weaponEffectPicks).toEqual({ wEff: "required" });
    expect(patch.accessoryEffectPicks).toEqual({ aEff: "required" });
    expect(patch.talismanEffectPicks).toEqual({ t4: "required", t5: "required", t6: "required" });
    expect(notes.filter((n) => /effect filter/.test(n))).toEqual([]);
  });

  it("leaves a slot open, with a note, when its piece is missing or has no effect", () => {
    const pieces = [piece("weapon", 3), piece("ooparts", 20)];
    const { patch, notes } = presetOptimizePatch({ pieces, reco: null, game: GAME, talismanFamily: FAMILY });
    expect(patch.weaponEffectPicks).toEqual({});
    expect(patch.accessoryEffectPicks).toEqual({});
    expect(patch.talismanEffectPicks).toEqual({ o6: "required" });
    expect(notes).toContain("Weapon: no unique effect — no effect filter.");
    expect(notes).toContain("Accessory: not in the preset — no effect filter.");
  });
});

describe("presetOptimizePatch — priority substats", () => {
  it("without a reco, weighs each key by the pieces rolling it (4+ → 3, 3 → 2, 2 → 1), talisman and EE aside", () => {
    // critRate on 4 armor pieces + weapon = 5; atk / atkPct count once per piece;
    // spd only on the talisman and the EE → not counted.
    const pieces = outfit(
      [["critRate", "atk", "atkPct"], ["critRate", "atkPct"], ["critRate", "pen"], ["critRate", "pen", "hp"]],
      { weapon: ["critRate", "atk"] },
    );
    const { patch, build, notes } = presetOptimizePatch({ pieces, reco: null, game: GAME, talismanFamily: FAMILY });
    expect(patch.priority).toEqual({ critRate: 3, atk: 2, pen: 1 });
    expect(build).toBeNull();
    expect(notes).toContain("No outerpedia reco: substats from the preset only.");
    expect(presetOptimizePatch({ pieces, reco: null, recoFailed: true, game: GAME, talismanFamily: FAMILY }).notes).toContain("Outerpedia's reco couldn't be loaded: substats from the preset only.");
  });

  it("merges with the reco: max of both weights, then reco keys first, then piece count; cut at five", () => {
    const pieces = outfit(
      [["critRate", "hp", "def"], ["critRate", "hp", "def"], ["critRate", "hp", "def"], ["critRate", "def", "effRes"]],
      { weapon: ["effRes"] },
    );
    const r = reco({
      Burst: { SubstatPrio: [["critDmg"], ["atkPct", "spd"], ["hp"], ["pen"]] },
      Tank: { SubstatPrio: [["def"]] },
    });
    const { patch, build, notes } = presetOptimizePatch({ pieces, reco: r, game: GAME, talismanFamily: FAMILY });
    // Weight 3: critDmg (reco, first), critRate and def (4 pieces each).
    // Weight 2, all three in the reco: hp (reco 1, but 3 pieces → 2) wins on
    // the piece count, then atk; spd is the sixth → cut. pen and effRes weigh 1.
    expect(Object.keys(patch.priority)).toEqual(["critDmg", "critRate", "def", "hp", "atk"]);
    expect(patch.priority).toEqual({ critDmg: 3, critRate: 3, def: 3, hp: 2, atk: 2 });
    expect(Object.values(patch.priority).every((w) => w >= 1 && w <= 3)).toBe(true);
    expect(build).toBe("Burst");
    expect(notes.some((n) => n.includes('"Burst"') && n.includes("first of 2"))).toBe(true);
  });

  it("an empty outfit and no reco give no priority at all", () => {
    const { patch } = presetOptimizePatch({ pieces: [], reco: null, game: GAME, talismanFamily: FAMILY });
    expect(patch.priority).toEqual({});
  });
});

describe("presetOptimizePatch — mains and sets", () => {
  it("takes the weapon and accessory mains from the reco, its sets only offered", () => {
    const r = reco({
      Only: {
        Weapon: [{ name: "W", itemId: 1, effectIcon: null, mainStat: ["atkPct"] }],
        Amulet: [{ name: "A", itemId: 2, effectIcon: null, mainStat: ["pen", "critDmg"] }],
        Set: [[{ name: "S", setId: "set1", count: 4 }]],
      },
    });
    const { patch, notes } = presetOptimizePatch({ pieces: outfit([]), reco: r, game: GAME, talismanFamily: FAMILY });
    expect(patch.mainPicks).toEqual({ weapon: { atkPct: true }, accessory: { pen: true, critDmg: true } });
    expect(patch.setPlans).toEqual([]);
    expect(notes).toEqual([]);
  });

  it("the main each piece worn has is accepted beside the picks, so the preset finds its own outfit (Tank Hp, sevih 30/12)", () => {
    const r = reco({ Only: { Weapon: [{ name: "W", itemId: 1, effectIcon: null, mainStat: ["hpPct"] }], Amulet: [{ name: "A", itemId: 2, effectIcon: null, mainStat: ["hpPct"] }] } });
    const pieces = outfit([]).map((g) => ({ ...g, main: g.slot === "weapon" ? [sub("hpPct")] : g.slot === "accessory" ? [sub("spd")] : g.slot === "ooparts" ? [sub("defPct")] : [] }) as GearPiece);
    const { patch } = presetOptimizePatch({ pieces, reco: r, game: GAME, talismanFamily: FAMILY });
    expect(patch.mainPicks).toEqual({ weapon: { hpPct: true }, accessory: { hpPct: true } });
    // The hero's own Talisman pick too; a slot left open stays open.
    const start = { ...INITIAL_FILTERS, mainPicks: { talisman: { atkPct: true } } };
    const merged = solverFiltersReducer(start, { type: "mergePreset", patch });
    expect(merged.mainPicks).toEqual({ weapon: { hpPct: true }, accessory: { hpPct: true, spd: true }, talisman: { atkPct: true, defPct: true } });
    expect(solverFiltersReducer(INITIAL_FILTERS, { type: "mergePreset", patch: { ...patch, mainPicks: {} } }).mainPicks).toEqual(INITIAL_FILTERS.mainPicks);
    const game = { ...GAME, enhance: JSON.parse(readFileSync(new URL("../../../data/derived/enhance.json", import.meta.url), "utf8")) } as GameData;
    const { allow } = poolAdmission({ game, inventory: { gear: pieces, characters: [], presets: [] }, heroUid: "H", heroPriority: {}, filters: buildSolveFilters(merged) }, null, gameRulesOf(game));
    expect(pieces.filter((g) => g.slot !== "exclusive" && !allow(g, g.slot!))).toEqual([]);
  });

  it("has no main without a reco", () => {
    const { patch } = presetOptimizePatch({ pieces: outfit([]), reco: null, game: GAME, talismanFamily: FAMILY });
    expect(patch.mainPicks).toEqual({});
  });

  it("merged by the reducer, keeps bands and options and leaves the sets open without a set", () => {
    const start = {
      ...INITIAL_FILTERS,
      statFilters: { spd: { min: 150 } },
      setPlans: [[{ setId: "old", count: 4 }]],
      priority: { hp: 3 },
    };
    const { patch } = presetOptimizePatch({ pieces: outfit([["pen"], ["pen"]]), reco: null, game: GAME, talismanFamily: FAMILY });
    const next = solverFiltersReducer(start, { type: "mergePreset", patch });
    expect(next.statFilters).toEqual({ spd: { min: 150 } });
    expect(next.setPlans).toEqual([[]]);
    expect(next.priority).toEqual({ pen: 1 });
    expect(next.talismanEffectPicks).toEqual({ t4: "required", t5: "required", t6: "required" });
  });
});

describe("presetOptimizeNote", () => {
  it("the rule in a few words, the detail one line each: where the substats come from, with the reco or without", () => {
    const pieces = outfit([["pen"], ["pen"]]);
    const withReco = presetOptimizePatch({ pieces, reco: reco({ Burst: { SubstatPrio: [["critDmg"]] } }), game: GAME, talismanFamily: FAMILY });
    expect(presetOptimizeNote(withReco)).toEqual({
      rule: "same rules applied",
      details: [
        "Same weapon / accessory / talisman effects required.",
        '2 priority substats, from the preset + outerpedia\'s "Burst" reco.',
        "Sets open.",
      ],
    });
    const without = presetOptimizePatch({ pieces, reco: null, game: GAME, talismanFamily: FAMILY });
    expect(presetOptimizeNote(without).details).toEqual([
      "Same weapon / accessory / talisman effects required.",
      "1 priority substat, from the preset.",
      "Sets open.",
      "No outerpedia reco: substats from the preset only.",
    ]);
  });
});

/** The outfit with these armor set ids on helmet, armor, gloves, boots. */
function setOutfit(setIds: (string | null)[]): GearPiece[] {
  const pieces = outfit([[], [], [], []]);
  let i = 0;
  return pieces.map((p) => (["helmet", "armor", "gloves", "boots"].includes(p.slot ?? "") ? { ...p, armorSetId: setIds[i++] ?? null } : p));
}

const SETS = { a: { name: "Attack" }, s: { name: "Speed" }, c: { name: "Crit" } } as unknown as GameData["sets"];

describe("outfitSetPlan", () => {
  it("reads the 2pc / 4pc the outfit forms, most pieces first", () => {
    expect(outfitSetPlan(setOutfit(["a", "a", "a", "a"]))).toEqual([{ setId: "a", count: 4 }]);
    expect(outfitSetPlan(setOutfit(["s", "a", "s", "a"]))).toEqual([{ setId: "a", count: 2 }, { setId: "s", count: 2 }]);
    expect(outfitSetPlan(setOutfit(["a", "a", "a", "s"]))).toEqual([{ setId: "a", count: 2 }]);
  });

  // The game's sets (data/derived/sets.json): 8 Fortification, 19 Swiftness,
  // 20 Weakness and 21 Augmentation have a 2pc only, 15 Revenge and 16
  // Patience a 4pc only, 1 Attack both.
  const REAL_SETS = JSON.parse(readFileSync(new URL("../../../data/derived/sets.json", import.meta.url), "utf8")) as GameData["sets"];

  it("keeps to the tiers the game's set has (real sets)", () => {
    for (const id of ["8", "19", "20", "21"]) expect(outfitSetPlan(setOutfit([id, id, id, id]), REAL_SETS)).toEqual([{ setId: id, count: 2 }]);
    for (const id of ["15", "16"]) {
      expect(outfitSetPlan(setOutfit([id, id, id, id]), REAL_SETS)).toEqual([{ setId: id, count: 4 }]);
      expect(outfitSetPlan(setOutfit([id, id, id, "1"]), REAL_SETS)).toBeNull();
      expect(outfitSetPlan(setOutfit([id, id, "1", "1"]), REAL_SETS)).toEqual([{ setId: "1", count: 2 }]);
    }
    expect(outfitSetPlan(setOutfit(["1", "1", "1", "1"]), REAL_SETS)).toEqual([{ setId: "1", count: 4 }]);
    expect(outfitSetPlan(setOutfit(["19", "19", "1", "1"]), REAL_SETS)).toEqual([{ setId: "1", count: 2 }, { setId: "19", count: 2 }]);
  });

  it("checks a Swiftness outfit as its 2pc, offers nothing for 3 Revenge pieces", () => {
    const game = { ...GAME, sets: REAL_SETS } as GameData;
    expect(presetOptimizePatch({ pieces: setOutfit(["19", "19", "19", "19"]), reco: null, game, talismanFamily: FAMILY }).patch.setPlans)
      .toEqual([[{ setId: "19", count: 2 }]]);
    expect(presetOptimizePatch({ pieces: setOutfit(["15", "15", "15", null]), reco: null, game, talismanFamily: FAMILY }).setChoices).toEqual([]);
  });

  it("is null when no set reaches 2 pieces", () => {
    expect(outfitSetPlan(setOutfit(["a", "s", "c", null]))).toBeNull();
    expect(outfitSetPlan([])).toBeNull();
  });
});

describe("presetOptimizePatch — set choice", () => {
  const recoSets = (...plans: { setId: string; count: number }[][]) =>
    reco({ Main: { Set: plans.map((plan) => plan.map((c) => ({ name: c.setId, ...c }))) } });

  it("requires the outfit's sets by default and offers the reco's unchecked", () => {
    const { patch, setChoices } = presetOptimizePatch({
      pieces: setOutfit(["a", "a", "a", "a"]), reco: recoSets([{ setId: "s", count: 2 }, { setId: "c", count: 2 }]), game: GAME, talismanFamily: FAMILY,
    });
    expect(setChoices).toEqual([
      { plan: [{ setId: "a", count: 4 }], sources: ["preset"], checked: true },
      { plan: [{ setId: "s", count: 2 }, { setId: "c", count: 2 }], sources: ["reco"], checked: false },
    ]);
    expect(patch.setPlans).toEqual([[{ setId: "a", count: 4 }]]);
  });

  it("lists a plan the outfit and the reco share once, from both", () => {
    const { setChoices } = presetOptimizePatch({
      pieces: setOutfit(["s", "c", "s", "c"]), reco: recoSets([{ setId: "c", count: 2 }, { setId: "s", count: 2 }], [{ setId: "a", count: 4 }]), game: GAME, talismanFamily: FAMILY,
    });
    expect(setChoices.map((c) => [c.sources, c.checked])).toEqual([[["preset", "reco"], true], [["reco"], false]]);
  });

  it("has no choice without an outfit set or a reco set", () => {
    const { patch, setChoices } = presetOptimizePatch({ pieces: setOutfit(["a", "s", null, null]), reco: null, game: GAME, talismanFamily: FAMILY });
    expect(setChoices).toEqual([]);
    expect(patch.setPlans).toEqual([]);
  });

  it("withSetChoices: the checked plans, OR-ed, or none", () => {
    const r = presetOptimizePatch({ pieces: setOutfit(["a", "a", "a", "a"]), reco: recoSets([{ setId: "s", count: 4 }]), game: GAME, talismanFamily: FAMILY });
    expect(withSetChoices(r, [true, true]).patch.setPlans).toEqual([[{ setId: "a", count: 4 }], [{ setId: "s", count: 4 }]]);
    const none = withSetChoices(r, [false, false]);
    expect(none.patch.setPlans).toEqual([]);
    expect(none.setChoices.map((c) => c.checked)).toEqual([false, false]);
    expect(r.patch.setPlans).toEqual([[{ setId: "a", count: 4 }]]);
  });

  it("merged by the reducer, the checked sets become the Builder's plans", () => {
    const { patch } = presetOptimizePatch({ pieces: setOutfit(["a", "a", "a", "a"]), reco: null, game: GAME, talismanFamily: FAMILY });
    const next = solverFiltersReducer({ ...INITIAL_FILTERS, excludedSets: ["a", "c"] }, { type: "mergePreset", patch });
    expect(next.setPlans).toEqual([[{ setId: "a", count: 4 }]]);
    expect(next.excludedSets).toEqual(["c"]);
  });

  it("says the sets in the status line, by name", () => {
    const r = presetOptimizePatch({ pieces: setOutfit(["a", "a", "a", "a"]), reco: recoSets([{ setId: "s", count: 2 }, { setId: "c", count: 2 }]), game: GAME, talismanFamily: FAMILY });
    expect(presetOptimizeNote(withSetChoices(r, [true, true]), SETS).details).toContain("Sets: Attack 4pc or Speed 2pc + Crit 2pc.");
    expect(setPlanLabel([{ setId: "9", count: 2 }], undefined)).toBe("Set 9 2pc");
  });
});

describe("pendingSetChoice (R-126)", () => {
  it("shows the choice only for the hero and outfit it was made for", () => {
    const r = presetOptimizePatch({ pieces: setOutfit(["a", "a", "a", "a"]), reco: null, game: GAME, talismanFamily: FAMILY });
    const row = { num: 1 };
    const pending = { r, uid: "hero-1", row };
    expect(pendingSetChoice(pending, "hero-1", row)).toBe(r);
    // Another reference picked while the row is open.
    expect(pendingSetChoice(pending, "hero-2", row)).toBeNull();
    // Same preset, new snapshot: a new row object, the outfit may differ.
    expect(pendingSetChoice(pending, "hero-1", { num: 1 })).toBeNull();
    expect(pendingSetChoice(null, "hero-1", row)).toBeNull();
  });
});
