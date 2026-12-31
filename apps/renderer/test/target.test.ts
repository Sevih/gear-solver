// The Optimizer's Target (`lib/solver/target.ts`): a Dimensional Singularity
// boss and its EX Buff. Boss numbers as the site's damage calculator has them;
// the expected damage is worked out by hand from its formula.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BossTargetsTable, GameData, GearPiece } from "@gear-solver/core";
import type { FinalStats } from "../src/lib/composeBuild.js";
import { INITIAL_FILTERS, buildSolveFilters, solverFiltersReducer } from "../src/lib/solver/builderFilters.js";
import { computeCheapRatings } from "../src/lib/solver/ratings.js";
import {
  exOf, passivesAgainst, passivesFor, resolveTarget, sanitizeTarget, targetInForce, targetOfPlace, withCondition, withTargetCounted,
  type TargetChoice, type TargetHeroDef,
} from "../src/lib/solver/target.js";
import { teamSolveScope } from "../src/lib/teams/teamContext.js";
import { moveTeam, type Team } from "../src/lib/teams/teams.js";
import { ContextPanel } from "../src/screens/builder/ContextPanel.js";
import { TargetPanel, targetLabel } from "../src/screens/builder/TargetPanel.js";

const DS = "dimensional-singularity";
const HARSHNA = "60000005", KSAI = "60000002", VI = "60000009";
const tiers = (sss: number, ex: number, dmgRed: number, exBuff: string) => ({
  SSS: { def: sss, dmgRed, offElement: 700 }, EX: { def: ex, dmgRed, offElement: 700, exBuff },
});
const TABLE: BossTargetsTable = { modes: { [DS]: {
  exBuffs: { 3: { value: 2000, element: "CET_EARTH" }, 6: { value: 2000, class: "CCT_RANGER" }, 7: { value: 2000, class: "CCT_ATTACKER" } },
  bosses: {
    [HARSHNA]: { element: "CET_WATER", tiers: tiers(3175, 3373, 2500, "3"), passives: [
      { id: "earth4", effect: "dmg", value: 1500, team: { element: "CET_EARTH", count: 4 } },
      { id: "earth3", effect: "dmg", value: 700, team: { element: "CET_EARTH", count: 3 } },
      { id: "poison", effect: "dmg", value: 1000, state: { en: "Hero has Poison" } },
      { id: "mages", effect: "dmg", value: 80, class: "CCT_ATTACKER", team: { class: "CCT_MAGE", count: 1 }, stacks: 10 },
      { id: "rage", effect: "dmg", value: -400, state: { en: "Boss enraged" } },
    ] },
    [KSAI]: { element: "CET_FIRE", tiers: tiers(3175, 3373, 3500, "6") },
    [VI]: { element: "CET_EARTH", tiers: tiers(2876, 3056, 2500, "7"), passives: [
      { id: "chc", effect: "chc", value: -500 },
      { id: "chd", effect: "crit_dmg", value: -1000 },
      { id: "shield", effect: "dmg", value: -500, unless: "broken" },
      { id: "broken", effect: "dmg", value: 500, state: { en: "Broken" } },
      { id: "rage1", effect: "dmg", value: -400, state: { en: "Boss enraged" } },
      { id: "rage2", effect: "crit_dmg", value: -500, state: { en: "Boss enraged" } },
    ] },
  },
} } };
const GAME = {
  bossTargets: TABLE,
  teamBosses: { modes: [{ id: DS, name: "Dimensional Singularity", icon: "", bosses: [
    { id: HARSHNA, name: "Harshna", element: "water", image: "", windows: [] },
    { id: KSAI, name: "Planet Purification Unit", element: "fire", image: "", windows: [] },
    { id: "gone", name: "A boss without numbers", image: "", windows: [] },
  ] }] },
} as unknown as GameData;

const choice = (boss: string, more: Partial<TargetChoice> = {}): TargetChoice => ({ mode: DS, boss, ...more });
const hero = (element: string, cls = "CCT_ATTACKER", best: "S1" | "S2" | "S3" = "S1"): TargetHeroDef =>
  ({ element, cls, bestSkill: { slot: best, factor: 1000 } }) as unknown as TargetHeroDef;
