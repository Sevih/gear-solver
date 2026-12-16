/**
 * The rule that picks a build among a solve's results (`lib/solver/pickRule.ts`,
 * demand 6): its class defaults and the pick.
 */
import { describe, expect, it } from "vitest";
import type { Character, GameData } from "@gear-solver/core";
import { defaultRuleOfClass, defaultRuleOfHero, isPickRule, pickByRule } from "../src/lib/solver/pickRule.js";
import type { SolveBuild } from "../src/lib/solver/types.js";

describe("pickRule", () => {
  it("class defaults: Striker, Ranger, Mage → Damage; Defender → EHP; Healer and unknown → Score", () => {
    expect(defaultRuleOfClass("CCT_ATTACKER")).toBe("dmg");
    expect(defaultRuleOfClass("CCT_RANGER")).toBe("dmg");
    expect(defaultRuleOfClass("CCT_MAGE")).toBe("dmg");
    expect(defaultRuleOfClass("CCT_DEFENDER")).toBe("ehp");
    expect(defaultRuleOfClass("CCT_PRIEST")).toBe("score");
    expect(defaultRuleOfClass(null)).toBe("score");
    const game = { characters: { "1": { cls: "CCT_DEFENDER" } } } as unknown as GameData;
    const heroes = [{ uid: "h", charId: 1, fusionCharId: 0 }] as unknown as Character[];
    expect(defaultRuleOfHero(game, heroes, "h")).toBe("ehp");
    expect(defaultRuleOfHero(game, heroes, "gone")).toBe("score");
  });

  it("picks the highest rating, the earlier on a tie, the first for Score; null when empty", () => {
    const b = (id: number, dmg: number, ehps: number) => ({ id, ratings: { dmg, ehps } as SolveBuild["ratings"] });
    const builds = [b(1, 10, 5), b(2, 30, 5), b(3, 30, 9)];
    expect(pickByRule(builds, "dmg")!.id).toBe(2);
    expect(pickByRule(builds, "ehps")!.id).toBe(3);
    expect(pickByRule(builds, "score")!.id).toBe(1);
    expect(pickByRule([], "dmg")).toBeNull();
    expect(isPickRule("ehp")).toBe(true);
    expect(isPickRule("cp")).toBe(false);
  });
});
