// World Boss and Guild Raid targets against the site's damage calculator: its
// full engine's damage on every fight (22/12), at random ranks, teams, attacks,
// states and Geas. Out: a team with a Fire hero against Drakhan, who strengthens
// their buffs (`BossTarget.uncounted`). Frozen like `targetSite.test.ts`: only a change of the model
// turns this red.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { BossTargetsTable } from "@gear-solver/core";
import type { FinalStats } from "../src/lib/composeBuild.js";
import { launchOf } from "../src/lib/launchBonus.js";
import { computeCheapRatings } from "../src/lib/solver/ratings.js";
import { fightsOf, hasAdvantage, passivesOf, resolveTarget, type TargetChoice, type TargetHeroDef } from "../src/lib/solver/target.js";

interface Case {
  mode: "world-boss" | "guild-raid"; fight: string; tier: string; geas?: string[];
  /** `[element, class]`, the hero first. */
  team: [string, string][];
  skill: string; range: string; on?: Record<string, number>;
  /** The hero's Effectiveness is no higher than the boss's. */
  short?: 1;
  /** The hero without the boss: rate of a normal hit, of a critical one, CHC, PEN (‰), ATK, HP, DEF, EFF. */
  bare: number[];
  /** A normal hit and a critical one on a 2000 DEF enemy, then on the boss. */
  dmg: [number, number, number, number];
  /** Against the boss: CHC, ATK, HP, DEF, EFF; null for a stat the hero's kit has on
   *  the sheet already, which the boss's % then doesn't read whole. */
  site: [number, number, ...(number | null)[]];
}
const { table, cases } = JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/target-raid-site.json", import.meta.url)), "utf-8")) as { table: BossTargetsTable; cases: Case[] };
const bossOf = (c: Case) => table.modes[c.mode]!.bosses[c.fight]!;

function run(c: Case) {
  const boss = bossOf(c);
  const team = c.team.map(([el, cls]) => ({ element: `CET_${el}`, cls: `CCT_${cls}` }));
  const burst = c.skill[0] === "B" ? Number(c.skill[1]) : 0;
  const hero = { ...team[0]!, bestSkill: { slot: burst ? "S2" : c.skill, ...(burst ? { burst } : {}), factor: 1000 }, attackRange: { [c.skill]: c.range } } as unknown as TargetHeroDef;
  const choice: TargetChoice = { mode: c.mode, boss: boss.place!, fight: c.fight, tier: c.tier, ...(c.geas ? { geas: c.geas } : {}), ...(c.on ? { on: c.on } : {}) };
  const target = resolveTarget({ bossTargets: table }, choice, hero, team)!;
  const launch = launchOf({ pen: [], dmg: [], advantage: [] }, hero, target);
  const [normal, crit, chc, pen, atk, hp, def, eff] = c.bare as [number, number, number, number, number, number, number, number];
  const plus = target.bonus ?? {};
  const stat = (bare: number, sheet: number, pct = 0) => Math.max(0, bare + (sheet * pct) / 100);
  const fight = { atk: stat(atk, 1e7, plus.vsAtkPct), hp: stat(hp, 20000, plus.vsHpPct), def: stat(def, 5000, plus.vsDefPct), spd: 1, eff: Math.max(0, Math.trunc(((200 + (plus.vsEff ?? 0)) * (eff * 5 + 10 * (plus.vsEffPct ?? 0))) / 1000)) };
  // The tested boss compares it: on the side the case says.
  const s: FinalStats = {
    ...fight, eff: c.short ? 0 : 1e6, critRate: 0, critRateUncapped: chc / 10, critDmg: (crit - normal + 1000) / 10, effRes: 0,
    dmgUp: (normal - 1000) / 10, dmgReduce: 0, pen: pen / 10, critDmgReduce: 0, ...(plus.vsPen ? { vsPen: plus.vsPen } : {}),
  };
  const ratings = computeCheapRatings(s, "atk", undefined, false, 1, 1, target, launch);
  // On the bare enemy, the same hero: what turns the site's damage into ours.
  const el = hasAdvantage(team[0]!.element, boss.element) ? 1.2 : hasAdvantage(boss.element, team[0]!.element!) && !["CET_LIGHT", "CET_DARK"].includes(boss.element) ? 0.8 : 1;
  const unit = (n: number, rate: number) => (atk * (Math.max(300, rate) / 1000) * el * 3000) / (1000 + 2000 * (1 - pen / 1000)) / n;
  const p = Math.max(0, Math.min(c.site[0], 1000)) / 1000;
  const site = { normal: c.dmg[2] * unit(c.dmg[0], normal), crit: c.dmg[3] * unit(c.dmg[1], crit) };
  return { ours: ratings, site: { mcd: site.crit, normal: site.normal, dmg: p * site.crit + (1 - p) * site.normal }, fight, target };
}

describe("World Boss and Guild Raid — same damage as the site's calculator", () => {
  it.each(Object.entries(table.modes).flatMap(([mode, t]) => Object.keys(t.bosses).map((k) => [mode, k] as const)))("%s %s", (mode, fight) => {
    const own = cases.filter((c) => c.mode === mode && c.fight === fight);
    expect(own.length).toBeGreaterThan(0);
    for (const c of own) {
      const { ours, site, fight: f, target } = run(c), said = JSON.stringify(c);
      // The site cuts the boss's DEF to a whole number.
      // A hero who can't crit there: our best hit is a normal one, the site still shows a critical.
      const never = (target.critFactor ?? 0) <= -1;
      if (never) expect(c.site[0], said).toBe(0);
      expect(ours.mcd / (never ? site.normal : site.mcd), said).toBeCloseTo(1, 3);
      expect(ours.dmg / site.dmg, said).toBeCloseTo(1, 3);
      for (const [mine, theirs] of [[f.atk, c.site[1]], [f.hp, c.site[2]], [f.def, c.site[3]], [f.eff, c.site[4]]]) if (theirs != null) expect(Math.abs(mine! - theirs), said).toBeLessThanOrEqual(1);
    }
  });

  it("covers each state and each Geas, on and off", () => {
    for (const { bosses } of Object.values(table.modes)) for (const [key, b] of Object.entries(bosses)) for (const g of b.geas ?? []) {
      const own = cases.filter((c) => c.fight === key);
      expect(own.some((c) => c.geas?.includes(g.id)), `${key} ${g.id}`).toBe(true);
      expect(own.some((c) => !c.geas?.includes(g.id)), `${key} ${g.id}`).toBe(true);
    }
    for (const id of new Set(cases.flatMap((c) => bossOf(c).passives ?? []).filter((p) => p.state && !/same element|no higher/.test(p.state.en)).map((p) => p.id))) {
      const own = cases.filter((c) => bossOf(c).passives?.some((p) => p.id === id));
      expect(own.some((c) => c.on?.[id]), id).toBe(true);
      expect(own.some((c) => !c.on?.[id]), id).toBe(true);
    }
    expect(new Set(cases.filter((c) => c.mode === "guild-raid").map((c) => c.short))).toEqual(new Set([1, undefined]));
  });

  it("every passive and Geas of the data is read", () => {
    for (const { bosses } of Object.values(table.modes)) for (const [key, b] of Object.entries(bosses)) {
      const geas = (b.geas ?? []).map((g) => g.id);
      const ids = new Set([...(b.passives ?? []), ...(b.geas ?? []).flatMap((g) => g.passives)].map((p) => p.id));
      expect(new Set(passivesOf(b, { geas }).map((p) => p.id)), key).toEqual(ids);
    }
    expect(fightsOf(table.modes["world-boss"], "4086031")).toHaveLength(6);
  });
});