const stats = (o: Partial<FinalStats> = {}): FinalStats => ({
  atk: 3000, hp: 10000, def: 1000, spd: 100, critRate: 50, critDmg: 250, eff: 0, effRes: 0, dmgUp: 20, dmgReduce: 0, pen: 0, critDmgReduce: 0, ...o,
});
const dmg = (s: FinalStats, t: ReturnType<typeof resolveTarget>, noCrit = false) => computeCheapRatings(s, "atk", undefined, noCrit, 1, 1, t).dmg;

describe("resolveTarget", () => {
  it("the EX Buff is the boss's own unless one, or none, is picked; without one the rank is SSS", () => {
    expect(exOf(TABLE.modes[DS]!, choice(HARSHNA))).toBe("3");
    expect(resolveTarget(GAME, choice(HARSHNA), hero("CET_EARTH"))).toMatchObject({ def: 3373, rate: -0.5, final: 1.2 });
    // Another hero than the buff's: no +200 %, and the element penalty.
    const fire = resolveTarget(GAME, choice(HARSHNA), hero("CET_FIRE"))!;
    expect(fire.rate).toBe(-2.5);
    expect(fire.final).toBeCloseTo(0.8 * 0.3, 12);
    expect(resolveTarget(GAME, choice(HARSHNA, { ex: "7" }), hero("CET_LIGHT"))).toMatchObject({ rate: -0.5, final: expect.closeTo(0.3, 12) });
    expect(resolveTarget(GAME, choice(HARSHNA, { ex: null }), hero("CET_EARTH"))).toMatchObject({ def: 3175, rate: -2.5, final: 1.2 });
  });

  it("no target, an unknown boss or no data: null", () => {
    expect(resolveTarget(GAME, null, hero("CET_EARTH"))).toBeNull();
    expect(resolveTarget(GAME, choice("nope"), hero("CET_EARTH"))).toBeNull();
    expect(resolveTarget({}, choice(HARSHNA), hero("CET_EARTH"))).toBeNull();
  });

  it("team conditions: an exact count with a known team, the player's word without", () => {
    const earth = { element: "CET_EARTH", cls: "CCT_RANGER" }, h = hero("CET_EARTH");
    const rate = (team: Parameters<typeof resolveTarget>[3], on?: Record<string, number>) => resolveTarget(GAME, choice(HARSHNA, on ? { on } : {}), h, team)!.rate;
    expect(rate([h, earth, earth, earth])).toBeCloseTo(1);
    expect(rate([h, earth, earth])).toBeCloseTo(0.2);
    // Four Earth heroes: not « three »; what the player said before counts for nothing.
    expect(rate([h, earth, earth, earth], { earth3: 1 })).toBeCloseTo(1);
    expect(rate(null)).toBeCloseTo(-0.5);
    expect(rate(null, { earth4: 1 })).toBeCloseTo(1);
  });

  it("states and stacks are the player's, held to their maximum; `unless` gives way", () => {
    const h = hero("CET_EARTH"), mage = { element: "CET_DARK", cls: "CCT_MAGE" };
    const rate = (on: Record<string, number>, team: Parameters<typeof resolveTarget>[3] = null) => resolveTarget(GAME, choice(HARSHNA, { on }), h, team)!.rate;
    expect(rate({ poison: 1, rage: 1 })).toBeCloseTo(0.1);
    expect(rate({ mages: 99 })).toBeCloseTo(0.3);
    expect(rate({ mages: 10 }, [h, mage])).toBeCloseTo(0.3);
    expect(rate({ mages: 10 }, [h, mage, mage])).toBeCloseTo(-0.5);
    const vi = (on?: Record<string, number>) => resolveTarget(GAME, choice(VI, on ? { on } : {}), hero("CET_FIRE"))!;
    expect(vi()).toMatchObject({ rate: -1, critRate: -50, critDmg: -1 });
    expect(vi({ broken: 1 }).rate).toBeCloseTo(0);
    expect(passivesFor(TABLE.modes[DS]!, choice(HARSHNA), hero("CET_EARTH", "CCT_MAGE"), null).flatMap((r) => r.passives.map((p) => p.id))).not.toContain("mages");
  });
});

