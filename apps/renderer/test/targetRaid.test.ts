// The Target on World Boss and Guild Raid bosses (`lib/solver/target.ts`): the
// fights of one boss, the ranks, what the boss gives the team, the Geas. Boss
// numbers as the site's damage calculator has them (client 1.4.23).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BossTargetsTable, GameData, GearPiece } from "@gear-solver/core";
import { computeFinalStats, type FinalStats, type ScalingMap } from "../src/lib/composeBuild.js";
import { launchOf } from "../src/lib/launchBonus.js";
import { countedPassivesOfBuild } from "../src/lib/singularityPassives.js";
import { computeCheapRatings } from "../src/lib/solver/ratings.js";
import {
  againstBoss, bossCounts, fightOf, inFight, passivesAgainst, resolveTarget, sanitizeTarget, targetOfPlace, tierOf, withCondition, withTargetCounted,
  type TargetChoice, type TargetHero, type TargetHeroDef,
} from "../src/lib/solver/target.js";
import { ContextPanel } from "../src/screens/builder/ContextPanel.js";
import { TargetPanel, targetLabel } from "../src/screens/builder/TargetPanel.js";

const WB = "world-boss", GR = "guild-raid";
const VENION = "4086013", RAID = "SYS_GUILD_RAID_S4";
const TABLE: BossTargetsTable = { modes: {
  [WB]: { bosses: {
    // Its first monster has the id of the boss itself.
    4086013: { place: VENION, name: "Walking Fortress Vault Venion", league: "Normal League", phase: 1, element: "CET_LIGHT", tiers: { D: { def: 1806, dmgRed: 39 }, SSS: { def: 3077, dmgRed: 69 } } },
    4086018: { place: VENION, name: "Uncharted Fortress Vault Venion", league: "Extreme League", phase: 2, element: "CET_DARK", tiers: { S: { def: 5000, dmgRed: 110 }, SSS: { def: 7668, dmgRed: 170 } }, passives: [
      { id: "light", effect: "dmg", value: 500, element: "CET_LIGHT" },
      { id: "striker", effect: "crit_dmg", value: 5000, each: { class: "CCT_ATTACKER", max: 4 } },
      { id: "mage", effect: "atk", value: 1250, each: { class: "CCT_MAGE", max: 4 } },
      { id: "edge", effect: "advantage" },
      { id: "aoe", effect: "dmg", value: 200, range: "all" },
    ] },
    4086012: { place: "4086007", name: "Glorious Sentinel", league: "Extreme League", phase: 2, element: "CET_LIGHT", tiers: { SSS: { def: 7668, dmgRed: 170 } }, passives: [
      { id: "s123", effect: "dmg", value: -700, skills: ["S1", "S2", "S3"] },
      { id: "wall", effect: "dmg", value: -99999, element: "CET_FIRE" },
      { id: "def", effect: "def", value: -500, state: { en: "Boss DEF down" }, needs: { class: "CCT_DEFENDER" } },
      { id: "debuffs", effect: "dmg", value: 300, per: "target_debuffs" },
      { id: "new", effect: "dmg", value: 999, phaseOfTheMoon: 1 } as never,
    ] },
  } },
  [GR]: { bosses: {
    SEASON4_MAIN: { place: RAID, name: "Gornolf", role: "main", element: "CET_LIGHT", tiers: { 1: { def: 3000, dmgRed: 100 }, 10: { def: 4753, dmgRed: 201 } },
      passives: [{ id: "lose", effect: "dmg", value: -500, when: "disadvantage" }, { id: "win", effect: "dmg", value: 300, when: "advantage" }, { id: "rage", effect: "dmg", value: -400, state: { en: "Boss enraged" } }],
      geas: [
        { id: "94", desc: { en: "Per Dark Ally, reduces Boss DEF by 25%" }, passives: [{ id: "g94", effect: "def", value: -250, each: { element: "CET_DARK", max: 4 } }] },
        { id: "72", desc: { en: "Effectiveness +75" }, passives: [{ id: "g72", effect: "eff_flat", value: 75 }] },
        { id: "76", desc: { en: "Mage PEN" }, passives: [{ id: "g76", effect: "pen", value: 400, class: "CCT_MAGE" }] },
        { id: "35", desc: { en: "DEF +30%" }, passives: [{ id: "geis_def_up_2", effect: "def", value: 300 }] },
        { id: "81", desc: { en: "+30% boss DEF" }, passives: [{ id: "geis_def_up_2", effect: "def", value: 300 }] },
        { id: "99", desc: { en: "Rage more" }, passives: [{ id: "g99", effect: "crit_dmg", value: -100, state: { en: "Boss enraged" } }] },
      ] },
    SEASON4_SUB1: { place: RAID, name: "Ex-78", role: "sub", element: "CET_DARK", tiers: { 5: { def: 5738, dmgRed: 120 } } },
  } },
} };
const GAME = {
  bossTargets: TABLE,
  teamBosses: { modes: [
    { id: WB, name: "World Boss", icon: "", bosses: [{ id: VENION, name: "Walking Fortress Vault Venion", element: "light", image: "", windows: [] }, { id: "4086007", name: "Primordial Sentinel", image: "", windows: [] }] },
    { id: GR, name: "Guild Raid", icon: "", bosses: [{ id: RAID, name: "The Frost Legion", image: "", windows: [] }] },
  ] },
} as unknown as GameData;

