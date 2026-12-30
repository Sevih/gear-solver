// The gems the in-game presets hold (`presetGemHolds.ts`; sevih, 30/12): a preset
// takes gems anywhere but those a better-ranked one holds, and one copy is
// promised once.
import { describe, expect, it } from "vitest";
import type { GearPiece, Inventory, Preset } from "@gear-solver/core";
import { gemsLeftTo, gemSourcesFor, heldGemIds, heldGemsAgainst, presetGemHolds, settlePresetGems, type PresetGemInput } from "../src/lib/presets/presetGemHolds.js";
import { heldByBuild } from "../src/lib/presets/reoptimize.js";
import { buildGemPool } from "../src/lib/solver/gems.js";
import { presetFiltersKey } from "../src/lib/storage/presetFilters.js";
import type { SolveBuild } from "../src/lib/solver/types.js";

const g = (uid: string, slot: "ooparts" | "exclusive", gemSlots: number[], equippedBy: string | null = null): GearPiece => ({ uid, slot, gemSlots, equippedBy } as GearPiece);
const preset = (num: number, itemUids: string[]): Preset => ({ num, name: `P${num}`, itemUids, favorite: false, presetType: 0, sortOrder: 0 });
// P1 of A (Talisman t1), P2 of B (t2), P3 of C (t3); Z is in no preset.
const gear = [
  g("t1", "ooparts", [1, 1], "Z"), g("eeA", "exclusive", [2, 0], "A"), g("t2", "ooparts", [3, 3], "B"), g("eeB", "exclusive", [4, 4], "B"),
  g("t3", "ooparts", [5, 5], "C"), g("eeC", "exclusive", [6, 6], "C"), g("tz", "ooparts", [7, 7], "Y"), g("eeZ", "exclusive", [8, 8], "Z"), g("free", "ooparts", [9, 9]),
];
const presets = [preset(1, ["t1"]), preset(2, ["t2"]), preset(3, ["t3"])];
const rank = { 1: 1, 2: 2, 3: 3 };
const inventory = { gear, presets, characters: [], looseGems: { 10: 2 } } as unknown as Inventory;
const input = (o: Partial<PresetGemInput> = {}): PresetGemInput => ({ inventory, rank, presetHeroes: {}, references: new Map([[1, "A"], [2, "B"], [3, "C"]]), kept: {}, ...o });
const key = (n: number, hero: string) => presetFiltersKey(presets[n - 1]!, hero);
const uidsOf = (o: Partial<PresetGemInput>, target: number | null) => heldGemsAgainst(presetGemHolds(input(o)), rank, target).map((h) => [h.uid, h.gems]);

describe("what a preset holds", () => {
  it("its Talisman and its reference hero's EE, from the presets below only", () => {
    expect(uidsOf({}, 1)).toEqual([]);
    expect(uidsOf({}, 2)).toEqual([["t1", [1, 1]], ["eeA", [2, 0]]]);
    expect(uidsOf({}, 3)).toEqual([["t1", [1, 1]], ["eeA", [2, 0]], ["t2", [3, 3]], ["eeB", [4, 4]]]);
  });

  it("the gems the app keeps count in place of the socketed ones, a socket at 0 for what sits there", () => {
    expect(uidsOf({ kept: { [key(1, "A")]: { talisman: { uid: "t1", gems: [10, 0] } } } }, 2)).toEqual([["t1", [10, 1]], ["eeA", [2, 0]]]);
  });

  it("applied on another Talisman, not saved in the game yet: that one, and what is left on the old", () => {
    expect(uidsOf({ kept: { [key(1, "A")]: { talisman: { uid: "free", gems: [1, 10] } } } }, 2)).toEqual([["free", [1, 10]], ["t1", [1]], ["eeA", [2, 0]]]);
  });

  it("an associated hero's EE at the preset's rank; on two presets, the better-ranked one's", () => {
    const presetHeroes = { 1: { referenceUid: "A", associatedUids: ["C"] } };
    expect(uidsOf({ presetHeroes }, 2).map(([uid]) => uid)).toEqual(["t1", "eeA", "eeC"]);
    expect(uidsOf({ presetHeroes }, 3).map(([uid]) => uid)).toEqual(["t1", "eeA", "eeC", "t2", "eeB"]);
  });

  it("a hero in no preset holds nothing: their gems, the bag and the presets below are on offer", () => {
    const pool = buildGemPool(inventory, {
      heroUid: "B", equippedScope: "all", heroPriority: {}, excludedHeroes: new Set(["Y"]), reservedPieceUids: new Set(["free"]),
      reservedIds: heldGemIds(heldGemsAgainst(presetGemHolds(input()), rank, 2), gear),
    });
    // Not Y's (excluded), nor the « Never use » piece's.
    expect([...pool.keys()].sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 8, 10]);
  });

  it("a gem the plan takes off a held Talisman is free; one of a piece left out isn't counted twice", () => {
    const held = heldGemsAgainst(presetGemHolds(input({ kept: { [key(1, "A")]: { talisman: { uid: "t1", gems: [10, 9] } } } })), rank, 2);
    expect(heldGemIds(held, gear)).toEqual([10, 9, 2]);
    expect(heldGemIds(held, [g("t1", "ooparts", [10, 1])], () => true)).toEqual([9, 2]);
  });
});

