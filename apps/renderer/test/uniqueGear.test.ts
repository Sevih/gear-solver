// Optimizer › Unique gear (mock-up validated by sevih 16/12 14:03): one
// panel for Weapon, Accessory and Talisman. Per column the main stats, then
// every unique piece of the hero's class in the game's order — usable first,
// then « owned, not with ‹stat› », then not owned, both greyed; a pick on a
// piece no longer usable shows amber and a click drops it.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GameData, Inventory } from "@gear-solver/core";
import { INITIAL_FILTERS, solverFiltersReducer, type SolverFilters } from "../src/lib/solver/builderFilters.js";
import { fitsMains, uniqueGearCatalog, uniqueGearPickCount, uniqueGearView } from "../src/screens/builder/uniqueGear.js";
import { familyState, spreadFamilyPicks, talismanFamilies } from "../src/lib/solver/talismanFamily.js";
import { UniqueGearPanel } from "../src/screens/builder/UniqueGearPanel.js";

const def = (slot: string, setId: string, name: string, star: number, classLimit: string | null = null) => ({
  slot, setId, name: `${name} `, star, grade: "unique", classLimit, image: `img_${setId}_${star}`, armorSetId: null,
});
const game = {
  equipment: {
    // Weapons: two Striker ones (1006 before 1001 in the table), one Ranger.
    "9": def("weapon", "1006", "Twin B", 6, "CCT_ATTACKER"),
    "4": def("weapon", "1001", "Surefire Greatsword", 5, "CCT_ATTACKER"),
    "604": def("weapon", "1001", "Surefire Greatsword", 6, "CCT_ATTACKER"),
    "6": def("weapon", "1003", "Heartunder's Blade", 6, "CCT_RANGER"),
    "7": def("weapon", "1004", "Anvil", 6, "CCT_ATTACKER"),
    // Accessory: one.
    "20": def("accessory", "2001", "Clock Up", 6, "CCT_ATTACKER"),
    "19": def("accessory", "2001", "Grand Tour", 4, "CCT_ATTACKER"),
    // Talismans: one family over three setIds, then another one.
    "10001": def("ooparts", "3001", "Executioner's Charm", 4),
    "10101": def("ooparts", "3012", "Executioner's Charm", 5),
    "10201": def("ooparts", "3023, 3123", "Executioner's Charm", 6),
    "10002": def("ooparts", "3002", "Gladiator's Charm", 6),
  },
  equipmentPassives: { "604": { name: "Destruction", textByTier: { 4: "Deals more damage." } } },
} as unknown as GameData;
let uid = 0;
const piece = (slot: string, itemId: number, mains: string[], classLimit: string | null = null) =>
  ({ uid: `g${++uid}`, slot, itemId, classLimit, main: mains.map((stat) => ({ stat, value: 1, source: "option" })) });
const inventory = {
  gear: [
    piece("weapon", 604, ["atk", "atkPct"], "CCT_ATTACKER"),
    piece("weapon", 9, ["atk", "hpPct"], "CCT_ATTACKER"),
    piece("weapon", 6, ["atk", "defPct"], "CCT_RANGER"),
    piece("ooparts", 10101, ["critDmg"]),
    piece("ooparts", 10201, ["atkPct"]),
  ],
  characters: [],
} as unknown as Inventory;
const filters = (over: Partial<SolverFilters> = {}): SolverFilters => ({ ...INITIAL_FILTERS, ...over });

describe("uniqueGearCatalog", () => {
  const [weapon, accessory, talisman] = uniqueGearCatalog(inventory, game, "CCT_ATTACKER");

  it("every unique piece of the hero's class, in the game's order, named after its top star", () => {
    expect(weapon!.items.map((i) => [i.keys, i.name, i.image])).toEqual([
      [["1001"], "Surefire Greatsword", "img_1001_6"],
      [["1004"], "Anvil", "img_1004_6"],
      [["1006"], "Twin B", "img_1006_6"],
    ]);
    expect(weapon!.items[0]!.descT4).toBe("Deals more damage.");
    expect(accessory!.items.map((i) => i.name)).toEqual(["Clock Up"]);
  });

  it("a talisman family is one piece over all its stars", () => {
    expect(talisman!.items.map((i) => [i.name, i.keys, i.copies])).toEqual([
      ["Executioner's Charm", ["3001", "3012", "3023, 3123"], [["critDmg"], ["atkPct"]]],
      ["Gladiator's Charm", ["3002"], []],
    ]);
  });

  it("main stats: those seen on the slot, owned = on a piece the hero can wear", () => {
    expect(weapon!.mains.map((m) => [m.key, m.owned])).toEqual([["atkPct", true], ["defPct", false], ["hpPct", true]]);
  });

  it("a picked piece of another class stays listed", () => {
    const [w] = uniqueGearCatalog(inventory, game, "CCT_ATTACKER", { weapon: { "1003": "required" }, accessory: {}, talisman: {} });
    expect(w!.items.map((i) => i.name)).toContain("Heartunder's Blade");
  });
});

