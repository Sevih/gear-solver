// Optimizer › Chaos (mock-up validated by sevih 16/12 14:03): the reactor
// lines and module effects as two ordered lists. Wanted and available first in
// the order of preference, then the rest available, then, greyed, what no
// available piece carries; the letter is the best rank available to the solve. Dragging (or ↑ / ↓)
// reorders the wanted ones; dropping an unticked one among them ticks it.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChaosModuleOption, GearPiece } from "@gear-solver/core";
import { chaosBestRanks, chaosPanelRows, dropsBelow, orderAfterDrop, orderAfterStep } from "../src/lib/chaos/chaosPanel.js";
import { availableChaos } from "../src/lib/chaos/chaosPick.js";
import { ChaosPanel } from "../src/screens/builder/ChaosPanel.js";

const opt = (classLimit: string, effect: string, desc: string): ChaosModuleOption => ({
  group: "33000", classLimit, effect, level: 1, weight: 1, buffId: "", name: null, desc, combatOnly: true, combatEffects: [],
});
const game = {
  chaosModuleOptions: {
    a: opt("CCT_ATTACKER", "UO_MODULE_ATTACKER_01", "Ultimate +50%"),
    b: opt("CCT_ATTACKER", "UO_MODULE_ATTACKER_02", "Dual Attack +50%"),
    c: opt("CCT_ATTACKER", "UO_MODULE_ATTACKER_03", "Basic Attack +50%"),
    d: opt("CCT_MAGE", "UO_MODULE_MAGE_01", "Mage thing"),
  },
};
const reactor = (uid: string, lines: Array<[string, number, boolean?]>) => ({
  uid, slot: "chaosReactor",
  main: lines.map(([stat, grade, elem]) => ({ stat, value: 10, chaosGrade: grade, ...(elem ? { fromBuff: true, combatOnly: true } : {}) })),
}) as unknown as GearPiece;
const module = (uid: string, effect: string, grade: number) =>
  ({ uid, slot: "chaosModule", main: [], chaosEffect: { effect, grade } }) as unknown as GearPiece;
const gear = [
  reactor("r1", [["atkPct", 5], ["critDmg", 3]]),
  reactor("r2", [["atkPct", 2], ["dmgUp", 1, true]]),
  module("m1", "UO_MODULE_ATTACKER_02", 6),
  module("m2", "UO_MODULE_ATTACKER_02", 4),
  module("m3", "UO_MODULE_ATTACKER_01", 1),
];
const owned = chaosBestRanks(gear);

describe("chaosBestRanks", () => {
  it("the best grade owned per line (ELEM apart) and per module effect", () => {
    expect([...owned.reactor]).toEqual([["atkPct", 2], ["critDmg", 3], ["dmgUp@elem", 1]]);
    expect(owned.module.get("UO_MODULE_ATTACKER_02")).toBe(4);
  });
});