const m = (element: string, cls = "CCT_ATTACKER"): TargetHero => ({ element, cls });
const hero = (element: string, cls = "CCT_ATTACKER", range: "ALL" | "SINGLE" = "SINGLE", burst?: 1): TargetHeroDef =>
  ({ element, cls, bestSkill: { slot: "S3", ...(burst ? { burst } : {}), factor: 1000 }, attackRange: { S1: range, S2: range, S3: range, B1: range } }) as unknown as TargetHeroDef;
const wb = (boss: string, more: Partial<TargetChoice> = {}): TargetChoice => ({ mode: WB, boss, ...more });
const gr = (more: Partial<TargetChoice> = {}): TargetChoice => ({ mode: GR, boss: RAID, ...more });
const stats = (o: Partial<FinalStats> = {}): FinalStats => ({
  atk: 3000, hp: 10000, def: 1000, spd: 100, critRate: 0, critDmg: 250, eff: 0, effRes: 0, dmgUp: 0, dmgReduce: 0, pen: 0, critDmgReduce: 0, ...o,
});
const KIT = { pen: [], dmg: [], advantage: [] };

describe("a team passive per debuff on the boss", () => {
  const ember = { ...m("CET_FIRE"), debuffDmg: 50 }, choice = (n: number) => wb(VENION, { on: { "count:targetDebuffs": n } });
  const dmg = (h: TargetHeroDef, team: TargetHero[] | null, n: number) => launchOf(KIT, h, resolveTarget(GAME, choice(n), h, team))?.dmg ?? 0;
  it("counts for every member as many times as the Target says, nothing without her", () => {
    const h = hero("CET_FIRE");
    expect(dmg(h, [m("CET_FIRE"), ember], 4)).toBeCloseTo(0.2);
    expect(dmg(h, [m("CET_FIRE"), ember], 0)).toBe(0);
    expect(dmg(h, [m("CET_FIRE")], 4)).toBe(0);
    expect(dmg(h, null, 4)).toBe(0);
  });
  it("counts once for the bearer, in a team or alone", () => {
    const h = { ...hero("CET_FIRE"), debuffDmg: 50 };
    expect(dmg(h, null, 4)).toBeCloseTo(0.2);
    expect(dmg(h, [ember, m("CET_FIRE")], 4)).toBeCloseTo(0.2);
  });
  it("the boss's own, only for the element it asks for: advantage or disadvantage", () => {
    const boss = { ...TABLE.modes[GR]!.bosses.SEASON4_SUB1!, element: "CET_EARTH", passives: [{ id: "edge", effect: "dmg", value: 300, per: "target_debuffs", when: "advantage" }] } as never;
    const ids = (element: string, more: object = {}) => bossCounts({ ...(boss as object), ...more } as never, { on: {} }, m(element)).map((c) => c.id);
    expect([ids("CET_FIRE"), ids("CET_WATER"), ids("CET_EARTH")]).toEqual([["edge"], [], []]);
    // An advantage the boss gives is one.
    expect(ids("CET_WATER", { passives: [...(boss as { passives: object[] }).passives, { id: "given", effect: "advantage" }] })).toEqual(["edge"]);
  });
  it("the Target asks for the number", () => {
    const html = (team: TargetHero[]) => renderToStaticMarkup(createElement(ContextPanel, { ofTeam: undefined, picked: choice(0), hero: hero("CET_FIRE"), kit: KIT, team, game: GAME, set: () => {}, dispatch: () => {} } as never));
    expect(html([m("CET_FIRE"), ember])).toContain("per debuff on the boss");
    expect(html([m("CET_FIRE")])).not.toContain("per debuff on the boss");
  });
});

