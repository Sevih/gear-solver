/**
 * Heroes that can't crit (`lib/solver/noCrit.ts`): their score ignores the
 * crit weights, the Priority panel says so.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Character, GameData } from "@gear-solver/core";
import { hasScorePriority, heroCannotCrit, scorePriority, scoreRecoPriority, withScorePriority } from "../src/lib/solver/noCrit.js";
import { computeScore } from "../src/lib/solver/ratings.js";
import type { FinalStats } from "../src/lib/composeBuild.js";
import { SubstatPriorityPanel } from "../src/screens/builder/SubstatPriorityPanel.js";

const game = { characters: { "1": { noCrit: true }, "2": {} } } as unknown as Pick<GameData, "characters">;
const hero = (uid: string, charId: number) => ({ uid, charId, fusionCharId: 0 }) as unknown as Character;
const heroes = [hero("rhona", 1), hero("other", 2)];

describe("heroCannotCrit", () => {
  it("reads the hero's noCrit; false without a hero or data", () => {
    expect(heroCannotCrit(game, heroes, "rhona")).toBe(true);
    expect(heroCannotCrit(game, heroes, "other")).toBe(false);
    expect(heroCannotCrit(game, heroes, null)).toBe(false);
    expect(heroCannotCrit(null, heroes, "rhona")).toBe(false);
  });
});

describe("scorePriority", () => {
  const p = { atk: 3, critRate: 2, critDmg: 2, spd: 1 };
  it("drops the crit weights of a hero that can't crit, keeps the rest", () => {
    expect(scorePriority(p, true)).toEqual({ atk: 3, spd: 1 });
    expect(p.critRate).toBe(2);
  });
  it("the same object otherwise", () => {
    expect(scorePriority(p, false)).toBe(p);
    const noCritWeights = { atk: 3 };
    expect(scorePriority(noCritWeights, true)).toBe(noCritWeights);
  });
  it("crit chance no longer moves the score", () => {
    const s = (critRate: number) => ({ atk: 3000, critRate, critDmg: 150 }) as unknown as FinalStats;
    const pr = scorePriority(p, true);
    expect(computeScore(s(20), pr)).toBe(computeScore(s(100), pr));
    expect(computeScore(s(20), p)).toBeLessThan(computeScore(s(100), p));
  });
  it("withScorePriority keeps the stat filters", () => {
    const f = { priority: { critRate: 2 }, statFilters: { critRate: { min: 50 } } };
    expect(withScorePriority(f, true)).toEqual({ priority: {}, statFilters: { critRate: { min: 50 } } });
  });
});

describe("hasScorePriority (R-142)", () => {
  it("a priority on crit alone is none for a hero that can't crit: SOLVE then takes the reco or goes by CP", () => {
    expect(hasScorePriority({ critRate: 3, critDmg: 2 }, true)).toBe(false);
    expect(hasScorePriority({ critRate: 3, critDmg: 2 }, false)).toBe(true);
    expect(hasScorePriority({ critRate: 3, atkPct: 1 }, true)).toBe(true);
    expect(hasScorePriority(null, false)).toBe(false);
    expect(scoreRecoPriority({ critDmg: 2 }, true)).toBeNull();
    expect(scoreRecoPriority({ critDmg: 2, atk: 1 }, true)).toEqual({ critDmg: 2, atk: 1 });
    expect(scoreRecoPriority(null, false)).toBeNull();
  });
});

describe("Priority panel", () => {
  const html = (noCrit: boolean) => renderToStaticMarkup(createElement(SubstatPriorityPanel, { priority: { critRate: 2 }, topPct: 50, dispatch: () => {}, noCrit }));
  it("says a hero can't crit, its CHC and CHD rows greyed", () => {
    expect(html(true)).toContain("Can&#x27;t crit: CHC and CHD don&#x27;t count in the score");
    expect(html(true).match(/Can&#x27;t crit: ignored by the score/g)).toHaveLength(2);
    expect(html(false)).not.toContain("Can&#x27;t crit");
  });
});
