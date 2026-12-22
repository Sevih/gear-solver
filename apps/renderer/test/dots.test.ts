/** The damage over time a hero's attacks leave (`lib/dots.ts`). The ticks of
 *  Gnosis Beth are the ones read in game on 24/08/2026. */
import { describe, expect, it } from "vitest";
import type { CharacterDef, DotBoost, SkillDot } from "@gear-solver/core";
import { dotKitOf, dotTermsOf } from "../src/lib/dots.js";
import { launchBuffsOf, launchOf, statesOf } from "../src/lib/launchBonus.js";
import { computeCheapRatings } from "../src/lib/solver/ratings.js";
import { ratedDef, type DamageTarget } from "../src/lib/solver/target.js";
import type { FinalStats } from "../src/lib/composeBuild.js";

const sheet = { atk: 1000, def: 500, hp: 8000, spd: 100, critRate: 0, critDmg: 150, eff: 207, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 } as FinalStats;
const bleed = (o: Partial<SkillDot> = {}): SkillDot => ({ id: "b", type: "BT_DOT_BLEED", stat: "atk", rate: 725, turns: 2, chance: 1000, ...o });
const burn = (o: Partial<SkillDot> = {}): SkillDot => ({ id: "f", type: "BT_DOT_BURN", stat: "atk", rate: 500, turns: 2, chance: 1000, ignoresDef: true, ...o });
const S1 = { bestSkill: { slot: "S1", factor: 1600 }, rotation: { factorPerTurn: 1600, cycle: 1, uses: { S1: 1, S2: 0, S3: 0 }, factors: { S1: 1600, S2: 0, S3: 0 } } } as const;
type Def = Partial<Pick<CharacterDef, "dots" | "dotBoost" | "bestSkill" | "rotation" | "element">>;
const boss = (o: Partial<DamageTarget> = {}): DamageTarget => ({
  mode: "world-boss", def: 2000, rate: 0, critDmg: 0, critRate: 0, final: 1, ultHit: 0, ultTurn: 0, kit: {}, element: "CET_FIRE", broken: false, on: {}, affinity: {}, ...o,
});

/** What the DoTs add to the best hit, in damage on the reference enemy without PEN. */
function added(def: Def, s: FinalStats = sheet, o: { stars?: number; ee?: number | null; fusion?: number; target?: DamageTarget } = {}): { dmg: number; dmgs: number } {
  const d = { ...S1, element: "CET_LIGHT", ...def } as unknown as CharacterDef;
  const ee = o.ee == null ? null : { enhanceLevel: o.ee };
  const at = (x: CharacterDef) => computeCheapRatings(s, "atk", undefined, false, x.bestSkill!.factor / 1000, x.rotation!.factorPerTurn / 1000, o.target,
    launchOf(launchBuffsOf(x, o.stars ?? 9, ee, o.fusion), x, o.target));
  const withDots = at(d), without = at({ ...d, dots: undefined } as unknown as CharacterDef);
  // The ratings' scale: a hit on 2000 DEF is worth 1, not 1/3.
  return { dmg: (withDots.dmg - without.dmg) / 3, dmgs: (withDots.dmgs - without.dmgs) / 3 / s.spd };
}

