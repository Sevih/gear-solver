// The damage of a Chaos Module against a target: the attacks it works on, the
// stat it compares with the boss's, and what no rating counts. Expected values
// worked out by hand.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ChaosDamage, CharacterDef, GameData, GearPiece } from "@gear-solver/core";
import { computeFinalStats, type FinalStats } from "../src/lib/composeBuild.js";
import { moduleShareOf } from "../src/lib/dmgRate.js";
import { computeCheapRatings } from "../src/lib/solver/ratings.js";
import { resolveTarget, uncountedModules, withTargetCounted, type TargetHeroDef } from "../src/lib/solver/target.js";
import { ContextPanel } from "../src/screens/builder/ContextPanel.js";
import { TargetPanel } from "../src/screens/builder/TargetPanel.js";

const DS = "dimensional-singularity";
const option = (classLimit: string, e: object) => ({ classLimit, combatEffects: [{ buffId: "b", target: "ME", ...e }] });
const GAME = {
  bossTargets: { modes: { [DS]: { bosses: {
    b: { element: "CET_WATER", tiers: { SSS: { def: 1000, dmgRed: 0, atk: 5000, eff: 300 } } },
    old: { element: "CET_WATER", tiers: { SSS: { def: 1000, dmgRed: 0 } } },
  } } } },
  teamBosses: { modes: [{ id: DS, name: "DS", icon: "", bosses: [{ id: "b", name: "B", image: "", windows: [] }] }] },
  chaosModuleOptions: {
    1: option("CCT_RANGER", { type: "BT_REVERSE_HEAL_BASED_TARGET" }), 2: option("CCT_ATTACKER", { type: "BT_DMG", dualOnly: true }), 3: option("CCT_MAGE", { type: "BT_DMG", cond: "CASTER_SKILL_RANGE_ALL" }),
  },
} as unknown as GameData;
// S3 hits one enemy and makes 40 % of a turn's damage, S1 hits all.
const kit: Pick<CharacterDef, "bestSkill" | "rotation" | "attackRange"> = {
  bestSkill: { slot: "S3", factor: 2000 }, rotation: { factorPerTurn: 1250, cycle: 4, uses: { S1: 3, S2: 0, S3: 1 }, factors: { S1: 1000, S2: 0, S3: 2000 } } as CharacterDef["rotation"],
  attackRange: { S1: "ALL", S3: "SINGLE", B1: "DOUBLE" },
};
const hero = { element: "CET_DARK", cls: "CCT_ATTACKER", ...kit } as TargetHeroDef;
const moduleOf = (...dmg: ChaosDamage[]) => ({ uid: "m", slot: "chaosModule", main: [], subs: [], chaosEffect: { effect: "E", level: 1, name: null, desc: null, combatOnly: true, dmg } }) as unknown as GearPiece;
const base = { atk: 4000, hp: 10000, def: 1000, spd: 100, critRate: 0, critDmg: 150, eff: 250, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 };

describe("moduleShareOf", () => {
  it("by the attack named, or by how many enemies it hits", () => {
    expect(moduleShareOf({ value: 1, skills: ["S3"] }, kit)).toEqual({ hit: 1, turn: 0.4 });
    expect(moduleShareOf({ value: 1, skills: ["S1"] }, kit)).toEqual({ hit: 0, turn: 0.6 });
    expect(moduleShareOf({ value: 1, range: "ALL" }, kit)).toEqual({ hit: 0, turn: 0.6 });
    expect(moduleShareOf({ value: 1, range: "SINGLE" }, kit)).toEqual({ hit: 1, turn: 0.4 });
  });
  it("a burst isn't the basic attack, two targets are neither one nor all, no data is none", () => {
    const burst = { ...kit, bestSkill: { slot: "S1" as const, burst: 1 as const, factor: 1 } };
    expect(moduleShareOf({ value: 1, skills: ["S1"] }, burst).hit).toBe(0);
    for (const range of ["ALL", "SINGLE"] as const) expect(moduleShareOf({ value: 1, range }, burst).hit).toBe(0);
    expect(moduleShareOf({ value: 1, range: "ALL" }, { bestSkill: kit.bestSkill, rotation: kit.rotation })).toEqual({ hit: 0, turn: 0 });
  });
});

