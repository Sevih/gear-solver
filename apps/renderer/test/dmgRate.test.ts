/// <reference types="node" />
// The damage a hero draws from a second stat (sevih, 20/12): each buff adds
// min(stat × ratio, 1000) ‰ to the damage rate, beside DMG Boost, never to ATK.
// The kit's (`kitDmgSec`) and the worn EE's (`eeDmgSec`). Values set by hand from
// the game's rule; Tamamo-no-Mae: 500 EFF × 1.2 = 600 ‰ = +60 %.
import { describe, expect, it } from "vitest";
import type { CharacterDef, GameData, GearPiece, Inventory } from "@gear-solver/core";
import { dmgRatesOf } from "../src/lib/dmgRate.js";
import { dmgTickGains } from "../src/lib/dmgValue.js";
import { heroBases } from "../src/lib/presets/evaluate.js";
import { precomputeContext } from "../src/lib/solver/engine.js";
import { computeCheapRatings } from "../src/lib/solver/ratings.js";
import { FILTERS, GAME, INV, SKILLS } from "./abfInventory.js";

const sheet = { atk: 1000, def: 500, hp: 8000, spd: 100, critRate: 0, critDmg: 200, eff: 500, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };

describe("the bonus in the ratings", () => {
  it("adds to the damage rate: normal, with DMG Boost, on a crit", () => {
    const eff = [{ stat: "eff" as const, ratio: 1.2 }];
    expect(computeCheapRatings(sheet, "atk", eff).dmg).toBeCloseTo(1600);
    expect(computeCheapRatings({ ...sheet, dmgUp: 20 }, "atk", eff).dmg).toBeCloseTo(1800);
    // 200 % CHD: the crit's rate is 2, the bonus adds 0.6 to it — not × 1.6.
    expect(computeCheapRatings({ ...sheet, critRate: 100 }, "atk", eff).dmg).toBeCloseTo(2600);
    expect(computeCheapRatings(sheet, "atk", eff).mcd).toBeCloseTo(2600);
    expect(computeCheapRatings(sheet, "atk", eff, true).mcd).toBeCloseTo(1600);
    // Whatever the main stat is, the same +60 %.
    expect(computeCheapRatings(sheet, "def", eff).dmg).toBeCloseTo(800);
  });

  it("+100 % at most per buff, each on its own", () => {
    const dmg = (eff: number, ...ratios: number[]) => computeCheapRatings({ ...sheet, eff }, "atk", ratios.map((ratio) => ({ stat: "eff" as const, ratio }))).dmg;
    expect(dmg(800, 1.2)).toBeCloseTo(1960);
    expect(dmg(834, 1.2)).toBe(2000);
    expect(dmg(2000, 1.2)).toBe(2000);
    expect(dmg(500, 1.2, 1.2)).toBeCloseTo(2200); // two buffs of 60 %, neither capped
    expect(dmg(2000, 1.2, 1.2)).toBe(3000);
  });

  it("CHC counts in ‰, the other stats as the sheet shows them", () => {
    // Regina: 100 % CHC × 0.5 = 500 ‰; past 100 % nothing more.
    const chc = [{ stat: "crc" as const, ratio: 0.5 }];
    const at = (critRate: number) => computeCheapRatings({ ...sheet, critDmg: 100, critRate }, "atk", chc).dmg;
    expect(at(60)).toBeCloseTo(1300);
    expect(at(100)).toBeCloseTo(1500);
    expect(at(130)).toBeCloseTo(1500);
    expect(computeCheapRatings(sheet, "atk", [{ stat: "hp", ratio: 0.03 }]).dmg).toBeCloseTo(1240);
    expect(computeCheapRatings(sheet, "atk", [{ stat: "spd", ratio: 2.5 }]).dmg).toBeCloseTo(1250);
  });

  it("limited to some skills: the best hit and the average turn apart", () => {
    const r = computeCheapRatings(sheet, "atk", [{ stat: "eff", ratio: 1.2, hit: 0, turn: 0.5 }], false, 2, 1.5);
    expect(r.dmg).toBeCloseTo(2000);
    expect(r.dmgs).toBeCloseTo(1000 * 1.3 * 1.5 * 100);
  });

  it("the « Damage / +1% » panel: one more EFF is worth nothing past the cap", () => {
    const gain = (eff: number) => dmgTickGains({ ...sheet, eff }, "atk", [{ stat: "eff", ratio: 1.2 }], [{ key: "eff", label: "EFF", field: "eff", delta: 1 }])[0]!.gainPct;
    expect(gain(500)).toBeCloseTo((0.0012 / 1.6) * 100);
    expect(gain(900)).toBe(0);
  });
});