describe("chaosPanelRows", () => {
  const prefs = { reactor: [["critDmg"], ["hpPct"], ["atkPct"]], module: ["UO_MODULE_ATTACKER_02", "UO_MODULE_MAGE_01"] };
  const { lines, modules } = chaosPanelRows(game, "CCT_ATTACKER", prefs, owned);

  it("wanted and owned first in order, then owned, then not owned; the best rank letter", () => {
    expect(lines.slice(0, 3).map((r) => [r.key, r.pos, r.rank?.letter])).toEqual([["critDmg", 1, "S"], ["atkPct", 2, "SS"], ["dmgUp@elem", null, "SSS"]]);
    expect(lines.slice(3).every((r) => !r.available)).toBe(true);
    expect(lines.find((r) => r.key === "hpPct")).toMatchObject({ wanted: true, available: false, orphan: true, pos: null });
    expect(lines.find((r) => r.key === "eff")).toMatchObject({ wanted: false, available: false, orphan: false, rank: null });
  });

  it("module effects of the class; another class's still wanted at the end, in amber", () => {
    expect(modules.map((r) => [r.key, r.pos, r.rank?.letter ?? null, r.orphan])).toEqual([
      ["UO_MODULE_ATTACKER_02", 1, "AAA", false],
      ["UO_MODULE_ATTACKER_01", null, "SSS", false],
      ["UO_MODULE_ATTACKER_03", null, null, false],
      ["UO_MODULE_MAGE_01", null, null, true],
    ]);
    expect(modules.at(-1)!.note).toBe("not this hero's class");
  });

  it("no hero: every class's effects, each naming its class", () => {
    const all = chaosPanelRows(game, null, undefined, owned).modules;
    expect(all.find((r) => r.key === "UO_MODULE_MAGE_01")!.note).toBe("Mage");
  });

  it("a drop reorders the wanted ones, or ticks an unticked one at that place; the unowned wanted stay after", () => {
    expect(orderAfterDrop(lines, "critDmg", "atkPct")).toEqual(["atkPct", "critDmg", "hpPct"]);
    expect(orderAfterDrop(lines, "atkPct", "critDmg")).toEqual(["atkPct", "critDmg", "hpPct"]);
    expect(orderAfterDrop(lines, "dmgUp@elem", "atkPct")).toEqual(["critDmg", "dmgUp@elem", "atkPct", "hpPct"]);
    // Not on an unticked row, nor a row not owned, nor dragging a row not owned.
    expect(orderAfterDrop(lines, "critDmg", "dmgUp@elem")).toBeNull();
    expect(orderAfterDrop(lines, "eff", "critDmg")).toBeNull();
  });

  it("↑ / ↓ move a wanted row one place", () => {
    expect(orderAfterStep(lines, "atkPct", -1)).toEqual(["atkPct", "critDmg", "hpPct"]);
    expect(orderAfterStep(lines, "critDmg", -1)).toBeNull();
    expect(orderAfterStep(lines, "dmgUp@elem", 1)).toBeNull();
  });
});

describe("what the solve may take, not all that is owned (sevih, 17/12)", () => {
  const worn = (p: GearPiece, equippedBy: string) => ({ ...p, equippedBy });
  // The best ATK% reactor and the only DMG+ one are on h2, the best module on h3.
  const stock = [gear[0]!, worn(gear[1]!, "h2"), gear[2]!, worn(gear[3]!, "h3"), gear[4]!];
  const scope = { heroUid: "h1", heroClass: "CCT_ATTACKER", excludedHeroes: [] as string[] };
  const uids = (over: object) => availableChaos(stock, { ...scope, ...over }).map((p) => p.uid);

  it("the pieces by the solve's rules: scope, ranks, excluded heroes and pieces, Worklist claims, class", () => {
    expect(uids({})).toEqual(["r1", "r2", "m1", "m2", "m3"]);
    expect(uids({ equippedScope: "none" })).toEqual(["r1", "m1", "m3"]);
    expect(uids({ equippedScope: "lower", heroPriority: { h1: 2, h2: 1, h3: 3 } })).toEqual(["r1", "m1", "m2", "m3"]);
    expect(uids({ excludedHeroes: ["h2"] })).toEqual(["r1", "m1", "m2", "m3"]);
    expect(uids({ excludedPieceUids: ["m1", "r1"] })).toEqual(["r2", "m2", "m3"]);
    expect(uids({ equippedScope: "none", worklistClaims: { r1: "h2", r2: "h1" } })).toEqual(["r2", "m1", "m3"]);
    expect(availableChaos([{ ...gear[4]!, classLimit: "CCT_MAGE" }], scope)).toEqual([]);
  });

  const available = chaosBestRanks(availableChaos(stock, { ...scope, equippedScope: "none" }));
  const rows = chaosPanelRows(game, "CCT_ATTACKER", { reactor: [["dmgUp@elem"], ["atkPct"]], module: [] }, available, chaosBestRanks(stock));

  it("the letter is the best available, the better one owned kept aside", () => {
    expect(rows.lines[0]).toMatchObject({ key: "atkPct", pos: 1, available: true, rank: { letter: "AA" }, ownedRank: { letter: "SS" } });
    expect(rows.lines.find((r) => r.key === "critDmg")).toMatchObject({ rank: { letter: "S" }, ownedRank: null });
    expect(rows.lines.find((r) => r.key === "dmgUp@elem")).toMatchObject({ available: false, owned: true, orphan: true, pos: null, rank: null, ownedRank: { letter: "SSS" } });
    expect(rows.lines.find((r) => r.key === "eff")).toMatchObject({ available: false, owned: false, ownedRank: null });
  });

  it("the tooltips tell what is owned from what is available", () => {
    const html = renderToStaticMarkup(createElement(ChaosPanel, {
      chaos: { reactor: [["dmgUp@elem"]], module: [] }, game: game as never, heroClass: "CCT_ATTACKER", available, owned: chaosBestRanks(stock), dispatch: () => {},
    }));
    expect(html).toContain("Best available: AA (best owned: SS, not available for this solve) — drag to reorder");
    expect(html).toContain("Wanted, but no reactor with this line is available for this solve (best owned: SSS) — untick to drop it");
    expect(html).toContain("You don&#x27;t own a reactor with this line");
  });
});