describe("against a target", () => {
  const scaling = Object.fromEntries(["atk", "def", "hp", "eff", "res"].map((k) => [k, { baseValue: 0, evoValue: 0, awakValue: 0, awakPct: 0, transcendPct: 0, codexPct: 0, buffPct: 0, buffValue: 0 }]));
  const vs = (module: GearPiece, boss = "b"): Partial<FinalStats> => {
    const t = resolveTarget(GAME, { mode: DS, boss, ex: null }, hero);
    const f = computeFinalStats({ spd: 0, chc: 0, chd: 0, pen: 0, dmgInc: 0, dmgRed: 0 } as never, scaling as never, [withTargetCounted(module, t)], null);
    return Object.fromEntries(Object.entries(f).filter(([k]) => k.startsWith("vs")));
  };
  const ratings = (module: GearPiece, own: Partial<FinalStats> = {}, boss = "b") =>
    computeCheapRatings({ ...base, ...own, ...vs(module, boss) } as FinalStats, "atk", undefined, false, 1, 1, resolveTarget(GAME, { mode: DS, boss, ex: null }, hero));
  const none = ratings(moduleOf());

  it("the named attack's damage, on the hit and on its share of a turn", () => {
    expect(vs(moduleOf({ value: 500, skills: ["S3"] }))).toEqual({ vsHitDmg: 50, vsTurnDmg: 20 });
    const r = ratings(moduleOf({ value: 500, skills: ["S3"] }));
    expect(r.dmg / none.dmg).toBeCloseTo(1.5);
    expect(r.dmgs / none.dmgs).toBeCloseTo(1.2);
    expect(ratings(moduleOf({ value: 500, skills: ["S1"] })).dmg).toBeCloseTo(none.dmg);
  });

  it("the compared stat: from the boss's own up, never when it isn't known", () => {
    const atk = moduleOf({ value: 500, atLeast: "atk" }), eff = moduleOf({ value: 800, atLeast: "eff" });
    const gain = (m: GearPiece, own: Partial<FinalStats>, boss?: string) => ratings(m, own, boss).dmg / ratings(moduleOf(), own, boss).dmg;
    expect([4999, 5000, 6000].map((a) => gain(atk, { atk: a }))).toEqual([1, expect.closeTo(1.5), expect.closeTo(1.5)]);
    // The fight's ATK, not the sheet's.
    expect(gain(atk, { fight: { atk: 5000, def: 0, hp: 0, spd: 100, eff: 0 } })).toBeCloseTo(1.5);
    expect([299, 300].map((e) => gain(eff, { eff: e }))).toEqual([1, expect.closeTo(1.8)]);
    expect(gain(atk, { atk: 9999 }, "old")).toBe(1);
  });

  it("without a target, the same piece", () => {
    const m = moduleOf({ value: 500, skills: ["S3"] });
    expect(withTargetCounted(m, null)).toBe(m);
  });
});

describe("what isn't counted is said", () => {
  it("by class", () => {
    const of = (cls: string) => uncountedModules(GAME.chaosModuleOptions, cls);
    expect(of("CCT_RANGER")).toEqual(["fixed damage from the target's Max Health"]);
    expect(of("CCT_ATTACKER")).toEqual(["Dual Attack damage"]);
    expect(of("CCT_MAGE")).toEqual([]);
    expect(uncountedModules(undefined, "CCT_RANGER")).toEqual([]);
  });
  it("in the Target panel", () => {
    const html = (cls: string) => renderToStaticMarkup(createElement(TargetPanel, { picked: { mode: DS, boss: "b" }, hero: { ...hero, cls }, team: null, game: GAME, dispatch: () => {} }));
    expect(html("CCT_RANGER")).toContain("fixed damage from the target");
    expect(html("CCT_MAGE")).not.toContain("data-target-uncounted");
    expect(renderToStaticMarkup(createElement(ContextPanel, { buffs: undefined, picked: { mode: DS, boss: "b" }, hero, team: null, game: GAME, dispatch: () => {} }))).toContain("unique effects of weapons and accessories");
  });
});
