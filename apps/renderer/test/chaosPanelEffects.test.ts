import { describe, expect, it } from "vitest";
import type { ChaosModuleOption } from "@gear-solver/core";
import { moduleEffectsOfClass, reactorTierOf, REACTOR_TOKENS } from "../src/lib/chaos/chaosPrefs.js";

const opt = (classLimit: string, effect: string, level: number, desc: string): ChaosModuleOption => ({
  group: "33000", classLimit, effect, level, weight: 1, buffId: "", name: null, desc, combatOnly: true, combatEffects: [],
});

describe("Chaos panel helpers", () => {
  const game = {
    chaosModuleOptions: {
      a: opt("CCT_ATTACKER", "UO_MODULE_ATTACKER_02", 2, "lvl 2"),
      b: opt("CCT_ATTACKER", "UO_MODULE_ATTACKER_02", 1, "lvl 1"),
      c: opt("CCT_ATTACKER", "UO_MODULE_ATTACKER_01", 1, "atk 1"),
      d: opt("CCT_MAGE", "UO_MODULE_MAGE_01", 1, "mage 1"),
    },
  };

  it("module effects of a class, once each, in the text of their best level", () => {
    expect(moduleEffectsOfClass(game, "CCT_ATTACKER")).toEqual([
      { effect: "UO_MODULE_ATTACKER_01", classLimit: "CCT_ATTACKER", desc: "atk 1" },
      { effect: "UO_MODULE_ATTACKER_02", classLimit: "CCT_ATTACKER", desc: "lvl 1" },
    ]);
    expect(moduleEffectsOfClass(game, null).map((o) => o.effect)).toContain("UO_MODULE_MAGE_01");
    expect(moduleEffectsOfClass(null, "CCT_MAGE")).toEqual([]);
  });

  it("every reactor line is offered, ELEM lines last; a token's tier is read back", () => {
    expect(REACTOR_TOKENS.slice(-2)).toEqual(["dmgUp@elem", "dmgReduce@elem"]);
    expect(REACTOR_TOKENS).toHaveLength(11);
    const prefs = { reactor: [["atkPct"], ["eff", "critDmg"]], module: [] };
    expect(reactorTierOf(prefs, "critDmg")).toBe(1);
    expect(reactorTierOf(prefs, "hpPct")).toBeNull();
    expect(reactorTierOf(undefined, "atkPct")).toBeNull();
  });
});