describe("uniqueGearView", () => {
  const catalog = uniqueGearCatalog(inventory, game, "CCT_ATTACKER");

  it("usable first, then owned with another main stat, then not owned — each in the game's order", () => {
    const [weapon] = uniqueGearView(catalog, filters({ mainPicks: { weapon: { atkPct: true } } }));
    expect(weapon!.items.map((v) => [v.item.name, v.tier, v.divider])).toEqual([
      ["Surefire Greatsword", 0, null],
      ["Twin B", 1, "Owned, not with ATK%"],
      ["Anvil", 2, "Not owned"],
    ]);
    expect(weapon!.items[1]!.why).toBe("You own it, but not with ATK%");
    expect(weapon!.items[2]!.why).toBe("You don't own an Anvil");
    expect(weapon!.mains.find((m) => m.key === "atkPct")!.state).toBe("wanted");
  });

  it("no main stat picked: every owned piece is usable", () => {
    const [weapon] = uniqueGearView(catalog, filters());
    expect(weapon!.items.map((v) => v.tier)).toEqual([0, 0, 2]);
  });

  it("an excluded main stat: the copies carrying it are left out", () => {
    const [, , talisman] = uniqueGearView(catalog, filters({ mainExcludes: { talisman: { critDmg: true } } }));
    expect(talisman!.items[0]!.usable).toBe(1);
    expect(fitsMains(["critDmg"], {}, { critDmg: true })).toBe(false);
    expect(fitsMains(["atkPct"], { critDmg: true }, {})).toBe(false);
    expect(fitsMains(["atkPct"], {}, {})).toBe(true);
  });

  it("a pick on a piece no longer usable is amber (clickable); a reco's preference never greys out", () => {
    const [weapon, , talisman] = uniqueGearView(catalog, filters({
      mainPicks: { weapon: { atkPct: true } },
      weaponEffectPicks: { "1006": "required" },
      talismanEffectPicks: { "3002": "preferred" },
    }));
    expect(weapon!.items.find((v) => v.item.name === "Twin B")).toMatchObject({ orphan: true, disabled: false });
    expect(weapon!.items.find((v) => v.item.name === "Anvil")).toMatchObject({ orphan: false, disabled: true });
    expect(talisman!.items.find((v) => v.item.name === "Gladiator's Charm")).toMatchObject({ state: "preferred", tier: 2, disabled: false });
  });

  it("a main stat picked but no longer seen stays listed, greyed", () => {
    const [weapon] = uniqueGearView(catalog, filters({ mainExcludes: { weapon: { critRate: true } } }));
    expect(weapon!.mains.at(-1)).toMatchObject({ key: "critRate", owned: false, state: "excluded" });
  });

  it("the button counts main stats and pieces, a talisman family once", () => {
    expect(uniqueGearPickCount(catalog, filters({
      mainPicks: { weapon: { atkPct: true } },
      talismanEffectPicks: { "3001": "required", "3012": "required", "3023, 3123": "required" },
    }))).toBe(2);
  });
});

describe("R-148: a talisman family over its stars", () => {
  const catalog = uniqueGearCatalog(inventory, game, "CCT_ATTACKER");
  const families = talismanFamilies(game.equipment);

  it("the 4★ required, the 6★ owned: the family shows required, its copies usable, and spreads to every star", () => {
    const picks = { "3001": "required" as const };
    const [, , talisman] = uniqueGearView(catalog, filters({ talismanEffectPicks: picks }));
    expect(talisman!.items[0]).toMatchObject({ state: "required", usable: 2, orphan: false });
    expect(spreadFamilyPicks(picks, families)).toEqual({ "3001": "required", "3012": "required", "3023, 3123": "required" });
  });

  it("stars that disagree: required wins over excluded, in the panel and on the next click", () => {
    const picks = { "3001": "excluded" as const, "3023, 3123": "required" as const };
    const [, , talisman] = uniqueGearView(catalog, filters({ talismanEffectPicks: picks }));
    expect(talisman!.items[0]!.state).toBe("required");
    expect(familyState(["excluded", undefined, "required"])).toBe("required");
    expect(familyState(["preferred", "excluded"])).toBe("excluded");
    const f = solverFiltersReducer(filters({ talismanEffectPicks: picks }), { type: "cycleUniquePick", group: "talisman", keys: talisman!.items[0]!.item.keys });
    expect(Object.values(f.talismanEffectPicks)).toEqual(["excluded", "excluded", "excluded"]);
  });

  it("R-150: a piece's other names (lower stars, same effect) for its tooltip", () => {
    const accessory = catalog[1]!;
    expect(accessory.items[0]).toMatchObject({ name: "Clock Up", otherNames: ["Grand Tour"] });
  });
});

