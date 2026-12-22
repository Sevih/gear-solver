/// <reference types="node" />
// The PEN and damage a hero's attacks carry on their own (`kitPen`, `eePen`,
// `kitDmg`, `eeDmg`): which buffs count, how they add up, and what they make of the damage ratings. Kits as
// outerpedia's tables have them, expected values worked out by hand.
import { describe, expect, it } from "vitest";
import type { CharacterDef, GameData, GearPiece, Inventory, LaunchBonus } from "@gear-solver/core";
import { countKeys, countsOf, launchOf, launchBuffsOf, MOST_COUNT, selfBuffRate, statesOf } from "../src/lib/launchBonus.js";
import { computeFinalStats } from "../src/lib/composeBuild.js";
import { heroBases } from "../src/lib/presets/evaluate.js";
import { scoredContext } from "../src/lib/presets/reoptimize.js";
import { gemDmgGains, precomputeContext } from "../src/lib/solver/engine.js";
import { computeCheapRatings } from "../src/lib/solver/ratings.js";
import { againstBoss, heroFightOf, inFight, resolveTarget, withCount, withStates, withTargetCounted, type DamageTarget } from "../src/lib/solver/target.js";
import { FILTERS, GAME, INV, SKILLS } from "./abfInventory.js";

const sheet = { atk: 1000, def: 500, hp: 8000, spd: 100, critRate: 0, critDmg: 200, eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
const boss = (element: string) => ({ mode: "dimensional-singularity" as const, element, def: 3000, final: 1, rate: 0, critDmg: 0, critRate: 0, ultHit: 0, ultTurn: 0, broken: false, on: {}, affinity: {}, kit: {} }) satisfies DamageTarget;
const S = (slot: "S1" | "S2" | "S3", burst?: 1 | 2 | 3) => ({ slot, factor: 1000, ...(burst ? { burst } : {}) });
const penOnly = (pen: LaunchBonus[]) => ({ pen, dmg: [], advantage: [] });
const hitOf = (pens: LaunchBonus[], bestSkill: CharacterDef["bestSkill"], target?: DamageTarget | null, element = "CET_FIRE") =>
  launchOf(penOnly(pens), { element, cls: "CCT_ATTACKER", bestSkill }, target)?.pen ?? 0;

describe("launchBuffsOf: the buffs the hero has", () => {
  it("by stars, and by the EE worn", () => {
    const kitPen = [{ id: "t", value: 300, minStars: 6 }, { id: "k", value: 100 }];
    expect([5, 6, 9].map((stars) => launchBuffsOf({ kitPen }, stars, null).pen.length)).toEqual([1, 2, 2]);
    // Aer: one line from +0, one at +10.
    const eePen = [{ id: "a", value: 200, levelThreshold: 1 }, { id: "b", value: 200, levelThreshold: 10 }];
    expect([null, { enhanceLevel: 0 }, { enhanceLevel: 9 }, { enhanceLevel: 10 }].map((ee) => launchBuffsOf({ eePen }, 6, ee).pen.length)).toEqual([0, 1, 1, 2]);
    // Core Fusion Snow: against a boss, from fusion 5; level unknown, the top one.
    const kitDmg = [{ id: "f", value: 500, minFusion: 5, target: { boss: true } }];
    expect([4, 5, 0].map((fusion) => launchBuffsOf({ kitDmg }, 9, null, fusion).dmg.length)).toEqual([0, 1, 1]);
    // The forced advantage of Core Fusion Epsilon, same rule.
    expect([4, 5].map((fusion) => launchBuffsOf({ advantage: [{ id: "a", minFusion: 5 }] }, 9, null, fusion).advantage.length)).toEqual([0, 1]);
    expect(launchBuffsOf({}, 9, { enhanceLevel: 10 })).toEqual({ pen: [], dmg: [], advantage: [] });
  });
});

describe("launchOf: what they bring", () => {
  it("one buff counts once, two buffs add up, two Increased Penetration don't", () => {
    expect(hitOf([{ id: "a", value: 300 }, { id: "a", value: 500 }], S("S1"))).toBe(50);
    expect(hitOf([{ id: "a", value: 300 }, { id: "b", value: 500 }], S("S1"))).toBe(80);
    expect(hitOf([{ id: "a", value: 300, shared: true }, { id: "b", value: 200, shared: true }], S("S1"))).toBe(30);
    // Stella's third burst: her own 30 % and an Increased Penetration of 30 %.
    expect(hitOf([{ id: "u", value: 300, skills: ["B3"] }, { id: "v", value: 300, skills: ["B3"], shared: true }], S("S2", 3))).toBe(60);
  });

  it("on the attacks it names: a burst isn't its base skill", () => {
    const b3: LaunchBonus[] = [{ id: "u", value: 300, skills: ["B3"] }];
    expect([S("S2", 3), S("S2", 2), S("S2")].map((s) => hitOf(b3, s))).toEqual([30, 0, 0]);
    expect(hitOf([{ id: "s", value: 300, skills: ["S2"] }], S("S2", 3))).toBe(0);
    // No best skill in the data: only what every attack has.
    expect(hitOf(b3, undefined)).toBe(0);
    expect(hitOf([{ id: "all", value: 300 }], undefined)).toBe(30);
  });

  it("the enemy it asks for, with a target and against the reference enemy", () => {
    const fire = boss("CET_FIRE"), earth = boss("CET_EARTH");
    const of = (target: LaunchBonus["target"]) => [undefined, fire, earth].map((t) => hitOf([{ id: "x", value: 300, target }], S("S1"), t));
    expect(of({ boss: true })).toEqual([30, 30, 30]);
    expect(of({ boss: false })).toEqual([0, 0, 0]);
    expect(of({ element: "CET_FIRE" })).toEqual([0, 30, 0]);
    expect(of({ weak: true })).toEqual([0, 0, 30]); // Fire has the advantage on Earth
    expect(of({ singularity: true })).toEqual([0, 30, 30]);
    expect(of({ class: "CCT_PRIEST" })).toEqual([0, 0, 0]);
    // What the player would have to tell isn't counted.
    expect(hitOf([{ id: "x", value: 300, state: { en: "Target is alone" } }], S("S1"), fire)).toBe(0);
  });

  it("a turn: each skill of the rotation with its own", () => {
    const rotation = { factorPerTurn: 1000, cycle: 4, uses: { S1: 3, S2: 0, S3: 1 }, factors: { S1: 500, S2: 0, S3: 2500 } };
    const pens: LaunchBonus[] = [{ id: "s", value: 500, skills: ["S3"] }, { id: "b", value: 300, skills: ["B1", "B2", "B3"] }];
    expect(launchOf(penOnly(pens), { element: null, cls: null, bestSkill: S("S1", 3), rotation }))
      .toEqual({ pen: 30, dmg: 0, mult: 1, turn: [{ share: 0.375, pen: 0, dmg: 0, mult: 1 }, { share: 0.625, pen: 50, dmg: 0, mult: 1 }] });
    // No rotation: the per-turn ratings use the best skill too.
    expect(launchOf(penOnly(pens), { element: null, cls: null, bestSkill: S("S3") })).toEqual({ pen: 50, dmg: 0, mult: 1, turn: [{ share: 1, pen: 50, dmg: 0, mult: 1 }] });
    // Nothing on either hit: nothing at all.
    expect(launchOf(penOnly([pens[1]!]), { element: null, cls: null, bestSkill: S("S3"), rotation })).toBeUndefined();
  });
});

describe("in the ratings", () => {
  const pen = { pen: 50, dmg: 0, mult: 1, turn: [{ share: 0.5, pen: 0, dmg: 0, mult: 1 }, { share: 0.5, pen: 100, dmg: 0, mult: 1 }] };

  it("adds to the sheet's PEN, 100 % at most", () => {
    const r = computeCheapRatings(sheet, "atk", undefined, false, 1, 1, null, pen);
    expect(r.dmg).toBeCloseTo(1500); // 3000 / (2000 × 0.5 + 1000)
    expect(r.mcd).toBeCloseTo(3000);
    expect(r.dmgh).toBeCloseTo(8000 * 1.5);
    expect(computeCheapRatings({ ...sheet, pen: 50 }, "atk", undefined, false, 1, 1, null, pen).dmg).toBeCloseTo(3000);
    expect(computeCheapRatings({ ...sheet, pen: 80 }, "atk", undefined, false, 1, 1, null, pen).dmg).toBeCloseTo(3000);
    // The sheet's own ratings don't move.
    const bare = computeCheapRatings(sheet, "atk", undefined);
    expect([r.ehp, r.hps]).toEqual([bare.ehp, bare.hps]);
  });

  it("a turn is the mean of its hits, not a hit at the mean PEN", () => {
    // (×1 + ×3) / 2 = ×2, where 50 % PEN would give ×1.5.
    const r = computeCheapRatings(sheet, "atk", undefined, false, 1, 1, null, pen);
    expect(r.dmgs).toBeCloseTo(1000 * 2 * 100);
    expect(r.mcds).toBeCloseTo(2000 * 2 * 100);
  });

  it("against a target, on the boss's DEF", () => {
    const at = (p?: typeof pen) => computeCheapRatings(sheet, "atk", undefined, false, 1, 1, boss("CET_FIRE"), p);
    expect(at(pen).dmg / at().dmg).toBeCloseTo(4000 / 2500);
    expect(at(pen).dmgs / at().dmgs).toBeCloseTo((1 + 4) / 2);
  });
});

describe("damage of their own", () => {
  // Saeran: +50 % against a boss from his transcendence, +30 % and +50 % on his bursts.
  const buffs = launchBuffsOf({ kitDmg: [
    { id: "t", value: 500, minStars: 8, target: { boss: true } }, { id: "u1", value: 300, skills: ["B1"] }, { id: "u2", value: 500, skills: ["B2", "B3"] },
  ] }, 9, null);
  const of = (slot: "S1" | "S3", burst?: 1 | 2 | 3) => launchOf(buffs, { element: "CET_DARK", cls: "CCT_RANGER", bestSkill: S(slot, burst) })?.dmg;

  it("adds up, by attack", () => {
    expect([of("S1"), of("S3"), of("S1", 1), of("S1", 2)]).toEqual([0.5, 0.5, 0.8, 1]);
  });

  it("goes to the rate beside DMG+, not on top of it", () => {
    const up = { pen: 0, dmg: 0.5, mult: 1, turn: [{ share: 0.5, pen: 0, dmg: 0, mult: 1 }, { share: 0.5, pen: 0, dmg: 1, mult: 1 }] };
    const s = { ...sheet, dmgUp: 100 };
    for (const t of [null, boss("CET_FIRE")]) {
      const at = (l?: typeof up) => computeCheapRatings(s, "atk", undefined, false, 1, 1, t, l);
      expect(at(up).dmg / at().dmg).toBeCloseTo(2.5 / 2);
      expect(at(up).mcd / at().mcd).toBeCloseTo(3.5 / 3);
      expect(at(up).dmgs / at().dmgs).toBeCloseTo((2 + 3) / 2 / 2);
      expect(at(up).mcds / at().mcds).toBeCloseTo((3 + 4) / 2 / 3);
    }
  });

  it("on a broken boss only when it is said to be", () => {
    const b = { advantage: [], pen: [], dmg: [{ id: "b", value: 500, target: { broken: true } }] };
    const at = (t?: DamageTarget) => launchOf(b, { element: null, cls: null, bestSkill: S("S1") }, t)?.dmg ?? 0;
    expect([at(), at(boss("CET_FIRE")), at({ ...boss("CET_FIRE"), broken: true })]).toEqual([0, 0, 0.5]);
  });
});

describe("a condition that isn't met, or isn't known", () => {
  const hit = (entry: object) => launchOf(launchBuffsOf({ kitDmg: [{ id: "d", value: 500, ...entry }] } as never, 9, { enhanceLevel: 10 }), { element: "CET_FIRE", cls: null, bestSkill: S("S3") }, boss("CET_WATER"))?.dmg ?? 0;
  it("an Irregular monster is never the target", () => {
    expect(hit({})).toBe(0.5);
    expect(hit({ target: { boss: true } })).toBe(0.5);
    expect(hit({ target: { irregular: true } })).toBe(0);
  });
  it("a key newer than the app leaves the buff out, kit and EE", () => {
    expect(hit({ target: { invented: true } })).toBe(0);
    expect(hit({ target: { boss: true, invented: true } })).toBe(0);
    expect(hit({ invented: 3 })).toBe(0);
    const of = (b: object) => { const l = launchBuffsOf({ eePen: [{ id: "e", value: 1, levelThreshold: 1, ...b }], eeAdvantage: [{ id: "a", levelThreshold: 1, ...b }] } as never, 9, { enhanceLevel: 10 }); return [l.pen.length, l.advantage.length]; };
    expect(of({})).toEqual([1, 1]);
    expect(of({ invented: 1 })).toEqual([0, 0]);
  });
});

describe("states of the fight, and the element advantage", () => {
  it("a malus lowers the damage, alone or beside a bonus", () => {
    const of = (dmg: LaunchBonus[]) => launchOf({ pen: [], dmg, advantage: [] }, { element: "CET_FIRE", cls: null, bestSkill: S("S3") }, boss("CET_WATER"));
    const bad = { id: "m", value: -500 };
    expect(of([bad])).toMatchObject({ dmg: -0.5 });
    expect(of([bad, { id: "b", value: 300 }])!.dmg).toBeCloseTo(-0.2);
    expect(computeCheapRatings(sheet, "atk", undefined, false, 1, 1, boss("CET_WATER"), of([bad])).dmg)
      .toBeCloseTo(0.5 * computeCheapRatings(sheet, "atk", undefined, false, 1, 1, boss("CET_WATER")).dmg);
  });

  const rush = { en: "Self has Rush" };
  const skadi = launchBuffsOf({
    kitPen: [{ id: "p", value: 300, state: rush }], kitDmg: [{ id: "d", value: 1000, skills: ["S3"], state: rush }, { id: "i", value: 900, state: { en: "x" }, target: { irregular: true } }],
    advantage: [{ id: "a" }],
  }, 9, null);
  const of = (t: DamageTarget | null, slot: "S1" | "S3" = "S3", buffs = skadi) => launchOf(buffs, { element: "CET_FIRE", cls: "CCT_ATTACKER", bestSkill: S(slot) }, t);

  it("a state counts when the target says it is met", () => {
    const water = boss("CET_WATER");
    expect(of(null)).toBeUndefined();
    expect(of(water)).toBeUndefined();
    expect(of({ ...water, on: { p: 1, d: 1 } })).toMatchObject({ pen: 30, dmg: 1 });
    expect(of({ ...water, on: { p: 1, d: 1 } }, "S1")).toMatchObject({ pen: 30, dmg: 0 });
    expect(statesOf(skadi)).toEqual([{ text: "Self has Rush", ids: ["p", "d"], pen: 300, dmg: 1000 }]);
  });

  it("an attack that always has the advantage gains its multiplier, its nodes and the « weak » buffs", () => {
    const game = { bossTargets: { modes: { "dimensional-singularity": { bosses: {
      w: { element: "CET_WATER", tiers: { SSS: { def: 2000, dmgRed: 0, offElement: 700 } } }, e: { element: "CET_EARTH", tiers: { SSS: { def: 2000, dmgRed: 0, offElement: 700 } } },
    } } } } } as unknown as GameData;
    const at = (b: string) => resolveTarget(game, { mode: "dimensional-singularity", boss: b }, { element: "CET_FIRE", cls: null, affinity: {}, nodes: [{ value: 500, when: "advantage" }] })!;
    const weak = { pen: [], dmg: [{ id: "w", value: 200, target: { weak: true } }], advantage: [{ id: "a", skills: ["S1" as const] }] };
    expect(at("w")).toMatchObject({ rate: 0 });
    expect(of(at("w"), "S1", weak)!.dmg).toBeCloseTo(0.7);
    expect(of(at("w"), "S3", weak)).toBeUndefined();
    // Their element already has it: nothing twice.
    expect(of(at("e"), "S1", weak)).toMatchObject({ dmg: 0.2, mult: 1 });
    const dmg = (b: string) => computeCheapRatings(sheet, "atk", undefined, false, 1, 1, at(b), of(at(b), "S1", weak)).dmg;
    expect(dmg("w")).toBeCloseTo(dmg("e"));
  });

  it("a state the hero always has from a tier on: counted once, no box (Dahlia at 9★)", () => {
    const state = { en: "Self has Hubris's Dominion" };
    const dahlia = { kitDmg: [{ id: "h", value: 300, state }, { id: "h", value: 300, minStars: 9 }] };
    const water = boss("CET_WATER");
    const at = (stars: number, on: Record<string, number> = {}) => of({ ...water, on }, "S1", launchBuffsOf(dahlia, stars, null))?.dmg ?? 0;
    expect([at(6), at(6, { h: 1 }), at(9), at(9, { h: 1 })]).toEqual([0, 0.3, 0.3, 0.3]);
    expect(statesOf(launchBuffsOf(dahlia, 6, null)).map((s) => s.text)).toEqual([state.en]);
    expect(statesOf(launchBuffsOf(dahlia, 9, null))).toEqual([]);
    // Skadi: always on her S3, a state on the others — the box stays.
    const skadi = { kitPen: [{ id: "p", value: 300, skills: ["S3" as const] }, { id: "p", value: 300, skills: ["S1" as const, "S2" as const], state }] };
    expect(statesOf(launchBuffsOf(skadi, 9, null)).map((s) => s.text)).toEqual([state.en]);
  });

  it("per ally missing: as many times as the Target says, three at most (Luna, Polar Night)", () => {
    // Measured in game: Luna alone, three places empty, +1 500 ‰.
    const luna = launchBuffsOf({ kitDmg: [{ id: "m", value: 500, per: "missing_ally" }, { id: "s3", value: 1000, skills: ["S3"] }] }, 9, null);
    const water = boss("CET_WATER");
    const dmg = (n?: number) => of(n === undefined ? water : { ...water, on: { m: n } }, "S1", luna)?.dmg ?? 0;
    expect([dmg(), dmg(0), dmg(1), dmg(3), dmg(7)]).toEqual([0, 0, 0.5, 1.5, 1.5]);
    expect(of(null, "S1", luna)).toBeUndefined();
    expect(of({ ...water, on: { m: 3 } }, "S3", luna)!.dmg).toBeCloseTo(2.5);
    expect(countsOf(luna)).toEqual([{ id: "m", value: 500, max: 3, per: "missing_ally" }]);
    expect(statesOf(luna)).toEqual([]);
    // A count of another kind is left out.
    expect(launchBuffsOf({ kitDmg: [{ id: "e", value: 500, per: "missing_boss" as never }] }, 9, null).dmg).toEqual([]);
  });

  it("the count is kept from one boss to the next, and reset", () => {
    const was = withCount({ mode: "dimensional-singularity", boss: "a", on: { rage: 1 } }, "m", 3);
    expect(was.on).toEqual({ rage: 1, m: 3 });
    expect(againstBoss(was, "b", ["m"])).toEqual({ mode: "dimensional-singularity", boss: "b", on: { m: 3 } });
    expect(withCount(was, "m", 0).on).toEqual({ rage: 1 });
  });

  it("another boss keeps the hero's ticks, not the old boss's", () => {
    const was = { mode: "dimensional-singularity" as const, boss: "a", ex: null, on: { p: 1, rage: 1 }, gift: true };
    expect(againstBoss(was, "b", ["p", "d"])).toEqual({ mode: "dimensional-singularity", boss: "b", on: { p: 1 }, gift: true });
    expect(withStates(was, ["p"], false).on).toEqual({ rage: 1 });
  });
});

describe("read where the hero is", () => {
  const charId = String(INV.characters[0]!.charId);
  const own = GAME.characters[charId]!;
  const game = { ...GAME, characters: { ...GAME.characters, [charId]: {
    ...own, kitPen: undefined, bestSkill: S("S3"), rotation: undefined,
    eePen: [{ id: "e", value: 300, levelThreshold: 1 }, { id: "s", value: 200, levelThreshold: 1, target: { singularity: true as const } }],
  } } } as unknown as GameData;
  const withEe = { ...INV, gear: [...INV.gear, { ...INV.gear[0]!, uid: "EE", slot: "exclusive", main: [], subs: [], enhanceLevel: 0, equippedBy: "H" } as GearPiece] } as Inventory;
  const table = { modes: { "dimensional-singularity": { exBuffs: {}, bosses: { b: { element: "CET_FIRE", tiers: { SSS: { def: 3000, dmgRed: 0, offElement: 700 }, EX: { def: 3000, dmgRed: 0, offElement: 700 } } } } } } };
  const withBoss = { ...game, bossTargets: table } as unknown as GameData;
  const target = { mode: "dimensional-singularity", boss: "b" } as NonNullable<(typeof FILTERS)["target"]>;
  const solve = (inventory: Inventory, extra: object = {}, emptySlots: string[] = []) => precomputeContext({
    type: "solve", solveId: 1, mode: "score", heroUid: "H", game: withBoss, inventory, userGeasLevels: null, userCodexLevel: null, heroPriority: {},
    userSkills: SKILLS, topK: 5, chunkIndex: 0, chunkCount: 1, filters: { ...FILTERS, ...extra, options: { ...FILTERS.options, emptySlots } },
  } as Parameters<typeof precomputeContext>[0]).launch?.pen;

  it("the solver: the EE worn, the target of the solve", () => {
    expect(solve(withEe)).toBe(30);
    expect(solve(withEe, { target })).toBe(50);
    expect(solve(INV)).toBeUndefined();
    expect(solve(withEe, {}, ["exclusive"])).toBeUndefined();
  });

  it("the presets: the same, with and without a target", () => {
    const heroes = heroBases(withEe, withBoss, null, null, () => null);
    expect(heroes.get("H")!.launch?.pen).toBe(30);
    const ctx = { inventory: withEe, game: withBoss, heroes, savedBuilds: {} } as unknown as Parameters<typeof scoredContext>[0];
    expect(scoredContext(ctx, "H", {}, target).heroes.get("H")!.launch?.pen).toBe(50);
  });

  it("the gems: a PEN gem on a hero already at 100 % is worth nothing", () => {
    const base = heroBases(INV, GAME, null, null, () => null).get("H")!;
    const gain = (hit: number) => gemDmgGains(base.baseline, base.scaling, [], GAME, "atk", undefined, false, null, { pen: hit, dmg: 0, mult: 1, turn: [{ share: 1, pen: hit, dmg: 0, mult: 1 }] })("pen", 5, false);
    expect(gain(0)).toBeGreaterThan(0);
    expect(gain(100)).toBe(0);
  });
});

describe("per buff or debuff: what the Target says, plus what the fight adds (values as the site's engine counts them)", () => {
  const boss = (on: Record<string, number> = {}, buffs?: number, immune?: string[]) =>
    ({ def: 0, rate: 0, critDmg: 0, critRate: 0, final: 1, element: "CET_WATER", broken: false, on, kit: {}, affinity: {}, ultHit: 0, ultTurn: 0, ...(buffs ? { buffs } : {}), ...(immune ? { immune } : {}) }) as unknown as DamageTarget;
  const hit = (kitDmg: LaunchBonus[], slot: "S1" | "S3", target: DamageTarget | null, ownDebuffs?: Record<string, string[]>) =>
    launchOf(launchBuffsOf({ kitDmg, ...(ownDebuffs ? { ownDebuffs } : {}) } as never, 9, null), { element: "CET_FIRE", cls: null, bestSkill: { slot, factor: 1000 } }, target)?.dmg ?? 0;
  const laplace: LaunchBonus = { id: "u", value: 300, skills: ["S3"], per: "target_debuffs" };

  it("per debuff on the boss: those said, and those the attack puts on before it hits", () => {
    expect(hit([laplace], "S3", boss({ [countKeys.target_debuffs]: 2 }))).toBeCloseTo(0.6);
    expect(hit([laplace], "S3", boss({ [countKeys.target_debuffs]: 2 }), { S3: ["BT_DOT_BURN"] })).toBeCloseTo(0.9);
    // Another attack's own debuffs don't count; none said, none counted.
    expect(hit([{ ...laplace, skills: undefined }], "S1", boss({ [countKeys.target_debuffs]: 2 }), { S3: ["BT_DOT_BURN"] })).toBeCloseTo(0.6);
    expect(hit([laplace], "S3", boss())).toBe(0);
  });
  it("not those the boss is immune to; without a target, all of them", () => {
    const own = { S3: ["BT_DOT_BURN", "BT_DOT_BLEED"] };
    expect(hit([laplace], "S3", boss({}, 0, ["BT_DOT_BURN"]), own)).toBeCloseTo(0.3);
    expect(hit([laplace], "S3", boss({}, 0, ["BT_DOT_BURN", "BT_DOT_BLEED", "BT_STUN"]), own)).toBe(0);
    expect(hit([laplace], "S3", null, own)).toBeCloseTo(0.6);
  });
  it("per buff on the boss: the one every Dimensional Singularity boss always has", () => {
    const drakhan: LaunchBonus = { id: "d", value: 200, per: "target_buffs" };
    expect(hit([drakhan], "S3", boss({}, 1))).toBeCloseTo(0.2);
    expect(hit([drakhan], "S3", boss({ [countKeys.target_buffs]: 2 }, 1))).toBeCloseTo(0.6);
  });
  it("a limited family stops at its cap; on the hero and the team, the count alone", () => {
    const saeran: LaunchBonus = { id: "t", value: 200, per: "target_debuffs", cap: 600 };
    expect([1, 3, 5].map((n) => hit([saeran], "S1", boss({ [countKeys.target_debuffs]: n })))).toEqual([0.2, 0.6, 0.6].map((v) => expect.closeTo(v)));
    const on = { [countKeys.hero_buffs]: 4, [countKeys.hero_debuffs]: 1, [countKeys.team_buffs]: 9 };
    expect(hit([{ id: "a", value: 100, per: "hero_buffs" }, { id: "b", value: 100, per: "hero_debuffs" }, { id: "c", value: 100, per: "team_buffs" }], "S1", boss(on))).toBeCloseTo(1.4);
    expect(hit([{ id: "a", value: 100, per: "hero_buffs" }], "S1", boss({ [countKeys.hero_buffs]: 99 }))).toBeCloseTo(MOST_COUNT / 10);
  });
  it("one count per kind in the Target, the strongest value shown; not for an enemy no boss is", () => {
    const buffs = launchBuffsOf({ kitDmg: [laplace, { id: "x", value: 200, per: "target_debuffs" }, { id: "y", value: 100, per: "hero_buffs", target: { class: "CCT_HEALER" } }] } as never, 9, null);
    expect(countsOf(buffs)).toEqual([{ id: countKeys.target_debuffs, value: 300, max: MOST_COUNT, per: "target_debuffs" }]);
  });
});

describe("per buff on the team: the +15 buffs the weapon and the accessory put on when the attack starts", () => {
  const DS = "dimensional-singularity";
  const game = { bossTargets: { modes: { [DS]: { bosses: { b: { element: "CET_WATER", tiers: { SSS: { def: 1000, dmgRed: 0 } } } } } } } } as unknown as GameData;
  const line = (name: string, value: number) => ({ stat: "dmgUp", value, percent: true, fromBuff: true, source: "singularity", name, desc: "<color=#F5340E>A</color> …", combatOnly: true });
  const piece = (slot: "weapon" | "accessory" | "armor", name: string, value: number) => ({ uid: slot, slot, main: [line(name, value)], subs: [] }) as unknown as GearPiece;
  const DS_DMG = "Increased DMG within Dimensional Singularity", ULT = "Ultimate Skill DMG increases within Dimensional Singularity";
  const kit = { bestSkill: { slot: "S3" as const, factor: 1000 }, attackRange: {} };
  const t = resolveTarget(game, { mode: DS, boss: "b", ex: null, on: { [countKeys.team_buffs]: 2 } }, { element: "CET_LIGHT", cls: "CCT_MAGE", ...kit })!;
  const none = { baseValue: 0, evoValue: 0, awakValue: 0, awakPct: 0, transcendPct: 0, codexPct: 0, buffPct: 0, buffValue: 0 };
  const scaling = { atk: none, def: none, hp: none, eff: none, res: none } as never;
  const counts = (...pieces: GearPiece[]) => {
    const f = computeFinalStats({ spd: 0, chc: 0, chd: 0, pen: 0, dmgInc: 0, dmgRed: 0 } as never, inFight(scaling, t), pieces.map((p) => withTargetCounted(p, t)), null);
    return [f.vsSelfBuffs ?? 0, f.vsSelfUltBuffs ?? 0];
  };
  it("one per +15 that works against the boss; the same one worn twice counts twice (R-274)", () => {
    expect(counts(piece("weapon", DS_DMG, 160), piece("accessory", DS_DMG, 130))).toEqual([2, 0]);
    expect(counts(piece("weapon", DS_DMG, 160), piece("accessory", DS_DMG, 160))).toEqual([2, 0]);
    expect(counts(piece("weapon", DS_DMG, 160), piece("accessory", ULT, 160))).toEqual([1, 1]);
    expect(counts(piece("accessory", "DMG Increase vs Water", 80))).toEqual([1, 0]);
  });
  it("not against another element, not the armor's", () => {
    expect(counts(piece("weapon", "DMG Increase vs Fire", 80), piece("armor", "Reduced DMG taken within Dimensional Singularity", 50))).toEqual([0, 0]);
  });
  it("added to the count said, on the attacks it serves; the Ultimate's only on the Ultimate", () => {
    const dianne = launchBuffsOf({ kitDmg: [{ id: "d", value: 100, skills: ["S3"], per: "team_buffs" }] } as never, 9, null);
    const s3 = launchOf(dianne, { element: "CET_LIGHT", cls: null, ...kit }, t)!;
    expect(s3.dmg).toBeCloseTo(0.2);
    expect(selfBuffRate(s3, 2, 1)).toBeCloseTo(0.3);
    const s1 = launchOf(launchBuffsOf({ kitDmg: [{ id: "d", value: 100, skills: ["S1"], per: "team_buffs" }] } as never, 9, null), { element: "CET_LIGHT", cls: null, bestSkill: { slot: "S1", factor: 1000 } }, t)!;
    expect(selfBuffRate(s1, 2, 1)).toBeCloseTo(0.2);
    const capped = launchOf(launchBuffsOf({ kitDmg: [{ id: "d", value: 100, per: "team_buffs", cap: 300 }] } as never, 9, null), { element: "CET_LIGHT", cls: null, ...kit }, t)!;
    expect(selfBuffRate(capped, 2, 1)).toBeCloseTo(0.1);
  });
  it("in the rating: two +15 on S3 add 0.2 to the rate", () => {
    const dianne = launchBuffsOf({ kitDmg: [{ id: "d", value: 100, skills: ["S3"], per: "team_buffs" }] } as never, 9, null);
    const launch = launchOf(dianne, { element: "CET_LIGHT", cls: null, ...kit }, t);
    const sheet = { atk: 1000, hp: 1, def: 1, spd: 100, critRate: 0, critDmg: 150, eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };
    const at = (n: number) => computeCheapRatings({ ...sheet, ...(n ? { vsSelfBuffs: n } : {}) } as never, "atk", undefined, false, 1, 1, t, launch).dmg;
    expect(at(2) / at(0)).toBeCloseTo(1.4 / 1.2);
  });
});

describe("per buff on the team: the Quirks that put one on when the attack starts", () => {
  const DS = "dimensional-singularity";
  const launch = { 53: { buff: "Awakening_Element_Normal_ACCURACY", hero: { element: "CET_FIRE" }, when: "advantage" as const }, 54: { buff: "Q", hero: { element: "CET_FIRE" } }, 55: { buff: "Q" }, 60: { buff: "X", hero: { element: "CET_WATER" } }, 61: { buff: "Y", odd: 1 } };
  const game = {
    damageNodes: { geas: {}, personalGift: {}, launch },
    bossTargets: { modes: { [DS]: { bosses: { earth: { element: "CET_EARTH", tiers: { SSS: { def: 1000, dmgRed: 0 } } }, water: { element: "CET_WATER", tiers: { SSS: { def: 1000, dmgRed: 0 } } } } } } },
  } as unknown as GameData;
  const dianne = { cls: "CCT_RANGER", element: "CET_FIRE" } as CharacterDef;
  const fight = (geas: Record<string, number> | null) => heroFightOf(game, { trustExp: 0, stars: 6 } as never, dianne, geas);
  it("those taken, of the hero's element, whose fields we read", () => {
    expect(fight({ 53: 2, 54: 1, 55: 1, 60: 1, 61: 1 }).launch).toEqual([{ buff: "Awakening_Element_Normal_ACCURACY", when: "advantage" }, { buff: "Q" }, { buff: "Q" }]);
    expect(fight({ 54: 0 }).launch).toBeUndefined();
    // Levels unknown: at their maximum, like the sheet.
    expect(fight(null).launch).toHaveLength(3);
  });
  it("with the element advantage only; on an attack that always has it, too", () => {
    const hero = { element: "CET_FIRE", cls: "CCT_RANGER", bestSkill: { slot: "S3" as const, factor: 1000 }, ...fight({ 53: 2, 54: 1, 55: 1 }) };
    const at = (boss: string) => resolveTarget(game, { mode: DS, boss, ex: null, on: { [countKeys.team_buffs]: 2 } }, hero)!;
    // Two nodes of one buff put on two (R-273).
    expect([at("earth").launch, at("water").launch]).toEqual([{ always: 3, forced: 0 }, { always: 2, forced: 1 }]);
    const buffs = launchBuffsOf({ kitDmg: [{ id: "d", value: 100, skills: ["S3"], per: "team_buffs" }] } as never, 9, null);
    expect(launchOf(buffs, hero, at("earth"))!.dmg).toBeCloseTo(0.5);
    expect(launchOf(buffs, hero, at("water"))!.dmg).toBeCloseTo(0.4);
  });
});