describe("the fights of a boss", () => {
  it("the last phase of the hardest league, or the raid's main boss, at its last rank, unless picked", () => {
    const t = TABLE.modes[WB]!, r = TABLE.modes[GR]!;
    expect(fightOf(t, wb(VENION))!.key).toBe("4086018");
    expect(fightOf(t, wb(VENION, { fight: "4086013" }))!.key).toBe("4086013");
    expect(fightOf(r, gr())!.key).toBe("SEASON4_MAIN");
    expect(fightOf(r, gr({ fight: "SEASON4_SUB1" }))!.key).toBe("SEASON4_SUB1");
    // Another boss's fight, or one that is gone: the default.
    expect(fightOf(t, wb(VENION, { fight: "4086012" }))!.key).toBe("4086018");
    expect(tierOf(r.bosses.SEASON4_MAIN!, {})).toBe("10");
    expect(resolveTarget(GAME, gr({ tier: "1" }), hero("CET_FIRE"))!.def).toBe(3000);
    expect(resolveTarget(GAME, gr({ tier: "99" }), hero("CET_FIRE"))!.def).toBe(4753);
    expect(resolveTarget(GAME, wb("nope"), hero("CET_FIRE"))).toBeNull();
  });

  it("no element penalty but the 0.8", () => {
    const final = (el: string) => resolveTarget(GAME, gr(), hero(el))!.final;
    expect([final("CET_FIRE"), final("CET_DARK")]).toEqual([1, 1.2]);
  });

  it("a team placed at a boss gives it as a target", () => {
    expect(targetOfPlace({ mode: WB, boss: VENION })).toEqual(wb(VENION));
    expect(targetOfPlace({ mode: GR, boss: RAID })).toEqual(gr());
  });
});