describe("in the pass", () => {
  const build = { pieceUids: ["eeC", "t3"], gemAllocation: { talisman: [10, 10], ee: [3, 0] } } as unknown as SolveBuild;
  it("a preset decided holds first, whatever its rank: the outfit applied, or its own gems", () => {
    const holds = presetGemHolds(input());
    expect(heldByBuild(3, build, inventory)).toEqual([{ preset: 3, uid: "t3", gems: [10, 10] }, { preset: 3, uid: "eeC", gems: [3, 6] }]);
    expect(heldGemsAgainst(holds, rank, 1, new Map([[3, heldByBuild(3, build, inventory)]])).map((h) => [h.uid, h.gems])).toEqual([["t3", [10, 10]], ["eeC", [3, 6]]]);
    expect(heldGemsAgainst(holds, rank, 1, new Map([[3, null]])).map((h) => h.uid)).toEqual(["t3", "eeC"]);
  });

  it("a preset is read with the gems it still has", () => {
    const holds = presetGemHolds(input());
    const held = heldGemsAgainst(holds, rank, 2, new Map([[3, heldByBuild(3, build, inventory)]]));
    // One of its two 3 went to P3; nothing to say of its EE.
    expect(gemsLeftTo(2, { talisman: gear[2]!, ee: gear[3]! }, holds, held, inventory)).toEqual({ talisman: [3, 0] });
    expect(gemsLeftTo(2, { talisman: gear[2]!, ee: gear[3]! }, holds, heldGemsAgainst(holds, rank, 2), inventory)).toBeNull();
  });
});

describe("settlePresetGems", () => {
  it("a copy promised twice stays with the better-ranked preset; the other socket goes to 0", () => {
    const kept = { [key(2, "B")]: { talisman: { uid: "t2", gems: [10, 10] } }, [key(1, "A")]: { talisman: { uid: "t1", gems: [10, 1] } } };
    expect(settlePresetGems(input({ kept }))).toEqual({ [key(1, "A")]: kept[key(1, "A")], [key(2, "B")]: { talisman: { uid: "t2", gems: [10, 0] } } });
  });

  it("nor a gem a better-ranked preset has in its sockets; unchanged when all are there, or the bag unknown", () => {
    const over = { [key(3, "C")]: { ee: { uid: "eeC", gems: [4, 6] } } };
    expect(settlePresetGems(input({ kept: over }))).toEqual({ [key(3, "C")]: { ee: { uid: "eeC", gems: [0, 6] } } });
    const fine = { [key(3, "C")]: { ee: { uid: "eeC", gems: [8, 9] } } };
    expect(settlePresetGems(input({ kept: fine }))).toBe(fine);
    expect(settlePresetGems(input({ kept: over, inventory: { ...inventory, looseGems: undefined } }))).toBe(over);
  });

  it("the old Talisman of an applied outfit gives its gems", () => {
    const kept = { [key(1, "A")]: { talisman: { uid: "free", gems: [9, 9] } }, [key(2, "B")]: { talisman: { uid: "t2", gems: [1, 1] } } };
    expect(settlePresetGems(input({ kept }))).toBe(kept);
  });
});

it("gemSourcesFor: free, its own, the heroes in no preset, the presets below from the last, those above with what they keep", () => {
  const out = gemSourcesFor(2, "B", inventory, presetGemHolds(input({ kept: { [key(1, "A")]: { talisman: { uid: "t1", gems: [10, 1] } } } })), rank, new Set(["eeZ"]));
  expect(out.map((s) => s.uid)).toEqual(["free", "t2", "eeB", "tz", "eeC", "t3", "t1", "eeA"]);
  // « Don't take from… »: neither the Talisman nor the EE of Y, C and Z; the hero's own all the same.
  expect(gemSourcesFor(2, "B", inventory, presetGemHolds(input()), rank, new Set(), new Set(["Y", "C", "Z", "B"])).map((s) => s.uid)).toEqual(["free", "t2", "eeB", "eeA"]);
  expect(out.filter((s) => s.keeps.length).map((s) => [s.uid, s.keeps])).toEqual([["t1", [10, 1]], ["eeA", [2]]]);
});

describe("the EE gems kept for the associated heroes (sevih, 30/12)", () => {
  const heroes = { 1: { referenceUid: "A", associatedUids: ["C", "A", "Z"] } };
  const kept = (gems: number[], uid = "eeZ") => ({ [key(1, "A")]: { ee: { uid: "eeA", gems: [10, 0] }, associated: { Z: { uid, gems } } } });
  const of = (k: PresetGemInput["kept"]) => presetGemHolds(input({ presetHeroes: heroes, kept: k })).filter((h) => h.preset === 1).map((h) => [h.uid, h.gems, h.plan?.heroUid]);

  it("held after the reference's, in the order of the associated; another EE since: as socketed", () => {
    expect(of(kept([10, 0]))).toEqual([["t1", [1, 1], undefined], ["eeA", [10, 0], undefined], ["eeC", [6, 6], undefined], ["eeZ", [10, 8], "Z"]]);
    expect(of(kept([10, 10], "old")).at(-1)).toEqual(["eeZ", [8, 8], undefined]);
  });

  it("no copy promised twice: the reference first, then the associated", () => {
    const k = kept([10, 10]);
    // Two in the bag: the reference takes one, one is left for Z.
    expect(settlePresetGems(input({ presetHeroes: heroes, kept: k }))[key(1, "A")]).toEqual({ ee: { uid: "eeA", gems: [10, 0] }, associated: { Z: { uid: "eeZ", gems: [10, 0] } } });
    // No longer associated: read last, never dropped.
    expect(settlePresetGems(input({ kept: k }))[key(1, "A")]!.associated).toEqual({ Z: { uid: "eeZ", gems: [10, 0] } });
    const fine = kept([10, 0]);
    expect(settlePresetGems(input({ presetHeroes: heroes, kept: fine }))).toBe(fine);
  });
});
