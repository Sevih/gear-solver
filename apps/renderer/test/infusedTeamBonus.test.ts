// A hero given the day's Quirk Infusion counts their own team stat bonuses twice
// in a fight. The HP are the ones read in game on Skadi (2026-12-20).
import { describe, expect, it } from "vitest";
import type { Character, CharacterDef, GameData, GearPiece } from "@gear-solver/core";
import { computeFinalStats, type FinalStats, type ScalingMap } from "../src/lib/composeBuild.js";
import { ownTeamBonus, talismanTwice } from "../src/lib/solver/infusedTeamBonus.js";
import { computeCheapRatings } from "../src/lib/solver/ratings.js";
import { heroFightOf, inFight, resolveTarget, withTargetCounted, type TargetChoice, type TargetHeroDef } from "../src/lib/solver/target.js";

const DS = "dimensional-singularity" as const;
const GAME = { trustCharacter: [0, 0], bossTargets: { modes: { [DS]: { bosses: { b: { element: "CET_WATER", tiers: { SSS: { def: 1000, dmgRed: 0 } } } } } } } } as unknown as GameData;
const line = (stat: string, value: number) => ({ stat, value, percent: true, fromBuff: true, source: "option" });
const talisman = (...main: object[]) => ({ uid: "t", slot: "ooparts", main, subs: [] }) as unknown as GearPiece;
const passive = (effect: string, value: number, more: object = {}) => ({ from: "transcend", effect, ap: "add", value, to: "team", inSheet: true, ...more });
const bonusOf = (passives: object[], stars = 9) => ownTeamBonus({ element: "CET_FIRE", cls: "CCT_ATTACKER", teamPassives: passives } as unknown as CharacterDef, { stars });

describe("what counts twice", () => {
  it("the transcendence bonus the whole team gets, at the tier reached", () => {
    const hp = [passive("hp", 50, { ap: "rate", minStars: 4 }), passive("hp", 100, { ap: "rate", minStars: 6 })];
    expect([3, 4, 6, 9].map((s) => bonusOf(hp, s))).toEqual([{}, { vsHpPct: 5 }, { vsHpPct: 10 }, { vsHpPct: 10 }]);
    expect(bonusOf([passive("pen", 100), passive("spd", 5), passive("chc", 30), passive("chd", 40), passive("dmg_up", 20)]))
      .toEqual({ vsPen: 10, vsSpd: 5, vsCritRate: 3, vsCritDmg: 4, vsDmg: 2 });
  });
  it("not what others alone get, what isn't on the sheet, or comes from elsewhere", () => {
    expect(bonusOf([
      passive("atk", 100, { ap: "rate", to: "others" }), passive("atk", 100, { ap: "rate", inSheet: undefined }), passive("atk", 100, { ap: "rate", from: "ee" }),
      passive("atk", 100, { ap: "rate", element: "CET_DARK" }), passive("atk", 100, { ap: "rate", when: "x" }), passive("res", 100),
    ])).toEqual({});
  });
  it("the Talisman's main stat, no other piece's and no +15 passive", () => {
    expect(talismanTwice(talisman(line("atkPct", 15)))).toEqual([{ stat: "vsAtkPct", value: 15 }]);
    expect(talismanTwice(talisman(line("eff", 20), { ...line("dmgUp", 100), source: "singularity" }, { ...line("dmgUp", 100), combatOnly: true }))).toEqual([]);
    expect(talismanTwice({ ...talisman(line("atkPct", 15)), slot: "weapon" } as GearPiece)).toEqual([]);
  });
});

describe("in a fight", () => {
  // Skadi: 28 848 HP before the rates, 40 % of transcendence, 588 of Codex.
  const none = { baseValue: 0, evoValue: 0, awakValue: 0, awakPct: 0, transcendPct: 0, codexPct: 0, buffPct: 0, buffValue: 0 };
  const scaling = { atk: none, def: none, eff: none, res: none, hp: { ...none, baseValue: 28848, buffPct: 40 } } as unknown as ScalingMap;
  const baseline = { spd: 100, chc: 0, chd: 150, pen: 0, dmgInc: 0, dmgRed: 0 } as never;
  const def = { element: "CET_FIRE", cls: "CCT_ATTACKER", giftInfusion: 200, trust: { stat: "hp", steps: [[1, 1500]] } } as unknown as CharacterDef;
  const hero = (more: object = {}) => ({ ...def, ...heroFightOf(GAME, { trustExp: 0, stars: 9 } as Character, { ...def, ...more } as CharacterDef, null) }) as TargetHeroDef;
  const prisms = { uid: "r", slot: "chaosReactor", main: [], subs: [], prisms: Array.from({ length: 6 }, () => ({ stat: "hpPct", value: 7.5, content: "BT_STAT_SINGULARITY" })) } as unknown as GearPiece;
  const at = (gift: boolean, who = hero(), pieces = [talisman(line("hpPct", 17.5)), prisms]): { f: FinalStats; dmg: number } => {
    const choice: TargetChoice = { mode: DS, boss: "b", gift };
    const t = resolveTarget(GAME, choice, who)!;
    const f = computeFinalStats(baseline, inFight(scaling, t), pieces.map((p) => withTargetCounted(p, t)), null);
    return { f, dmg: computeCheapRatings(f, "hp", undefined, false, 1, 1, t).dmg };
  };

  it("the HP read in game, the Codex aside, with and without the infusion", () => {
    expect(at(false).f.fight!.hp + 588).toBe(62042);
    expect(at(true).f.fight!.hp + 588).toBe(67353);
  });

  it("the sheet, the CP's stats and a hero without the box ticked don't move", () => {
    const { fight: _a, ...off } = at(false).f, { fight: _b, ...on } = at(true).f;
    expect(on).toEqual(off);
    expect(resolveTarget(GAME, { mode: DS, boss: "b", gift: false }, hero())).not.toHaveProperty("twice");
  });

  it("once transformed, the infusion's damage stays and nothing counts twice", () => {
    const at = (form: boolean, who: TargetHeroDef) => resolveTarget(GAME, { mode: DS, boss: "b", gift: true, ...(form ? { form: true } : {}) }, who)!;
    const transforms = hero({ form: { id: "x" } });
    expect(at(false, transforms).twice).toBeDefined();
    expect(at(true, transforms)).not.toHaveProperty("twice");
    expect(at(true, transforms).rate).toBe(at(false, transforms).rate);
    // A form kept in the choice says nothing about a hero who has none.
    expect(at(true, hero()).twice).toBeDefined();
  });

  it("CHC, CHD, PEN and SPD raise the damage the same way", () => {
    const passives = { teamPassives: [passive("chc", 200), passive("chd", 100), passive("pen", 100), passive("spd", 5)] };
    const off = at(false, hero(passives), []), on = at(true, hero(passives), []);
    expect(on.f.fight!.spd - off.f.fight!.spd).toBe(5);
    // Infusion +20 % DMG; CHC 0 → 20 % at CHD 150 → 160 %, PEN 0 → 10 % on DEF 1000.
    expect(on.dmg / off.dmg).toBeCloseTo((0.8 * 1.2 + 0.2 * 1.8) * (2000 / 1900));
  });
});