describe("what the boss does to the damage", () => {
  it("a bonus per Striker and per Mage goes to every hero, the hero counted", () => {
    const h = hero("CET_WATER"), team = [h, m("CET_FIRE"), m("CET_FIRE", "CCT_MAGE"), m("CET_FIRE", "CCT_PRIEST")];
    expect(resolveTarget(GAME, wb(VENION), h, team)).toMatchObject({ critDmg: 10, bonus: { vsAtkPct: 125 } });
    // Without a team, the hero alone, or what the player says; never past the maximum.
    const at = (on?: Record<string, number>) => resolveTarget(GAME, wb(VENION, on ? { on } : {}), h)!;
    expect(at().critDmg).toBe(5);
    expect(at({ striker: 3, mage: 9 })).toMatchObject({ critDmg: 15, bonus: { vsAtkPct: 500 } });
  });

  it("the element advantage it gives everyone", () => {
    expect(resolveTarget(GAME, wb(VENION), hero("CET_FIRE"))).toMatchObject({ final: 1.2 });
    expect(resolveTarget(GAME, wb(VENION), hero("CET_FIRE"))!.forced).toBeUndefined();
  });

  it("damage of some attacks only: by name, or by the enemies they hit", () => {
    const dmgOf = (c: TargetChoice, h: TargetHeroDef) => launchOf(KIT, h, resolveTarget(GAME, c, h))?.dmg ?? 0;
    expect(dmgOf(wb(VENION), hero("CET_FIRE", "CCT_MAGE", "ALL"))).toBeCloseTo(0.2);
    expect(dmgOf(wb(VENION), hero("CET_FIRE"))).toBe(0);
    expect(dmgOf(wb("4086007"), hero("CET_DARK"))).toBeCloseTo(-0.7);
    expect(dmgOf(wb("4086007"), hero("CET_DARK", "CCT_MAGE", "ALL", 1))).toBe(0);
    // Per debuff on the boss: the count the Target asks, and those of the attack.
    expect(dmgOf(wb("4086007", { on: { "count:targetDebuffs": 3 } }), hero("CET_DARK"))).toBeCloseTo(0.2);
    const h = hero("CET_DARK"), t = resolveTarget(GAME, wb("4086007"), h);
    expect(launchOf({ ...KIT, ownDebuffs: { S3: ["BT_DOT_BURN"] } } as never, h, t)!.dmg).toBeCloseTo(-0.4);
  });

  it("a hero it shuts out hits at the 30 % floor; a passive with an unknown field is left out", () => {
    const at = (el: string) => { const h = hero(el), t = resolveTarget(GAME, wb("4086007"), h)!; return { t, dmg: computeCheapRatings(stats(), "atk", undefined, false, 1, 1, t, launchOf(KIT, h, t)).dmg }; };
    const base = 3000 * 3000 / 8668;
    expect(at("CET_FIRE").dmg).toBeCloseTo(base * 0.3, 6);
    expect(at("CET_DARK").t.rate).toBeCloseTo(-0.17);
  });

  it("a state that needs a Defender counts with one, or without a known team", () => {
    const h = hero("CET_DARK"), c = withCondition(TABLE.modes[WB]!, wb("4086007"), "def", 1);
    const def = (team: TargetHero[] | null) => resolveTarget(GAME, c, h, team)!.def;
    expect([def(null), def([h, m("CET_FIRE", "CCT_DEFENDER")]), def([h])]).toEqual([3834, 3834, 7668]);
    expect(resolveTarget(GAME, wb("4086007"), h)!.def).toBe(7668);
  });

  it("by how the elements stand, an attack that always has the advantage included", () => {
    const rate = (el: string) => resolveTarget(GAME, gr(), hero(el))!.rate;
    expect(rate("CET_FIRE")).toBeCloseTo(-0.201);
    expect(rate("CET_DARK")).toBeCloseTo(0.099);
    expect(resolveTarget(GAME, gr(), hero("CET_FIRE"))!.forced).toMatchObject({ rate: 0.3, mult: 1.2 });
  });
});

