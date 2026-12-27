// The unique effects of weapons and accessories against a target
// (`gear-effects.json`). Entries as the data has them; Thumping Odyssey's
// values are the ones read in game on Demiurge Luna against Harshna (20/12).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CharacterDef, GameData, GearEffect, GearPiece } from "@gear-solver/core";
import { computeFinalStats, type FinalStats, type ScalingMap } from "../src/lib/composeBuild.js";
import { launchBuffsOf, launchOf } from "../src/lib/launchBonus.js";
import { gearConditionsOf, gearEffectLines, gearForOthers, gearKeys, knownGearEffect, type GearFight } from "../src/lib/solver/gearEffects.js";
import { computeCheapRatings } from "../src/lib/solver/ratings.js";
import { inFight, resolveTarget, withTargetCounted, type DamageTarget, type TargetChoice, type TargetHeroDef } from "../src/lib/solver/target.js";
import { ContextPanel } from "../src/screens/builder/ContextPanel.js";

const T: Record<string, GearEffect[]> = {
  1001: [{ buff: "W01", effect: "dmg", apply: "rate", values: [10, 12, 15, 17, 20], range: "single", scale: { of: "target", stat: "hp", cap: 1000 } }],
  1014: [{ buff: "W14", effect: "dmg", apply: "rate", values: [50, 62, 75, 87, 100], scale: { of: "target", stat: "atk", cap: 1000 } }],
  1019: [{ buff: "W19", effect: "dmg", apply: "rate", values: [200, 250, 300, 350, 400], skills: ["S1", "B1", "B2", "B3"] }],
  1031: [{ buff: "IW4", effect: "dmg", apply: "rate", values: [200, 250, 300, 350, 400], range: "all" }],
  2016: [{ buff: "A16", effect: "dmg", apply: "rate", values: [200, 250, 300, 350, 400], notCritical: true }],
  2029: [{ buff: "IA01", effect: "dmg_red", apply: "add", values: [-300, -350, -400, -450, -500], to: "target" }],
  2031: [{ buff: "IA03", effect: "dmg", apply: "rate", values: [1428, 1666, 2000, 2500, 3333], scale: { of: "target", stat: "eff", cap: 1000 } }],
  2001: [{ buff: "A01", effect: "pen", apply: "add", values: [15, 19, 23, 27, 30], trigger: "when_hit", stacks: 7 }],
  1011: [{ buff: "W11", effect: "dmg", apply: "rate", values: [300, 375, 450, 525, 600], per: "lost_hp" }],
  2036: [{ buff: "IA08", effect: "dmg", apply: "rate", values: [100, 125, 150, 175, 200], per: "hero_buffs" }],
  2004: [{ buff: "A04", effect: "atk", apply: "rate", values: [300, 300, 300, 300, 300], trigger: "battle_start", turns: 1, tooltipId: 7 }],
  4032: [{ buff: "F4", effect: "atk", apply: "rate", values: [300, 300, 300, 300, 300], trigger: "battle_start", turns: 1, tooltipId: 7 }],
  1008: [{ buff: "W08", effect: "marked", apply: "mult", values: [1150, 1150, 1150, 1150, 1150], range: "single", to: "target", trigger: "after_action", turns: 1, tooltipId: 36 }],
  4023: [{ buff: "EW15", effect: "def", apply: "rate", values: [-500, -500, -500, -500, -500], to: "target", trigger: "after_action", turns: 1, tooltipId: 17 }],
  4008: [{ buff: "EA02", effect: "dmg", apply: "rate", values: [100, 125, 150, 175, 200], state: { en: "Self has a buff" } }],
  4009: [{ buff: "EW07", effect: "dmg", apply: "rate", values: [75, 90, 115, 130, 150], target: { broken: true } }],
  2034: [{ buff: "IA06", effect: "dmg", apply: "rate", values: [200, 250, 300, 350, 400], target: { irregular: true } }],
  2025: [{ buff: "A25", effect: "dmg", apply: "rate", values: [100, 125, 150, 175, 200], to: "others", target: { boss: true } }],
  2011: [{ buff: "A11", effect: "crit_dmg", apply: "add", values: [300, 350, 400, 450, 500], per: "lost_hp" }],
};
// S3 hits one enemy and makes 40 % of a turn's damage, S1 hits all.
const kit: GearFight["kit"] = {
  bestSkill: { slot: "S3", factor: 2000 }, rotation: { factorPerTurn: 1250, cycle: 4, uses: { S1: 3, S2: 0, S3: 1 }, factors: { S1: 1000, S2: 0, S3: 2000 } } as CharacterDef["rotation"],
  attackRange: { S1: "ALL", S3: "SINGLE" },
};
const piece = (setId: string, slot: "weapon" | "accessory" = "weapon", breakthrough = 4) => ({ uid: setId, slot, setId, breakthrough, main: [], subs: [] }) as unknown as GearPiece;
const fight = (on: Record<string, number> = {}, more: Partial<GearFight> = {}): GearFight => ({ table: T, on, kit, broken: false, hp: 300000, atk: 4464, eff: 392, ...more });
const lines = (id: string, on?: Record<string, number>, more?: Partial<GearFight>, tier = 4) => gearEffectLines(piece(id, "weapon", tier), fight(on, more));