describe("R-147: a main stat picked that no piece has", () => {
  it("amber, and a click drops it (wanted → toggleMainPick, excluded → toggleMainExclude)", () => {
    const catalog = uniqueGearCatalog(inventory, game, "CCT_ATTACKER");
    // defPct: seen on the slot (a Ranger's weapon) but on no Striker one.
    const html = renderToStaticMarkup(createElement(UniqueGearPanel, {
      catalog, filters: filters({ mainPicks: { weapon: { defPct: true } }, mainExcludes: { weapon: { critRate: true } } }), heroClass: "CCT_ATTACKER", dispatch: () => {},
    }));
    expect(html).toContain("DEF% — Wanted, but you don&#x27;t own a weapon with DEF% — click to drop it");
    expect(html).toContain("CHC — Excluded, but you don&#x27;t own a weapon with CHC — click to drop it");
    expect(html).toMatch(/aria-label="DEF% — Wanted[^"]*"[^>]*class="[^"]*border-amber/);
    let f = solverFiltersReducer(filters({ mainPicks: { weapon: { defPct: true } } }), { type: "toggleMainPick", slot: "weapon", stat: "defPct" });
    expect(f.mainPicks.weapon).toEqual({});
    f = solverFiltersReducer(filters({ mainExcludes: { weapon: { critRate: true } } }), { type: "toggleMainExclude", slot: "weapon", stat: "critRate" });
    expect(f.mainExcludes.weapon).toEqual({});
  });
});

describe("Unique gear actions", () => {
  it("a talisman family's keys cycle together, from the first one's state", () => {
    const keys = ["3001", "3012", "3023, 3123"];
    let f = solverFiltersReducer(filters({ talismanEffectPicks: { "3012": "preferred" } }), { type: "cycleUniquePick", group: "talisman", keys });
    expect(f.talismanEffectPicks).toEqual({ "3001": "required", "3012": "required", "3023, 3123": "required" });
    f = solverFiltersReducer(f, { type: "cycleUniquePick", group: "talisman", keys });
    expect(Object.values(f.talismanEffectPicks)).toEqual(["excluded", "excluded", "excluded"]);
    f = solverFiltersReducer(f, { type: "clearUniquePick", group: "talisman", keys });
    expect(f.talismanEffectPicks).toEqual({});
  });

  it("Clear drops the main stats and pieces of the three slots only", () => {
    const f = solverFiltersReducer(filters({
      mainPicks: { weapon: { atkPct: true }, helmet: { hp: true } },
      mainExcludes: { talisman: { defPct: true } },
      weaponEffectPicks: { "1001": "required" },
      talismanEffectPicks: { "3001": "preferred" },
    }), { type: "clearUniqueGear" });
    expect(f.mainPicks).toEqual({ helmet: { hp: true } });
    expect(f.mainExcludes).toEqual({});
    expect([f.weaponEffectPicks, f.accessoryEffectPicks, f.talismanEffectPicks]).toEqual([{}, {}, {}]);
  });
});

describe("UniqueGearPanel", () => {
  it("the class in the title, the main stats then the pieces, greyed ones not clickable", () => {
    const catalog = uniqueGearCatalog(inventory, game, "CCT_ATTACKER");
    const html = renderToStaticMarkup(createElement(UniqueGearPanel, {
      catalog, filters: filters({ mainPicks: { weapon: { atkPct: true } } }), heroClass: "CCT_ATTACKER", dispatch: () => {},
    }));
    expect(html).toContain("Unique gear · Striker");
    expect(html).toContain(">Clear<");
    expect(html).toContain('aria-label="Weapon main stat"');
    expect(html.indexOf(">Surefire Greatsword<")).toBeLessThan(html.indexOf("Owned, not with ATK%"));
    expect(html.indexOf("Owned, not with ATK%")).toBeLessThan(html.indexOf(">Twin B<"));
    expect(html).toMatch(/aria-disabled="true"[^>]*aria-label="Anvil — You don&#x27;t own an Anvil"/);
    expect(html).toContain("/img/equipment/img_1001_6.webp");
  });
});
