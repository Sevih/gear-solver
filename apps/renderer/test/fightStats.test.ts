/** What a fight adds to the sheet against a target: the affinity, the Astral
 *  Prisms of the mode, the Geas and Personal Gift damage. */
import { withDailyGift, type GameData, type GearPiece, type Inventory } from "@gear-solver/core";
import { describe, expect, it } from "vitest";
import { computeFinalStats, type ScalingMap } from "../src/lib/composeBuild.js";
import { computeCheapRatings } from "../src/lib/solver/ratings.js";
import { heroFightOf, inFight, resolveTarget, withTargetCounted, type DamageTarget, type HeroFight } from "../src/lib/solver/target.js";

const game = {
  trustCharacter: Array.from({ length: 101 }, (_, level) => level * 5),
  damageNodes: {
    geas: {
      "231": { values: [60, 120, 180, 240, 300], when: "boss" },
      "1": { values: [100, 500], when: "advantage", hero: { element: "CET_EARTH" } },
      "41": { values: [100, 500], when: "advantage", hero: { element: "CET_FIRE" } },
      "234": { values: [50], when: "break" },
      "121": { values: [120], hero: { class: "CCT_MAGE" } },
    },
    personalGift: { "1003": { values: [150, 300, 450, 600, 750], when: "advantage" } },
  },
  bossTargets: {
    modes: {
      "dimensional-singularity": {
        bosses: {
          "1": { element: "CET_WATER", tiers: { SSS: { def: 2000, dmgRed: 500 } }, passives: [] },
          "2": { element: "CET_FIRE", tiers: { SSS: { def: 2000, dmgRed: 500 } }, passives: [{ id: "BID_BREAK_1", effect: "dmg", value: 500, state: { en: "Boss broken" } }] },
        },
      },
    },
  },
} as unknown as GameData;

const earth = { cls: "CCT_DEFENDER", element: "CET_EARTH", trust: { stat: "def" as const, steps: [[20, 40], [40, 40], [60, 40]] as Array<[number, number]> } };
const at = (fight: HeroFight, boss = "1", on?: Record<string, number>): DamageTarget =>
  resolveTarget(game, { mode: "dimensional-singularity", boss, ...(on ? { on } : {}) }, { element: "CET_EARTH", cls: "CCT_DEFENDER", ...fight }, null)!;
const rateWith = (fight: HeroFight, boss?: string, on?: Record<string, number>) =>
  Math.round((at(fight, boss, on).rate - at({ affinity: {}, nodes: [] }, boss, on).rate) * 1000);

describe("heroFightOf", () => {
  const hero = { stars: 6, trustExp: 250, personalGift: { "1003": 2 } };
  it("adds the affinity levels reached", () => {
    expect(heroFightOf(game, hero, earth, {}).affinity).toEqual({ def: 80 });
    expect(heroFightOf(game, hero, { ...earth, trust: undefined }, {}).affinity).toEqual({});
  });
  it("reads the nodes of the hero's element at their level", () => {
    const fight = heroFightOf(game, hero, earth, { "231": 3, "1": 2, "41": 2, "121": 1 });
    expect(rateWith(fight)).toBe(180 + 500 + 300);
    expect(rateWith(fight, "2")).toBe(180);
  });
  it("takes the geas at their maximum when the levels are unknown, the gift never", () => {
    expect(rateWith(heroFightOf(game, { stars: 6, trustExp: 0 }, earth, null))).toBe(300 + 500);
  });
  it("counts a break node only on a broken boss", () => {
    const fight = heroFightOf(game, { stars: 6, trustExp: 0 }, earth, { "234": 1 });
    expect(rateWith(fight, "2")).toBe(0);
    expect(rateWith(fight, "2", { BID_BREAK_1: 1 })).toBe(50);
  });
  it("counts the Quirk Infusion of today's capture, or as said", () => {
    const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    const inv = { characters: [{ uid: "7" }, { uid: "8" }] } as unknown as Inventory;
    const giftOf = (time: string | undefined, uid = 0) =>
      heroFightOf(game, { ...withDailyGift(inv, [7], time).characters[uid]!, trustExp: 0 }, { ...earth, giftInfusion: 400 }, {}).infusion;
    expect([giftOf(day(0)), giftOf(day(1)), giftOf(undefined), giftOf(day(0), 1)].map((g) => g?.today)).toEqual([true, false, false, false]);
    const rate = (time: string, gift?: boolean) => Math.round(resolveTarget(game, { mode: "dimensional-singularity", boss: "1", ...(gift === undefined ? {} : { gift }) },
      { element: "CET_EARTH", affinity: {}, nodes: [], infusion: giftOf(time)! }, null)!.rate * 1000);
    expect([rate(day(0)), rate(day(1)), rate(day(0), false), rate(day(1), true)]).toEqual([-100, -500, -500, -100]);
    expect(heroFightOf(game, { stars: 6, trustExp: 0 }, earth, {}).infusion).toBeUndefined();
  });
  it("counts nothing without the table", () => {
    expect(heroFightOf({ ...game, damageNodes: undefined }, hero, earth, null).nodes).toEqual([]);
  });
});