describe("the damage ratings against a target", () => {
  it("each hit has its own 30 % floor, and the boss's DEF its own weight", () => {
    const t = resolveTarget(GAME, choice(KSAI, { ex: null }), hero("CET_WATER"))!;
    // Rate −3.5: normal 1 + 0.2 − 3.5 → 0.3; critical 5 + 0.2 − 3.5 = 1.7.
    const mult = 1.2 * 3000 / (3175 + 1000);
    expect(dmg(stats({ critDmg: 500 }), t)).toBeCloseTo(3000 * mult * (0.5 * 1.7 + 0.5 * 0.3), 6);
    expect(dmg(stats({ critDmg: 500 }), t, true)).toBeCloseTo(3000 * mult * 0.3, 6);
    // Both hits under it (R-253): 0.3 each, never less nor a negative damage.
    expect(dmg(stats({ critDmg: 150 }), t)).toBeCloseTo(3000 * mult * 0.3, 6);
    // 50 % of PEN halves the DEF.
    expect(dmg(stats({ critDmg: 500, pen: 50 }), t) / dmg(stats({ critDmg: 500 }), t)).toBeCloseTo(4175 / (3175 / 2 + 1000), 9);
  });

  it("CHC taken by the boss comes off the raw sum, its overflow included", () => {
    const t = resolveTarget(GAME, choice(VI), hero("CET_FIRE"))!;
    const at = (o: Partial<FinalStats>) => dmg(stats(o), t);
    expect(at({ critRate: 100, critRateUncapped: 130 })).toBeCloseTo(dmg(stats({ critRate: 80 }), { ...t, critRate: 0 }), 9);
    expect(at({ critRate: 40 })).toBeCloseTo(at({ critRate: 10 }), 9);
  });

  it("without a target nothing changes, the target's DMG+ included", () => {
    expect(computeCheapRatings(stats({ vsDmg: 150 }))).toEqual(computeCheapRatings(stats()));
    const t = resolveTarget(GAME, choice(HARSHNA), hero("CET_EARTH"))!;
    const a = computeCheapRatings(stats(), "atk", undefined, false, 1, 1, t), b = computeCheapRatings(stats());
    expect([a.hps, a.ehp, a.ehps]).toEqual([b.hps, b.ehp, b.ehps]);
  });

  it("the best build depends on the boss: CHD where every normal hit is at the floor", () => {
    const chd = stats({ critRate: 80, critDmg: 320, atk: 3000 }), atk = stats({ critRate: 80, critDmg: 240, atk: 3900 });
    const ksai = resolveTarget(GAME, choice(KSAI, { ex: null }), hero("CET_WATER"))!;
    expect(dmg(atk, null)).toBeGreaterThan(dmg(chd, null));
    expect(dmg(stats({ ...chd, critDmg: 420 }), ksai)).toBeGreaterThan(dmg(stats({ ...atk, critDmg: 340 }), ksai));
  });
});

describe("the lines in force against a target", () => {
  const line = (name: string, value: number, more = {}) => ({ stat: "dmgUp", value, percent: true, fromBuff: true, source: "singularity", name, desc: "<color=#F5340E>A</color> …", combatOnly: true, ...more });
  const piece = (...main: unknown[]) => ({ uid: "p", slot: "weapon", main, subs: [] }) as unknown as GearPiece;
  const t = resolveTarget(GAME, choice(HARSHNA), hero("CET_EARTH", "CCT_ATTACKER", "S3"))!;
  // The lines of the buffs put on at launch aside (`launchBuffLines`).
  const statOf = (p: GearPiece) => withTargetCounted(p, t).main.filter((m) => !String(m.stat).startsWith("vsSelf")).map((m) => (m.combatOnly ? null : m.stat));

  it("Singularity, its Ultimate one and the boss's element count; the others and the armor's don't", () => {
    expect(statOf(piece(line("Increased DMG within Dimensional Singularity", 120)))).toEqual(["vsDmg"]);
    expect(statOf(piece(line("Ultimate Skill DMG increases within Dimensional Singularity", 150)))).toEqual(["vsUltDmg"]);
    expect(statOf(piece(line("DMG Increase vs Water", 80)))).toEqual(["vsDmg"]);
    const fire = piece(line("DMG Increase vs Fire", 80)), armor = piece(line("Reduced DMG taken within Dimensional Singularity", 50, { stat: "dmgReduce" }));
    expect(withTargetCounted(fire, t)).toBe(fire);
    expect(withTargetCounted(armor, t)).toBe(armor);
    // A Chaos reactor's line against an element.
    expect(statOf(piece(line("", 10, { source: "option", targetElement: "CET_WATER" }), line("", 10, { source: "option", targetElement: "CET_FIRE" })))).toEqual(["vsDmg", null]);
  });

  it("never changes the inventory's piece, nor anything without a target", () => {
    const p = piece(line("DMG Increase vs Water", 80));
    withTargetCounted(p, t);
    expect(p.main[0]!.combatOnly).toBe(true);
    expect(withTargetCounted(p, null)).toBe(p);
    expect(passivesAgainst([p, undefined], "CET_WATER")).toEqual([{ stat: "dmg", value: 80, family: "DMG Increase vs Water", grade: "A" }]);
  });

  it("the Ultimate's passive counts by what the Ultimate weighs", () => {
    const s = stats({ vsUltDmg: 150 });
    expect(dmg(s, t)).toBeCloseTo(dmg(stats({ vsDmg: 150 }), t), 9);
    expect(dmg(s, resolveTarget(GAME, choice(HARSHNA), hero("CET_EARTH"))!)).toBeCloseTo(dmg(stats(), t), 9);
  });
});