describe("what the team or the build decides", () => {
  const SHORT = { id: "eff", effect: "dmg", value: -1000, state: { en: "Effectiveness no higher than the target's" } } as const;
  const ONE = { id: "one", effect: "dmg", value: 1000, state: { en: "All heroes share the same element" } } as const;
  const game = (eff?: number) => ({ ...GAME, bossTargets: { modes: { [GR]: { bosses: {
    SEASON3_MAIN: { place: RAID, name: "Epsilon", role: "main", element: "CET_EARTH", uncounted: [{ element: "CET_DARK", what: { en: "damage held at 1000 a turn" } }],
      tiers: { 10: { def: 2000, dmgRed: 0, ...(eff ? { eff } : {}) } }, passives: [SHORT, ONE, { id: "BID_BREAK_1_4", effect: "dmg", value: 1000, state: { en: "Boss broken" }, turns: 3 }] },
  } } } } }) as unknown as GameData;
  const h = hero("CET_DARK");

  it("the Effectiveness of each build against the boss's", () => {
    const t = resolveTarget(game(167), gr(), h)!, dmg = (eff: number) => computeCheapRatings(stats({ dmgUp: 100, eff }), "atk", undefined, true, 1, 1, t).dmg;
    expect(t.effShort).toBe(-1);
    expect(dmg(168) / dmg(167)).toBeCloseTo(2);
    // The boss's is unknown: the player says.
    expect(resolveTarget(game(), gr(), h)!.effShort).toBeUndefined();
    expect(resolveTarget(game(), gr({ on: { eff: 1 } }), h)!.rate).toBe(-1);
  });

  it("one element in a known team, a box without one", () => {
    const rate = (team: TargetHero[] | null, on?: Record<string, number>) => resolveTarget(game(167), gr(on ? { on } : {}), h, team)!.rate;
    expect([rate([h, m("CET_DARK")]), rate([h, m("CET_FIRE")], { one: 1 }), rate(null), rate(null, { one: 1 })]).toEqual([1, 0, 0, 1]);
  });

  it("a CHC cut by a share, past 100 % too: at −100 % no hit crits, the best one included", () => {
    const at = (value: number) => {
      const g = { ...GAME, bossTargets: { modes: { [WB]: { bosses: { 1: { place: VENION, element: "CET_WATER", tiers: { S: { def: 2000, dmgRed: 0 } }, passives: [{ id: "c", effect: "chc_rate", value, class: "CCT_ATTACKER" }] } } } } } } as unknown as GameData;
      return computeCheapRatings(stats({ critRate: 100, critRateUncapped: 160 }), "atk", undefined, false, 1, 1, resolveTarget(g, wb(VENION), h));
    };
    expect(at(-1000)).toMatchObject({ dmg: 3000, mcd: 3000 });
    // 160 % halved: 80 %.
    expect(at(-500).dmg).toBeCloseTo(3000 * (0.8 * 2.5 + 0.2));
    expect(at(-500).mcd).toBeCloseTo(7500);
  });

  it("the boss is broken whatever the id of its passive", () => {
    expect(resolveTarget(game(167), gr(), h)!.broken).toBe(false);
    expect(resolveTarget(game(167), gr({ on: { BID_BREAK_1_4: 1 } }), h)).toMatchObject({ broken: true, rate: 1 });
  });

  it("the panel says which the build decides, and what isn't counted for this hero", () => {
    const html = (who: TargetHeroDef) => renderToStaticMarkup(createElement(TargetPanel, { picked: gr(), hero: who, team: null, game: game(167), dispatch: () => {} }));
    const context = renderToStaticMarkup(createElement(ContextPanel, { buffs: undefined, picked: gr(), hero: h, team: null, game: game(167), dispatch: () => {} }));
    expect(context).toContain("by build");
    expect(context).toContain("Boss broken, for 3 turns");
    expect(html(h)).toContain("Not counted: damage held at 1000 a turn");
    expect(html(hero("CET_FIRE"))).not.toContain("Not counted: damage held");
  });
});