describe("always on", () => {
  it("Thumping Odyssey: 10 % of the boss's ATK at its level (read in game: 446, 460, 489 ‰)", () => {
    expect([4464, 4607, 4896].map((atk) => lines("1014", {}, { atk })[0]!.value)).toEqual([44.6, 46, 48.9]);
    expect(lines("1014", {}, { atk: 4464 }, 0)[0]!.value).toBe(22.3);
    expect(lines("1014", {}, { atk: undefined })).toEqual([]);
  });
  it("on the boss's Max HP or Effectiveness, 1 000 ‰ at most", () => {
    expect(lines("1001")).toEqual([{ stat: "vsHitDmg", value: 100 }, { stat: "vsTurnDmg", value: 40 }]);
    expect(lines("2031")[0]!.value).toBe(100);
    expect(lines("2031", {}, { eff: 150 })[0]!.value).toBe(49.9);
  });
  it("on the attacks it names, or that hit one or all", () => {
    expect(lines("1019")).toEqual([{ stat: "vsTurnDmg", value: 24 }]);
    expect(lines("1031")).toEqual([{ stat: "vsTurnDmg", value: 24 }]);
  });
  it("on the hits that don't crit; the boss's damage reduction", () => {
    expect(lines("2016")).toEqual([{ stat: "vsNoCritHit", value: 40 }, { stat: "vsNoCritTurn", value: 40 }]);
    expect(lines("2029")).toEqual([{ stat: "vsDmg", value: 50 }]);
  });
  it("only a weapon's or an accessory's, with its effect id", () => {
    expect(gearEffectLines({ ...piece("1014"), slot: "helmet" }, fight())).toEqual([]);
    expect(gearEffectLines({ ...piece("1014"), setId: null }, fight())).toEqual([]);
  });
});

describe("what the Target says", () => {
  it("a state, a broken boss; never an Irregular one, never the allies' own", () => {
    expect(lines("4008")).toEqual([]);
    expect(lines("4008", { [gearKeys.state("Self has a buff")]: 1 })[0]!.value).toBe(20);
    expect([lines("4009"), lines("4009", {}, { broken: true }).length]).toEqual([[], 2]);
    expect(lines("2034")).toEqual([]);
    expect(lines("2025")).toEqual([]);
  });
  it("stacks, Health missing, buffs on the hero", () => {
    expect(gearEffectLines(piece("2001", "accessory"), fight({ [gearKeys.stacks("2001")]: 3 }))).toEqual([{ stat: "vsPen", value: 9 }]);
    expect(gearEffectLines(piece("2001", "accessory"), fight({ [gearKeys.stacks("2001")]: 9 }))).toEqual([{ stat: "vsPen", value: 21 }]);
    expect(lines("1011", { [gearKeys.lostHp]: 50 })[0]!.value).toBe(30);
    expect(lines("2011", { [gearKeys.lostHp]: 33 })).toEqual([{ stat: "vsCritDmg", value: 16.5 }]);
    expect(lines("2036", { [gearKeys.heroBuffs]: 4 })[0]!.value).toBe(80);
    // The same count as the kits' « per buff on the hero ».
    expect(gearKeys.heroBuffs).toBe("count:heroBuffs");
  });
  it("a named effect of the game, ticked", () => {
    expect(lines("2004")).toEqual([]);
    expect(lines("2004", { [gearKeys.named(7)]: 1 })).toEqual([{ stat: "vsNamedAtk", value: 30 }]);
    expect(lines("1008", { [gearKeys.named(36)]: 1 })).toEqual([{ stat: "vsMarked", value: 15 }]);
    expect(lines("4023", { [gearKeys.named(17)]: 1 })).toEqual([{ stat: "vsTargetDef", value: 50 }]);
    expect(gearEffectLines(piece("2004", "accessory"), fight({ [gearKeys.named(7)]: 1 }))).toEqual([{ stat: "vsNamedAtkAcc", value: 30 }]);
  });
  it("a field or a value it doesn't know leaves the entry out", () => {
    const e = T[1019]![0]!;
    expect(knownGearEffect(e)).toBe(true);
    for (const odd of [{ ...e, invented: 1 }, { ...e, trigger: "on_moon" }, { ...e, per: "allies" }, { ...e, target: { healer: true } }, { ...e, effect: "heal" }, { ...e, apply: "mult" }]) {
      expect(knownGearEffect(odd as GearEffect)).toBe(false);
    }
  });
});