describe("R-149: the numbers are the places the solve weighs", () => {
  it("a reco's tied lines share a number", () => {
    const { lines } = chaosPanelRows(game, "CCT_ATTACKER", { reactor: [["critDmg", "atkPct"], ["dmgUp@elem"]], module: [] }, owned);
    expect(lines.slice(0, 3).map((r) => [r.key, r.pos])).toEqual([["critDmg", 1], ["atkPct", 1], ["dmgUp@elem", 2]]);
  });

  it("lines not owned ahead take no place", () => {
    const { lines } = chaosPanelRows(game, "CCT_ATTACKER", { reactor: [["hpPct"], ["eff"], ["critDmg"], ["atkPct"]], module: [] }, owned);
    expect(lines.slice(0, 2).map((r) => [r.key, r.pos])).toEqual([["critDmg", 1], ["atkPct", 2]]);
    expect(lines.filter((r) => r.orphan).map((r) => [r.key, r.pos])).toEqual([["hpPct", null], ["eff", null]]);
  });

  it("R-150: a row moved down lands below its target (the marker goes there), up or unticked in its place", () => {
    const { lines } = chaosPanelRows(game, "CCT_ATTACKER", { reactor: [["critDmg"], ["atkPct"]], module: [] }, owned);
    expect(dropsBelow(lines, "critDmg", "atkPct")).toBe(true);
    expect(dropsBelow(lines, "atkPct", "critDmg")).toBe(false);
    expect(dropsBelow(lines, "dmgUp@elem", "atkPct")).toBe(false);
  });
});

describe("ChaosPanel", () => {
  it("the class in the title, Load reco and Clear, the two lists with their letters", () => {
    const html = renderToStaticMarkup(createElement(ChaosPanel, {
      chaos: { reactor: [["critDmg"]], module: [] }, game: game as never, heroClass: "CCT_ATTACKER", available: owned,
      onLoadReco: () => {}, dispatch: () => {},
    }));
    expect(html).toContain("Chaos · Striker");
    expect(html).toContain(">Load reco<");
    expect(html).toContain(">Clear<");
    expect(html).toContain('aria-label="Reactor lines"');
    expect(html).toContain('aria-label="Module effects"');
    expect(html).toContain('aria-label="Move C.DMG (place 1): arrow up or down"');
    // A line not owned: not draggable, checkbox disabled, a dash for the rank.
    expect(html).toMatch(/draggable="false" title="You don&#x27;t own a reactor with this line"/);
    expect(html).toMatch(/disabled=""[^>]*aria-label="Want EFF"/);
    expect(html).not.toContain("Tier 1");
  });
});