describe("data older or newer than the app", () => {
  const html = (game: GameData, o: { picked?: TargetChoice; ofTeam?: TargetChoice }, who = hero("CET_DARK")) =>
    renderToStaticMarkup(createElement(TargetPanel, { picked: o.picked, ofTeam: o.ofTeam, hero: who, team: null, game, dispatch: () => {} }));

  it("a team placed at a boss the Target doesn't know yet: the modes it knows, no target", () => {
    const DS = "dimensional-singularity";
    const old = { bossTargets: { modes: { [DS]: { exBuffs: {}, bosses: { 1: { element: "CET_FIRE", tiers: { SSS: { def: 1, dmgRed: 0 } } } } } } },
      teamBosses: { modes: [...GAME.teamBosses!.modes, { id: DS, name: "Dimensional Singularity", icon: "", bosses: [{ id: "1", name: "Belial", image: "", windows: [] }] }] } } as unknown as GameData;
    for (const o of [{ ofTeam: wb(VENION) }, { picked: wb(VENION) }]) {
      expect(html(old, o)).toContain("Belial");
      expect(html(old, o)).not.toContain("The bosses arrive with the game data.");
    }
    expect(html(old, { ofTeam: wb(VENION) })).not.toMatch(/no target|The boss the team is placed at/);
    // Known, it is the team's.
    expect(html(GAME, { ofTeam: wb(VENION) })).toContain("The boss the team is placed at");
  });

  it("a passive or a Geas it can't read is said, for the heroes it concerns", () => {
    expect(html(GAME, { picked: wb("4086007") })).toContain("Not counted: 1 effect of this boss");
    expect(html(GAME, { picked: wb(VENION) })).not.toContain("Not counted:");
    const main = TABLE.modes[GR]!.bosses.SEASON4_MAIN!;
    const odd = { id: "7", desc: { en: "Odd one" }, passives: [{ id: "g7", effect: "gauge", value: 1, element: "CET_DARK" } as never] };
    const game = { ...GAME, bossTargets: { modes: { [GR]: { bosses: { SEASON4_MAIN: { ...main, geas: [...main.geas!, odd] } } } } } } as unknown as GameData;
    expect(html(game, { picked: gr() }).match(/not counted, or only in part/g)).toHaveLength(1);
    expect(html(game, { picked: gr() }, hero("CET_FIRE"))).not.toContain("not counted, or only in part");
  });
});

describe("Geas", () => {
  it("count once taken; two of one buff count once; a class's only for it", () => {
    const h = hero("CET_DARK", "CCT_MAGE"), team = [h, m("CET_DARK"), m("CET_FIRE")];
    const at = (geas?: string[], who = h) => resolveTarget(GAME, gr(geas ? { geas } : {}), who, team)!;
    expect(at().def).toBe(4753);
    expect(at(["94"]).def).toBeCloseTo(4753 / 2);
    expect(at(["35", "81"]).def).toBeCloseTo(4753 * 1.3);
    expect(at(["72", "76"]).bonus).toEqual({ vsEff: 75, vsPen: 40 });
    expect(at(["76"], hero("CET_DARK")).bonus).toBeUndefined();
    // On the main boss only.
    expect(resolveTarget(GAME, gr({ fight: "SEASON4_SUB1", geas: ["94"] }), h, team)!.def).toBe(5738);
  });

  it("one taken after its state was ticked shares the box", () => {
    const raged = withCondition(TABLE.modes[GR]!, gr(), "rage", 1);
    expect(resolveTarget(GAME, { ...raged, geas: ["99"] }, hero("CET_FIRE"))).toMatchObject({ critDmg: -0.1, rate: expect.closeTo(-0.601, 9) });
  });

  it("the stats they give feed the fight's, never the sheet", () => {
    const scaling = Object.fromEntries(["atk", "def", "hp", "eff", "res"].map((k) => [k, { baseValue: 1000, evoValue: 0, awakValue: 0, awakPct: 0, transcendPct: 0, codexPct: 0, buffPct: 0, buffValue: 0 }])) as unknown as ScalingMap;
    const base = { spd: 100, chc: 0, chd: 150, pen: 0, dmgInc: 0, dmgRed: 0 };
    const t = resolveTarget(GAME, gr({ geas: ["72", "76"] }), hero("CET_DARK", "CCT_MAGE"))!;
    const out = computeFinalStats(base, inFight(scaling, t), [], GAME), plain = computeFinalStats(base, scaling, [], GAME);
    expect(out).toMatchObject({ eff: plain.eff, pen: plain.pen, vsPen: 40 });
    expect(out.fight!.eff).toBe(plain.eff + 75);
  });
});