describe("in the ratings", () => {
  const DS = "dimensional-singularity";
  const GAME = {
    gearEffects: T,
    bossTargets: { modes: { [DS]: { bosses: { b: { element: "CET_WATER", enemies: 1, tiers: { SSS: { def: 1000, dmgRed: 0, atk: 4464, eff: 392, hp: 300000 } } } } } } },
    teamBosses: { modes: [{ id: DS, name: "DS", icon: "", bosses: [{ id: "b", name: "B", image: "", windows: [] }] }] },
  } as unknown as GameData;
  const hero = { element: "CET_DARK", cls: "CCT_MAGE", ...kit } as TargetHeroDef;
  const none = { baseValue: 0, evoValue: 0, awakValue: 0, awakPct: 0, transcendPct: 0, codexPct: 0, buffPct: 0, buffValue: 0 };
  const scaling = { atk: { ...none, baseValue: 4000 }, def: none, hp: none, eff: none, res: none } as unknown as ScalingMap;
  const baseline = { spd: 100, chc: 0, chd: 150, pen: 0, dmgInc: 0, dmgRed: 0 };
  const at = (pieces: GearPiece[], on: Record<string, number> = {}, chc = 0) => {
    const choice: TargetChoice = { mode: DS, boss: "b", ex: null, on };
    const t = resolveTarget(GAME, choice, hero)!;
    const f: FinalStats = computeFinalStats({ ...baseline, chc } as never, inFight(scaling, t), pieces.map((p) => withTargetCounted(p, t)), null);
    return { f, dmg: computeCheapRatings(f, "atk", undefined, false, 1, 1, t).dmg };
  };
  const base = at([]).dmg;

  it("Thumping Odyssey adds its share to the rate", () => {
    expect(at([piece("1014")]).dmg / base).toBeCloseTo(1.446);
  });
  it("two Increased Attack count once", () => {
    const tick = { [gearKeys.named(7)]: 1 };
    expect(at([piece("2004", "accessory")], tick).f.fight!.atk).toBe(5200);
    expect(at([piece("2004", "accessory"), piece("4032")], tick).f.fight!.atk).toBe(5200);
    expect(at([piece("2004", "accessory")]).f.fight!.atk).toBe(4000);
  });
  it("a named effect: the strongest piece worn, not the strongest of the data (R-272)", () => {
    // Increased Attack at 30 % somewhere in the data; 20 % and 10 % worn.
    const at20 = { 9001: [{ ...T[2004]![0]!, values: [200, 200, 200, 200, 200] }], 9002: [{ ...T[2004]![0]!, values: [100, 100, 100, 100, 100] }] };
    const game = { ...GAME, gearEffects: { ...T, ...at20 } } as GameData;
    const choice: TargetChoice = { mode: DS, boss: "b", ex: null, on: { [gearKeys.named(7)]: 1 } };
    const t = resolveTarget(game, choice, hero)!;
    const atk = (pieces: GearPiece[]) => computeFinalStats(baseline as never, inFight(scaling, t), pieces.map((p) => withTargetCounted(p, t)), null).fight!.atk;
    expect(atk([piece("9001"), piece("9002", "accessory")])).toBe(4800);
    expect(atk([piece("9002"), piece("9001", "accessory")])).toBe(4800);
    expect(atk([piece("9002", "accessory")])).toBe(4400);
    expect(atk([piece("4032"), piece("9002", "accessory")])).toBe(5200);
  });
  it("non-critical damage: none on a crit", () => {
    expect(at([piece("2016", "accessory")]).dmg / base).toBeCloseTo(1.4);
    expect(at([piece("2016", "accessory")], {}, 100).dmg).toBeCloseTo(at([], {}, 100).dmg);
  });
  it("Marked ×1.15, Decreased Defense on the boss", () => {
    expect(at([piece("1008")], { [gearKeys.named(36)]: 1 }).dmg / base).toBeCloseTo(1.15);
    expect(at([piece("4023")], { [gearKeys.named(17)]: 1 }).dmg / base).toBeCloseTo(2000 / 1500);
  });
  it("the sheet doesn't move", () => {
    const { fight: _a, ...off } = at([]).f, { fight: _b, ...on } = at([piece("1014"), piece("2001", "accessory")], { [gearKeys.stacks("2001")]: 7 }).f;
    expect(Object.fromEntries(Object.entries(on).filter(([k]) => !k.startsWith("vs")))).toEqual(off);
  });
});