describe("the choice", () => {
  it("one team count at most at a time; 0 drops the condition", () => {
    const table = TABLE.modes[DS]!;
    const a = withCondition(table, choice(HARSHNA, { on: { poison: 1, earth3: 1 } }), "earth4", 1);
    expect(a.on).toEqual({ poison: 1, earth4: 1 });
    expect(withCondition(table, withCondition(table, a, "earth4", 0), "poison", 0)).toEqual(choice(HARSHNA));
  });

  it("the passives of one state are one box", () => {
    const table = TABLE.modes[DS]!, raged = withCondition(table, choice(VI), "rage1", 1);
    expect(raged.on).toEqual({ rage1: 1, rage2: 1 });
    expect(withCondition(table, raged, "rage1", 0)).toEqual(choice(VI));
    expect(passivesFor(table, raged, hero("CET_FIRE"), null).map((r) => r.passives.map((p) => p.id))).toEqual([["chc"], ["chd"], ["shield"], ["broken"], ["rage1", "rage2"]]);
  });

  it("read back from storage; anything else is no target", () => {
    const t = choice(HARSHNA, { ex: null, on: { poison: 1 } });
    expect(sanitizeTarget(JSON.parse(JSON.stringify(t)))).toEqual(t);
    for (const gift of [true, false]) expect(sanitizeTarget({ ...t, gift })).toEqual({ ...t, gift });
    expect(sanitizeTarget({ ...t, gift: 1 })).toEqual(t);
    expect(sanitizeTarget({ ...t, on: { poison: "x", mages: -1 } })).toEqual(choice(HARSHNA, { ex: null }));
    for (const bad of [null, 3, {}, { mode: "chaos-rift", boss: "1" }, { mode: DS }]) expect(sanitizeTarget(bad)).toBeUndefined();
  });

  it("the team's boss unless the member picked one, or none; a moved team forgets the picks", () => {
    const place = targetOfPlace({ mode: DS, boss: KSAI });
    expect(place).toEqual(choice(KSAI));
    expect(targetOfPlace({ mode: "chaos-rift", boss: "1" })).toBeUndefined();
    expect([targetInForce(undefined, place), targetInForce(null, place), targetInForce(choice(HARSHNA), place)]).toEqual([place, null, choice(HARSHNA)]);
    const rule = { exclusion: new Set<string>(), gemReserved: new Set<string>(), talismanMains: new Map<string, string>(), talismanBuffs: [], target: place! };
    const solved = (target: TargetChoice | null | undefined) => {
      const filters = solverFiltersReducer(INITIAL_FILTERS, { type: "setTarget", target });
      const scope = teamSolveScope({ filters, heroPriority: {}, excludedPieceUids: undefined, worklistClaims: undefined, presetHolds: undefined, targetPresetNum: null }, rule);
      return buildSolveFilters(scope.filters).target;
    };
    expect([solved(undefined), solved(null), solved(choice(HARSHNA))]).toEqual([place, undefined, choice(HARSHNA)]);
    const team = { id: "t", name: "T", createdAt: 0, place: { mode: DS, boss: KSAI }, members: [{ heroUid: "a", filters: { ...INITIAL_FILTERS, target: choice(KSAI, { ex: null }) } }] } as unknown as Team;
    expect(moveTeam(team, { mode: DS, boss: HARSHNA }).members[0]!.filters.target).toBeUndefined();
    expect(moveTeam(team, { mode: DS, boss: KSAI }).members[0]!.filters.target).toEqual(choice(KSAI, { ex: null }));
  });
});

