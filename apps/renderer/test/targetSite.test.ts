// The Target read here against the site's damage calculator: its full engine's
// results on the 15 bosses (20/12), for teams of one to four and the stacks,
// states and EX Buffs the player can say. Frozen: the table is the one of that
// day, so new game data never turns this red — a change of the model does.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { BossTargetsTable } from "@gear-solver/core";
import type { FinalStats } from "../src/lib/composeBuild.js";
import type { DmgRate } from "../src/lib/dmgRate.js";
import { computeCheapRatings } from "../src/lib/solver/ratings.js";
import { passivesFor, resolveTarget, type TargetChoice, type TargetHeroDef } from "../src/lib/solver/target.js";

interface Case {
  boss: string;
  /** As `TargetChoice.ex`. */
  ex?: string | null;
  /** `[element, class]`, the hero first. */
  team: [string, string][];
  on?: Record<string, number>;
  /** The hero with no boss at all, ‰: rate of a normal hit, of a critical one, CHC. */
  bare: [number, number, number];
  /** PEN of the hero's kit, ‰. */
  pen?: number;
  /** Second stat the hero's kit turns into damage. */
  sec?: DmgRate[];
  /** Against the boss: both rates (30 % at least), DEF, CHC in ‰, then the final factor (element). */
  site: [number, number, number, number, number];
}
const { table, cases } = JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/target-site.json", import.meta.url)), "utf-8")) as { table: BossTargetsTable; cases: Case[] };
const mode = table.modes["dimensional-singularity"]!;

const choiceOf = (c: Case): TargetChoice => ({ mode: "dimensional-singularity", boss: c.boss, ...(c.ex !== undefined ? { ex: c.ex } : {}), ...(c.on ? { on: c.on } : {}) });
const teamOf = (c: Case) => c.team.map(([el, cls]) => ({ element: `CET_${el}`, cls: `CCT_${cls}` }));

function statsOf({ bare: [normal, crit, chc], pen = 0, sec }: Case): FinalStats {
  // What the second stat brings is in the bare rates: out of DMG+, the ratings add it back.
  const bonus = sec ? Math.min(chc, 1000) * sec[0]!.ratio : 0;
  return {
    atk: 5000, def: 1, hp: 1, spd: 1, critRate: Math.min(chc / 10, 100), critRateUncapped: chc / 10, critDmg: (crit - normal + 1000) / 10,
    eff: 0, effRes: 0, dmgUp: (normal - 1000 - bonus) / 10, dmgReduce: 0, pen: pen / 10, critDmgReduce: 0,
  };
}

describe("Target — same damage as the site's calculator", () => {
  it.each(Object.keys(mode.bosses))("boss %s", (boss) => {
    const own = cases.filter((c) => c.boss === boss);
    expect(own.length).toBeGreaterThan(0);
    for (const c of own) {
      const team = teamOf(c), [normal, crit, def, chc, final] = c.site, p = chc / 1000;
      const target = resolveTarget({ bossTargets: table }, choiceOf(c), team[0] as TargetHeroDef, team);
      const site = 5000 * 3000 / (1000 + def * (1 - (c.pen ?? 0) / 1000)) * final * (p * crit + (1 - p) * normal) / 1000;
      const ours = computeCheapRatings(statsOf(c), "atk", c.sec, false, 1, 1, target).dmg;
      expect(ours / site, JSON.stringify(c)).toBeCloseTo(1, 9);
    }
  });

  it("covers each team count met, one too few and one too many, and stacks past their maximum", () => {
    const seen = new Set<string>();
    for (const c of cases) {
      const team = teamOf(c);
      for (const { passives: [p] } of passivesFor(mode, choiceOf(c), team[0]!, team)) {
        if (!p.team) continue;
        const n = team.filter((m) => (p.team!.element ? m.element === p.team!.element : m.cls === p.team!.class)).length;
        seen.add(`${c.boss} ${p.id} ${Math.sign(n - p.team.count)}`);
        if (p.stacks && n === p.team.count && (c.on?.[p.id] ?? 0) > p.stacks) seen.add(`${c.boss} ${p.id} past`);
      }
    }
    for (const [boss, b] of Object.entries(mode.bosses)) {
      for (const p of b.passives ?? []) {
        if (!p.team) continue;
        // Four heroes at most: no « one too many » for a count of four.
        for (const s of p.team.count === 4 ? [-1, 0] : [-1, 0, 1]) expect(seen, `${boss} ${p.id} ${s}`).toContain(`${boss} ${p.id} ${s}`);
        if (p.stacks) expect(seen).toContain(`${boss} ${p.id} past`);
      }
    }
  });
});