describe("per enemy missing, and per own stack", () => {
  const boss = (enemies?: number): DamageTarget => ({ def: 1000, rate: -0.9, critDmg: 0, critRate: 0, final: 1, element: "CET_WATER", broken: false, on: {}, kit: {}, affinity: {}, ultHit: 0, ultTurn: 0, ...(enemies ? { enemies } : {}) }) as unknown as DamageTarget;
  const buffs = launchBuffsOf({ kitDmg: [{ id: "e", value: 200, per: "missing_enemy", skills: ["S1", "S3"] }] }, 9, null);
  const of = (slot: "S1" | "S3", enemies?: number) => launchOf(buffs, { element: "CET_FIRE", cls: null, bestSkill: { slot, factor: 1000 }, attackRange: { S1: "ALL", S3: "SINGLE" } }, boss(enemies));
  it("on the attacks that hit all, 4 − the enemies", () => {
    expect(of("S1", 1)).toMatchObject({ late: 0.6, dmg: 0 });
    expect(of("S1", 3)).toMatchObject({ late: 0.2 });
    expect(of("S3", 1)).toBeUndefined();
    expect(of("S1")).toBeUndefined();
  });
  it("past the rate's floor", () => {
    const sheet = { atk: 1000, hp: 1, def: 1, spd: 100, critRate: 0, critDmg: 150, eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0 } as FinalStats;
    const t = { ...boss(1), def: 0 };
    const with_ = computeCheapRatings(sheet, "atk", undefined, false, 1, 1, t, of("S1", 1)).dmg;
    const without = computeCheapRatings(sheet, "atk", undefined, false, 1, 1, t).dmg;
    // 0.1 floored to 0.3, then 0.6: 0.9 against 0.3.
    expect(with_ / without).toBeCloseTo(3);
  });
  it("a hero's own stacks, up to their most", () => {
    const lambda = launchBuffsOf({ kitDmg: [{ id: "s", value: 50, per: "own_stack", max: 10 }] }, 9, null);
    const dmg = (n: number) => launchOf(lambda, { element: "CET_FIRE", cls: null, bestSkill: { slot: "S1", factor: 1000 } }, { ...boss(1), on: { s: n } })?.dmg ?? 0;
    expect([0, 8, 10, 12].map(dmg)).toEqual([0, 0.4, 0.5, 0.5]);
  });
});

describe("the Context panel", () => {
  const ids = new Map([["2001", "Death's Hold"], ["2004", "Spirit of Unification"], ["4032", "Clever Frost Talisman"], ["1014", "Thumping Odyssey"], ["2025", "Absolute Music"], ["1011", "Violent Sledgehammer"], ["2011", "Dancer's Necklace"]]);
  it("one row per question, the named effects once", () => {
    const rows = gearConditionsOf(T, ids);
    expect(rows.map((r) => [r.key, r.max])).toEqual([
      [gearKeys.stacks("2001"), 7], [gearKeys.named(7), 1], [gearKeys.lostHp, 100],
    ]);
    expect(rows[1]!.gives).toEqual([{ what: "+30% ATK", names: ["Spirit of Unification", "Clever Frost Talisman"] }]);
    // Each piece with its own value.
    expect(rows[2]!.gives).toEqual([{ what: "up to +60% DMG", names: ["Violent Sledgehammer"] }, { what: "up to +50% CHD", names: ["Dancer's Necklace"] }]);
    expect(gearForOthers(T, ids)).toEqual(["Absolute Music"]);
  });
  it("shows them, and says what isn't counted", () => {
    const DS = "dimensional-singularity";
    const game = {
      gearEffects: T, bossTargets: { modes: { [DS]: { bosses: { b: { element: "CET_WATER", tiers: { SSS: { def: 1000, dmgRed: 0 } } } } } } },
      teamBosses: { modes: [{ id: DS, name: "DS", icon: "", bosses: [{ id: "b", name: "B", image: "", windows: [] }] }] },
    } as unknown as GameData;
    const html = renderToStaticMarkup(createElement(ContextPanel, { buffs: undefined, picked: { mode: DS, boss: "b" }, hero: { element: "CET_DARK", cls: "CCT_MAGE" } as TargetHeroDef, gear: ids, team: null, game, dispatch: () => {} }));
    expect(html).toContain("Weapon and accessory effects");
    expect(html).toMatch(/Spirit of Unification, Clever Frost Talisman \(\+30% ATK\).*?: its Increased Attack is active/);
    expect(html).toContain("Absolute Music: its effect goes to the allies, not to the hero wearing it");
  });
});