describe("dmgRatesOf", () => {
  const EFF = { stat: "eff" as const, ratio: 1.2 };
  const SPD = { stat: "spd" as const, ratio: 1.5 };
  const ee = (enhanceLevel: number) => ({ enhanceLevel });
  it("the EE's count only worn, at its enhancement", () => {
    expect(dmgRatesOf({ eeDmgSec: [{ ...EFF, levelThreshold: 1 }] }, 6, null)).toBeUndefined();
    expect(dmgRatesOf({ eeDmgSec: [{ ...EFF, levelThreshold: 1 }] }, 6, ee(0))).toEqual([EFF]);
    expect(dmgRatesOf({ eeDmgSec: [{ ...EFF, levelThreshold: 10 }] }, 6, ee(9))).toBeUndefined();
    expect(dmgRatesOf({ kitDmgSec: [SPD], eeDmgSec: [{ ...EFF, levelThreshold: 10 }] }, 6, ee(10))).toEqual([SPD, EFF]);
  });

  it("an older cache: `dmgSec`, never beside `kitDmgSec`", () => {
    expect(dmgRatesOf({ dmgSec: [SPD] }, 6, null)).toEqual([SPD]);
    expect(dmgRatesOf({ dmgSec: [SPD], kitDmgSec: [{ ...SPD, skills: ["S2"] }], bestSkill: { slot: "S1", factor: 1000 } }, 6, null)).toBeUndefined();
  });

  it("the stars a buff needs; two buffs on one stat stay two", () => {
    const nella = { kitDmgSec: [{ ...EFF, minStars: 4 }, { ...EFF, minStars: 6 }] };
    expect([3, 4, 5, 6, 9].map((stars) => dmgRatesOf(nella, stars, null)?.length ?? 0)).toEqual([0, 1, 1, 2, 2]);
  });

  it("the skills a buff applies to, on the best skill and on the rotation", () => {
    const of = (skills: ("S1" | "S2" | "S3" | "burst")[], def: Partial<CharacterDef>) => dmgRatesOf({ kitDmgSec: [{ ...SPD, skills }], ...def }, 6, null);
    const rotation = { factorPerTurn: 1000, cycle: 4, uses: { S1: 3, S2: 0, S3: 1 } };
    const S3 = { slot: "S3" as const, factor: 2000 };
    expect(of(["S1"], { bestSkill: S3, rotation })).toEqual([{ ...SPD, hit: 0, turn: 0.75 }]);
    expect(of(["S3"], { bestSkill: S3, rotation })).toEqual([{ ...SPD, hit: 1, turn: 0.25 }]);
    // The skills' own factors weigh the casts: 3 × 500 against 1 × 2500.
    expect(of(["S1"], { bestSkill: S3, rotation: { ...rotation, factors: { S1: 500, S2: 0, S3: 2500 } } })).toEqual([{ ...SPD, hit: 0, turn: 0.375 }]);
    // A burst state isn't its base skill; bursts are out of the rotation.
    expect(of(["S3"], { bestSkill: { ...S3, burst: 2 } })).toBeUndefined();
    expect(of(["burst"], { bestSkill: { ...S3, burst: 2 }, rotation })).toEqual([{ ...SPD, hit: 1, turn: 0 }]);
    expect(of(["S2"], { bestSkill: S3, rotation })).toBeUndefined();
    // No rotation: the per-turn ratings use the best skill too.
    expect(of(["S3"], { bestSkill: S3 })).toEqual([{ ...SPD, hit: 1, turn: 1 }]);
  });

  it("real kits (outerpedia's tables, 1.11.802)", () => {
    const rotation = (S1: number, S2: number, S3: number, u1: number, u2: number, u3: number) =>
      ({ factorPerTurn: 1, cycle: 1, uses: { S1: u1, S2: u2, S3: u3 }, factors: { S1, S2, S3 } });
    // Yuri: an S1 bonus, the best hit is the S2.
    expect(dmgRatesOf({ kitDmgSec: [{ stat: "hp", ratio: 0.015, skills: ["S1"] }], bestSkill: { slot: "S2", factor: 1840 }, rotation: rotation(1420, 1840, 0, 2, 1, 0) }, 6, null))
      .toEqual([{ stat: "hp", ratio: 0.015, hit: 0, turn: 2840 / 4680 }]);
    // Idith: neither the best hit nor the rotation has the S1.
    expect(dmgRatesOf({ kitDmgSec: [{ stat: "def", ratio: 0.14, skills: ["S1", "burst"] }], bestSkill: { slot: "S3", factor: 2430 }, rotation: rotation(0, 1900, 2430, 0, 2, 1) }, 6, null))
      .toBeUndefined();
    // Cindy: her kit's bonus everywhere, her EE's (S3 and bursts) nowhere.
    expect(dmgRatesOf({
      kitDmgSec: [{ stat: "spd", ratio: 1, skills: ["S1", "burst"] }], eeDmgSec: [{ stat: "spd", ratio: 1.5, levelThreshold: 10, skills: ["S3", "burst"] }],
      bestSkill: { slot: "S1", factor: 1560 }, rotation: rotation(1560, 0, 0, 1, 0, 0),
    }, 6, ee(10))).toEqual([{ stat: "spd", ratio: 1, hit: 1, turn: 1 }]);
    // Edelweiss: the best hit is a burst of the S1.
    expect(dmgRatesOf({ kitDmgSec: [{ stat: "hp", ratio: 0.03, skills: ["S1", "S3", "burst"] }], bestSkill: { slot: "S1", burst: 3, factor: 1874 }, rotation: rotation(1450, 0, 0, 1, 0, 0) }, 6, null))
      .toEqual([{ stat: "hp", ratio: 0.03, hit: 1, turn: 1 }]);
  });
});