describe("the pieces", () => {
  const main = (name: string) => ({ stat: "dmgUp", value: 100, percent: true, fromBuff: true, source: "singularity", name, desc: "<color=#F5340E>A</color> …", combatOnly: true });
  const piece = (o: object) => ({ uid: "p", slot: "weapon", main: [], subs: [], ...o }) as unknown as GearPiece;
  const DS_DMG = "Increased DMG within Dimensional Singularity";
  const t = resolveTarget(GAME, wb(VENION), hero("CET_LIGHT"))!;

  it("Dimensional Singularity's +15 passives do nothing there, asked for or not; the element's count", () => {
    const ds = piece({ main: [main(DS_DMG)] }), dark = piece({ main: [main("DMG Increase vs Dark")] });
    expect(withTargetCounted(ds, t)).toBe(ds);
    expect(withTargetCounted(dark, t).main[0]!.stat).toBe("vsDmg");
    expect(passivesAgainst([ds, dark], "CET_DARK", false).map((p) => p.family)).toEqual(["DMG Increase vs Dark"]);
    const picks = { weapon: { [DS_DMG]: { state: "required" } } };
    expect(countedPassivesOfBuild([ds], picks, "CET_DARK", false)).toEqual([]);
    expect(countedPassivesOfBuild([ds], picks, "CET_DARK")).toHaveLength(1);
  });

  it("the Astral Prisms are World Boss's in World Boss, none in Guild Raid", () => {
    const p = piece({ prisms: [{ content: "BT_STAT_WORLD_BOSS", stat: "atkPct", value: 5 }, { content: "BT_STAT_SINGULARITY", stat: "atkPct", value: 9 }] });
    expect(withTargetCounted(p, t).main.map((l) => [l.stat, l.value])).toEqual([["vsAtkPct", 5]]);
    expect(withTargetCounted(p, resolveTarget(GAME, gr(), hero("CET_LIGHT"))!)).toBe(p);
  });
});

describe("the choice", () => {
  it("read back from storage; another fight keeps what concerns the hero", () => {
    const c = gr({ fight: "SEASON4_MAIN", tier: "3", geas: ["94"], on: { rage: 1, own: 2 } });
    expect(sanitizeTarget(JSON.parse(JSON.stringify(c)))).toEqual(c);
    expect(sanitizeTarget({ ...gr(), tier: 3, geas: [4, ""], fight: "" })).toEqual(gr());
    expect(againstBoss(c, RAID, ["own"], { fight: "SEASON4_SUB1" })).toEqual(gr({ fight: "SEASON4_SUB1", on: { own: 2 } }));
    expect(againstBoss(c, VENION, [], { mode: WB })).toEqual(wb(VENION));
  });

  it("the panels: modes, fights, ranks, Geas; the conditions in Context", () => {
    const html = (picked: TargetChoice, team: TargetHero[] | null = null, h = hero("CET_DARK")) =>
      renderToStaticMarkup(createElement(ContextPanel, { buffs: undefined, picked, hero: h, team, game: GAME, dispatch: () => {} }));
    const raid = renderToStaticMarkup(createElement(TargetPanel, { picked: gr({ geas: ["94"] }), hero: hero("CET_DARK"), team: null, game: GAME, dispatch: () => {} }));
    for (const s of ["per Dark in the team, this hero included", "+30% DMG"]) expect(html(gr({ geas: ["94"] }))).toContain(s);
    for (const s of ["World Boss", "Guild Raid", "Main boss: Gornolf", "Sub-boss: Ex-78", "Per Dark Ally", "Stage"]) expect(raid).toContain(s);
    expect(raid).not.toContain("EX Buff</div>");
    const sentinel = html(wb("4086007"), [m("CET_DARK")]);
    expect(sentinel).toContain("only with a Defender in the team");
    expect(sentinel).toContain("per debuff on the boss");
    expect(sentinel).toContain("on S1, S2, S3");
    expect(html(wb("4086007"), null, hero("CET_FIRE"))).toContain("held at its 30% floor");
    expect(targetLabel(GAME, gr({ geas: ["94"] }))).toBe("Gornolf · stage 10 · 1 Geas");
    expect(targetLabel(GAME, wb(VENION))).toBe("Walking Fortress Vault Venion · Extreme League · rank SSS");
  });
});