const flat = (baseValue: number, buffPct = 0) => ({ baseValue, evoValue: 0, awakValue: 0, awakPct: 0, transcendPct: 0, codexPct: 0, buffPct, buffValue: 0 });
const scaling = { atk: flat(1000), def: flat(1000, 45), hp: flat(10000), eff: flat(0), res: flat(0) } as unknown as ScalingMap;
const base = {
  atk: 1000, def: 1450, hp: 10000, spd: 100, chc: 0, chd: 150, pen: 0, dmgInc: 0, dmgRed: 0, eff: 0, res: 0, effRate: 0, resRate: 0, atkPct: 0, defPct: 0, hpPct: 0,
};
const prism = (stat: string, value: number, content = "BT_STAT_SINGULARITY") => ({ itemId: 1, element: "CET_FIRE", level: 1, content, stat, value, percent: stat !== "spd" });
const piece = (...prisms: unknown[]) => ({ uid: "1", slot: "chaosReactor", main: [], subs: [], prisms }) as unknown as GearPiece;

describe("the fight's stats", () => {
  const target = at({ affinity: { def: 200 }, nodes: [] });
  it("are the sheet's, with the affinity under every buff rate", () => {
    const s = computeFinalStats(base, inFight(scaling, target), [], game);
    expect(s.def).toBe(1450);
    expect(s.fight).toMatchObject({ atk: 1000, def: 1450 + 290, hp: 10000 });
  });
  it("add the prisms of the mode alone, and leave the sheet", () => {
    const worn = withTargetCounted(piece(prism("atkPct", 7.5), prism("spd", 3), prism("dmgUp", 15), prism("defPct", 5, "BT_STAT_CHAOS_LIFT")), target);
    const s = computeFinalStats(base, inFight(scaling, target), [worn], game);
    expect(s.atk).toBe(1000);
    expect(s.spd).toBe(100);
    expect(s.dmgUp).toBe(0);
    expect(s.fight).toMatchObject({ atk: 1075, def: 1740, spd: 103 });
    expect(s.vsDmg).toBe(15);
  });
  it("are absent without a target, and drive the damage with one", () => {
    expect(computeFinalStats(base, scaling, [piece(prism("atkPct", 7.5))], game).fight).toBeUndefined();
    const s = computeFinalStats(base, inFight(scaling, target), [withTargetCounted(piece(prism("atkPct", 7.5)), target)], game);
    const dmg = (x: typeof s) => computeCheapRatings(x, "atk", undefined, false, 1, 1, target).dmg;
    expect(dmg(s) / dmg({ ...s, fight: undefined })).toBeCloseTo(1.075, 9);
  });
  it("does not count a prism twice on a piece counted twice", () => {
    const once = withTargetCounted(piece(prism("atkPct", 7.5)), target);
    expect(withTargetCounted(once, target)).toBe(once);
  });
});