describe("DoTs in the damage ratings", () => {
  const eternal = (id: string, target?: SkillDot["target"]): SkillDot => ({ id, type: "BT_DOT_2000092", stat: "eff", rate: 7000, turns: 2, chance: 1000, ignoresDef: true, ...(target ? { target } : {}) });
  const BETH = {
    dots: { S1: [eternal("2000092_1_1"), eternal("2000092_1_2", { alone: true })] },
    dotBoost: [
      { id: "t", value: 500, types: ["BT_DOT_2000092"], from: "transcend", minStars: 4 },
      { id: "e", value: 500, types: ["BT_DOT_2000092"], from: "ee", levelThreshold: 1, target: { boss: true } },
    ] as DotBoost[],
  };

  it("a cast counts every tick of every DoT: Gnosis Beth's, as read in game", () => {
    expect(added(BETH, sheet, { ee: 0 }).dmg).toBeCloseTo(4 * 2898);
    expect(added(BETH, { ...sheet, eff: 190 }, { ee: null }).dmg).toBeCloseTo(4 * 1995);
    expect(added(BETH, sheet, { stars: 3 }).dmg).toBeCloseTo(4 * 1449);
    // Not alone: the second one isn't put on.
    expect(added(BETH, sheet, { ee: 0, target: boss({ enemies: 3 }) }).dmg).toBeCloseTo(2 * 2898);
  });

  it("DEF, PEN and the boss's reduction bear on a Bleed, not on a Burn; crit and DMG+ on neither", () => {
    const strong = { ...sheet, critRate: 100, critDmg: 300, dmgUp: 80 };
    for (const s of [sheet, strong]) {
      expect(added({ dots: { S1: [bleed()] } }, s).dmg).toBeCloseTo(1450 / 3);
      expect(added({ dots: { S1: [burn()] } }, s).dmg).toBeCloseTo(1000);
    }
    const pen = { ...sheet, pen: 50 }, t = boss({ dmgRed: 0.4, rate: -0.4 });
    expect(added({ dots: { S1: [bleed()] } }, pen).dmg).toBeCloseTo(1450 / 2);
    expect(added({ dots: { S1: [burn()] } }, pen).dmg).toBeCloseTo(1000);
    expect(added({ dots: { S1: [bleed()] } }, sheet, { target: t }).dmg).toBeCloseTo((1450 / 3) * 0.6);
    expect(added({ dots: { S1: [burn()] } }, sheet, { target: t }).dmg).toBeCloseTo(1000);
    // The game takes off 90 % at most; the element's part isn't a tick's.
    expect(added({ dots: { S1: [bleed()] } }, sheet, { target: boss({ dmgRed: 2, rate: -2, final: 0.8 }) }).dmg).toBeCloseTo((1450 / 3) * 0.1);
  });

  it("the hit takes the best skill's, a turn what each cast leaves", () => {
    const def: Def = {
      dots: { S1: [burn()], S3: [burn({ turns: 3 })], B3: [burn({ turns: 9 })] },
      bestSkill: { slot: "S3", factor: 2800 }, rotation: { factorPerTurn: 2133, cycle: 3, uses: { S1: 2, S2: 0, S3: 1 } },
    };
    expect(added(def).dmg).toBeCloseTo(1500);
    expect(added(def).dmgs).toBeCloseTo((2 * 1000 + 1500) / 3);
    expect(added({ ...def, bestSkill: { slot: "S1", burst: 3, factor: 2800 } }).dmg).toBeCloseTo(4500);
    expect(added({ ...def, dots: { S2: [burn()] } })).toEqual({ dmg: 0, dmgs: 0 });
  });

  it("chance, stacks, immunity, advantage and the states the player ticks", () => {
    const one = (o: Partial<SkillDot>, x?: Parameters<typeof added>[2]) => added({ dots: { S1: [burn(o)] } }, sheet, x).dmg;
    expect(one({ chance: 700 })).toBeCloseTo(700);
    expect(one({ stacks: 2 })).toBeCloseTo(2000);
    expect(one({}, { target: boss({ immune: ["BT_DOT_BURN"] }) })).toBeCloseTo(0);
    expect(one({ when: "advantage" })).toBe(0);
    expect(added({ element: "CET_WATER", dots: { S1: [burn({ when: "advantage" })] } }, sheet, { target: boss() }).dmg).toBeCloseTo(1000);
    const state = { en: "Target has Shocked" };
    expect(one({ state })).toBe(0);
    expect(one({ state }, { target: boss({ on: { f: 1 } }) })).toBeCloseTo(1000);
    expect(statesOf(launchBuffsOf({ dots: { S1: [burn({ state })] } }, 9, null))).toEqual([{ text: state.en, ids: ["f"], pen: 0, dmg: 0, dot: true }]);
  });

  it("a pair split by the EE's level counts one of the two", () => {
    const pair = { dots: { S1: [burn({ id: "low", eeBelow: 10 }), burn({ id: "high", eeFrom: 10 })] } };
    for (const ee of [null, 0, 9, 10]) expect(added(pair, sheet, { ee }).dmg).toBeCloseTo(1000);
    const worn = { dots: { S1: [burn({ eeFrom: 1 })] } };
    expect(added(worn, sheet, { ee: null }).dmg).toBe(0);
    expect(added(worn, sheet, { ee: 0 }).dmg).toBeCloseTo(1000);
  });

  it("Curse, a DoT without an end and what newer data may say stay out", () => {
    for (const d of [burn({ stat: "targetHp" }), burn({ turns: -1 }), { ...burn(), odd: 1 }, burn({ target: { odd: true } as never }), burn({ when: "night" as never })]) {
      expect(dotKitOf({ dots: { S1: [d] } }, 9, null)).toBeUndefined();
    }
    const kit = dotKitOf({ dots: { S1: [burn()] }, dotBoost: [{ id: "x", value: 500, types: ["BT_DOT_BURN"], from: "kit", odd: 1 } as never] }, 9, null);
    expect(kit!.boosts).toEqual([]);
    expect(dotTermsOf(kit, S1)).toHaveLength(1);
    expect(launchOf(launchBuffsOf({}, 9, null), S1)).toBeUndefined();
  });

  it("a combat form brings its own, or none", () => {
    const def = { ...S1, dots: { S1: [burn()] }, form: { id: "x", ...S1 } } as unknown as CharacterDef;
    const form = { mode: "world-boss", boss: "b", form: true } as const;
    expect(ratedDef(def, form).dots).toBeUndefined();
    expect(ratedDef({ ...def, form: { ...def.form!, dots: { S1: [bleed()] } } }, form).dots!.S1![0]!.type).toBe("BT_DOT_BLEED");
  });

  it("a build with more Effectiveness can now beat one with more ATK", () => {
    const at = (s: FinalStats) => computeCheapRatings(s, "atk", undefined, false, 1.6, 1.6, null, launchOf(launchBuffsOf(BETH, 9, { enhanceLevel: 10 }), S1)).dmg;
    expect(at({ ...sheet, eff: 400 })).toBeGreaterThan(at({ ...sheet, atk: 1500 }));
  });
});