describe("read where the hero is", () => {
  const charId = String(INV.characters[0]!.charId);
  const game = { ...GAME, characters: { ...GAME.characters, [charId]: { ...GAME.characters[charId]!, kitDmgSec: undefined, dmgSec: undefined, eeDmgSec: [{ stat: "eff", ratio: 1.2, levelThreshold: 1 }] } } } as GameData;
  const withEe = { ...INV, gear: [...INV.gear, { ...INV.gear[0]!, uid: "EE", slot: "exclusive", main: [], subs: [], enhanceLevel: 0, equippedBy: "H" } as GearPiece] } as Inventory;
  const solve = (inventory: Inventory, emptySlots: string[] = []) => precomputeContext({
    type: "solve", solveId: 1, mode: "score", heroUid: "H", game, inventory, userGeasLevels: null, userCodexLevel: null, heroPriority: {},
    userSkills: SKILLS, topK: 5, chunkIndex: 0, chunkCount: 1, filters: { ...FILTERS, options: { ...FILTERS.options, emptySlots } },
  } as Parameters<typeof precomputeContext>[0]).dmgSec;

  it("the solver: with the EE worn, not without one nor with its slot left empty", () => {
    expect(solve(withEe)).toEqual([{ stat: "eff", ratio: 1.2 }]);
    expect(solve(INV)).toBeUndefined();
    expect(solve(withEe, ["exclusive"])).toBeUndefined();
  });

  it("the presets: the hero's own EE", () => {
    const of = (inventory: Inventory) => heroBases(inventory, game, null, null, () => null).get("H")!.dmgSec;
    expect(of(withEe)).toEqual([{ stat: "eff", ratio: 1.2 }]);
    expect(of(INV)).toBeUndefined();
  });
});