describe("TargetPanel", () => {
  it("the final multiplier is the one the best skill gets", () => {
    const shown = (kit?: Parameters<typeof TargetPanel>[0]["kit"]) => /final ×([\d.]+)/.exec(html({ picked: choice(HARSHNA), hero: hero("CET_FIRE"), kit }))![1];
    expect(shown()).toBe("0.24");
    expect(shown({ pen: [], dmg: [], advantage: [{ id: "a" }] })).toBe("1.2");
    expect(shown({ pen: [], dmg: [], advantage: [{ id: "a", skills: ["S3"] }] })).toBe("0.24");
  });

  const html = (p: Partial<Parameters<typeof TargetPanel>[0]>) =>
    renderToStaticMarkup(createElement(TargetPanel, { picked: undefined, hero: hero("CET_EARTH"), team: null, game: GAME, dispatch: () => {}, ...p }));

  const context = (p: Partial<Parameters<typeof ContextPanel>[0]>) =>
    renderToStaticMarkup(createElement(ContextPanel, { buffs: undefined, picked: undefined, hero: hero("CET_EARTH"), team: null, game: GAME, dispatch: () => {}, ...p }));

  it("lists the bosses with numbers, and says so when the data isn't there", () => {
    const out = html({});
    expect(out).toContain("Harshna");
    expect(out).not.toContain("A boss without numbers");
    expect(html({ game: {} })).toContain("The bosses arrive with the game data.");
  });

  it("a count the known team rules out can't be typed, and says why (R-256)", () => {
    const h = hero("CET_EARTH"), mage = { element: "CET_DARK", cls: "CCT_MAGE" };
    const input = (team: Parameters<typeof TargetPanel>[0]["team"]) => {
      const out = context({ picked: choice(HARSHNA, { on: { mages: 4 } }), team });
      return { field: out.match(/<input[^>]*type="number"[^>]*>/)![0], out };
    };
    const ruledOut = input([h, mage, mage]);
    expect(ruledOut.field).toContain("disabled");
    expect(ruledOut.field).toContain('value="0"');
    expect(ruledOut.out).toContain("exactly 1 Mage in the team, per stack — this team has 2");
    expect(input([h]).out).toContain("per stack — this team has none");
    for (const ok of [input([h, mage]), input(null)]) {
      expect(ok.field).not.toContain("disabled");
      expect(ok.field).toContain('value="4"');
    }
  });

  it("warns that a minimum on a damage rating now reads the damage against the boss", () => {
    const mins = { dmg: { min: 90000 }, ehp: { min: 1 } };
    expect(html({ picked: choice(HARSHNA), ratingFilters: mins })).toContain("Your minimum on Damage (Ratings)");
    expect(html({ ratingFilters: mins })).not.toContain("Your minimum on");
    expect(html({ picked: choice(HARSHNA), ratingFilters: { ehp: { min: 1 }, dmg: {} } })).not.toContain("Your minimum on");
  });

  it("shows the picked boss's EX Buffs, conditions and numbers", () => {
    const out = html({ picked: choice(HARSHNA) });
    expect(out).toContain("Earth ★");
    expect(context({ picked: choice(HARSHNA) })).toContain("exactly 4 Earths in the team");
    expect(out).toContain("DEF 3373 · damage rate −50% · final ×1.2");
    expect(targetLabel(GAME, choice(HARSHNA))).toBe("Harshna · EX Earth +200%");
    expect(targetLabel(GAME, choice(HARSHNA, { ex: null }))).toBe("Harshna · no EX Buff");
    expect(targetLabel(GAME, choice("gone"))).toBeNull();
  });
});
