// The Inventory criteria by category (screens/inventory/filters.ts › CRITERIA):
// which slots each speaks of, the active ones left out of a view, and
// `matchesFilters` across Special Gear (Talisman, EE, Reactor, Module); then
// the modal's sections, which follow the slots.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GearPiece, RolledStat } from "@gear-solver/core";
import { toUiPiece, type UiPiece } from "../src/design/adapter.js";
import type { SlotId } from "../src/design/tokens.js";
import {
  CRITERIA, FILTER_CODEC, TAB_SLOTS, activeFilterCount, clearCriteria, criterionSpeaksOf, emptyFilters, matchesFilters, scopeSlots, strayCriteria,
  type CriterionId, type FilterState, type InvTab,
} from "../src/screens/inventory/filters.js";
import { ruleLabel } from "../src/lib/inventory/scrapRules.js";

vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  createPortal: (children: unknown) => children,
}));
(globalThis as { document?: unknown }).document ??= { body: null };
(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: () => null, setItem: () => {} };
const { FilterModal, talismanEffectGroups } = await import("../src/screens/inventory/FilterModal.js");

const raw = (over: Partial<GearPiece>): UiPiece => toUiPiece({
  uid: "u", itemId: 1, slot: "weapon", setId: null, armorSetId: null, rarity: "unique", star: 6, name: "Piece", classLimit: null,
  breakthrough: 0, reforgeCount: 0, enhanceLevel: 0, singularityLevel: 0, ascended: false, locked: false, equippedBy: null, main: [], subs: [], ...over,
} as GearPiece, null);
const main = (stat: string, over = {}) => ({ stat, value: 10, percent: true, source: "option" as const, ...over }) as RolledStat;
const weapon = raw({ main: [main("atkPct")], subs: [{ stat: "spd", value: 3, percent: false, ticks: 3 }] });
const talisman: UiPiece = { ...raw({ slot: "ooparts", main: [main("atkPct")] }), multiTierPassive: { name: "Chain Point Generation: Critical Hit", tiers: [] } };
const ee = raw({ slot: "exclusive", main: [main("dmgUp", { fromBuff: true, targetElement: "CET_FIRE", name: "DMG Increase vs Fire" })] });
const reactor = raw({ slot: "chaosReactor", star: null, main: [main("atkPct", { chaosGrade: 1 })] });
const module: UiPiece = {
  ...raw({ slot: "chaosModule", star: null, chaosEffect: { effect: "UO_X", level: 1, grade: 6, name: null, desc: null, combatOnly: true } } as Partial<GearPiece>),
  classLimit: "Striker",
};
const ALL = { weapon, talisman, ee, reactor, module };
const kept = (over: Partial<FilterState>) =>
  Object.entries(ALL).filter(([, p]) => matchesFilters(p, { ...emptyFilters(), ...over })).map(([k]) => k);

describe("matchesFilters across categories", () => {
  it("nothing active keeps all; a criterion one side has leaves the other out", () => {
    expect(kept({})).toEqual(["weapon", "talisman", "ee", "reactor", "module"]);
    expect(kept({ mains: new Set(["atkPct"]) })).toEqual(["weapon", "talisman"]);
    expect(kept({ stars: new Set([6]) })).toEqual(["weapon", "talisman", "ee"]);
    expect(kept({ chaosLines: new Set(["atkPct"]) })).toEqual(["reactor"]);
    expect(kept({ chaosMinRank: 6 })).toEqual(["reactor", "module"]);
  });

  it("criteria of both sides: each piece by its own", () => {
    expect(kept({ mains: new Set(["atkPct"]), chaosLines: new Set(["atkPct"]) })).toEqual(["weapon", "talisman", "reactor"]);
    expect(kept({ mains: new Set(["hpPct"]), chaosMinRank: 1 })).toEqual(["reactor"]);
  });

  it("a class keeps the modules of it, and the reactors only when picked by line", () => {
    expect(kept({ classes: new Set(["Striker"]) })).toEqual(["module"]);
    expect(kept({ classes: new Set(["Striker"]), chaosLines: new Set(["atkPct"]), chaosEffects: new Set(["UO_X"]) })).toEqual(["reactor", "module"]);
    expect(kept({ classes: new Set(["Mage"]), chaosEffects: new Set(["UO_X"]) })).toEqual([]);
  });

  it("an EE main by element, or whatever the element; a talisman by its effect", () => {
    expect(kept({ mains: new Set(["dmgUp@CET_FIRE"]) })).toEqual(["ee"]);
    expect(kept({ mains: new Set(["dmgUp@CET_DARK"]) })).toEqual([]);
    expect(kept({ mains: new Set(["dmgUp"]) })).toEqual(["ee"]);
    expect(kept({ talismans: new Set(["Chain Point Generation: Critical Hit"]) })).toEqual(["talisman"]);
    expect(kept({ talismans: new Set(["Other"]) })).toEqual([]);
  });

  it("the search reads the words of the card: EE main, sub label", () => {
    expect(kept({ query: "vs fire" })).toEqual(["ee"]);
    expect(kept({ query: "SPD" })).toEqual(["weapon"]);
  });
});

describe("search text", () => {
  it("a module's color tags are neither searchable nor in the way", () => {
    const p = raw({ slot: "chaosModule", star: null, chaosEffect: { effect: "UO_X", level: 1, grade: 6, name: null, desc: "Damage by <color=#0D99DA>50%</color>.", combatOnly: true } } as Partial<GearPiece>);
    expect(p.searchText).toContain("damage by 50%.");
    expect(p.searchText).not.toContain("color");
  });
});

describe("criteria and slots", () => {
  /** Every criterion active. */
  const every: FilterState = {
    ...emptyFilters(), singularityOnly: true, enhanceZero: true, breakthroughZero: true, notReforged: true, stars: new Set([6]), rarities: new Set(["epic"]),
    classes: new Set(["Mage"]), quality: new Set(["good"]), reachable: new Set(["good"]), mains: new Set(["atkPct"]), subs: new Set(["spd"]),
    talismans: new Set(["T"]), passives: new Set(["P"]), passiveMinGrade: "A", chaosLines: new Set(["atkPct"]), chaosEffects: new Set(["UO_X"]), chaosMinRank: 3,
    baseRolls: { op: "gte", lines: [3, null, null, null], not: false }, armorSets: new Set(["1"]),
  };
  const speaks = (...slots: SlotId[]) => (Object.keys(CRITERIA) as CriterionId[]).filter((id) => criterionSpeaksOf(id, slots)).sort();

  it("each kind's list", () => {
    expect(speaks("talisman")).toEqual(["enhanceZero", "mains", "stars", "subs", "talismans"]);
    expect(speaks("exclusive")).toEqual(["enhanceZero", "mains", "subs"]);
    expect(speaks("reactor")).toEqual(["chaosLines", "chaosMinRank", "rarities"]);
    expect(speaks("module")).toEqual(["chaosEffects", "chaosMinRank", "classes", "rarities"]);
    expect(speaks("helmet")).not.toContain("classes");
    expect(speaks("weapon")).not.toContain("armorSets");
    expect(speaks(...TAB_SLOTS.all)).toHaveLength(Object.keys(CRITERIA).length);
  });

  it("the scope is the chips ticked, else the tab's slots", () => {
    expect(scopeSlots("special", new Set())).toEqual(TAB_SLOTS.special);
    expect(scopeSlots("all", new Set(["module"]))).toEqual(["module"]);
  });

  it("clearing every stray criterion leaves the filters that speak of the slots, and nothing else active", () => {
    const f = clearCriteria(every, strayCriteria(every, ["reactor"]));
    expect(f).toEqual({ ...emptyFilters(), rarities: new Set(["epic"]), chaosLines: new Set(["atkPct"]), chaosMinRank: 3 });
    expect(strayCriteria(every, TAB_SLOTS.all)).toEqual([]);
    expect(clearCriteria(every, [])).toBe(every);
    expect(clearCriteria(every, Object.keys(CRITERIA) as CriterionId[])).toEqual(emptyFilters());
  });

  it("the talisman effects are kept by the codec, counted and named", () => {
    const f = { ...emptyFilters(), talismans: new Set(["Chain Point Generation: Critical Hit"]) };
    expect(FILTER_CODEC.deserialize(FILTER_CODEC.serialize!(f))).toEqual(f);
    expect(FILTER_CODEC.deserialize("{}").talismans).toEqual(new Set());
    expect(activeFilterCount(f)).toBe(1);
    expect(ruleLabel(f)).toBe("Chain Point Generation: Critical Hit");
    expect(ruleLabel({ ...emptyFilters(), mains: new Set(["dmgUp@CET_FIRE"]) })).toBe("DMG+ vs Fire");
  });
});

describe("talismanEffectGroups", () => {
  it("by what they give, whichever separator the game wrote", () => {
    expect(talismanEffectGroups(["Chain Point Generation: Critical Hit", "Chain Point Generation - Element Advantage", "Action Point Recovery - Multi-target Hit", "Odd"])).toEqual([
      { gives: "Action Point Recovery", effects: [{ effect: "Action Point Recovery - Multi-target Hit", text: "Multi-target Hit" }] },
      { gives: "Chain Point Generation", effects: [
        { effect: "Chain Point Generation - Element Advantage", text: "Element Advantage" },
        { effect: "Chain Point Generation: Critical Hit", text: "Critical Hit" },
      ] },
      { gives: "Other", effects: [{ effect: "Odd", text: "Odd" }] },
    ]);
  });
});

describe("FilterModal — sections by category", () => {
  const LABELS = [
    "Singularity only", "+0 only", "T0 only", "Not reforged", "Star Level", "Grade", "Class restriction", "Class (Module)", "Quality", "Reachable quality", "Talisman effect",
    "Primary Stat", "Primary Stat (Talisman / EE)", "Secondary Stat", "Secondary Stat / Gems", "Gems", "Gems (Talisman / EE)", "+15 passive",
    "Chaos (Reactor / Module)", "Chaos Reactor", "Chaos Module", "Base rolls", "Set Effect",
  ];
  function render(tab: InvTab, f: Partial<FilterState> = {}): string {
    return renderToStaticMarkup(createElement(FilterModal, {
      open: true, onClose: () => {}, current: { ...emptyFilters(), ...f }, onApply: () => {}, tab,
      availableMains: new Set(["atkPct", "dmgUp", "dmgUp@CET_FIRE"]), mainNames: new Map([["dmgUp@CET_FIRE", "DMG Increase vs Fire"]]),
      availableTalismans: new Set(["Chain Point Generation: Critical Hit"]), availableSubs: new Set(["atkPct"]), availableArmorSets: new Map([["7", "Sharp"]]),
      availableClasses: new Set(["Mage"]), availableStars: new Set([6]), availableRarities: new Set(["legendary" as const]), availableQualities: new Set(["good" as const]),
      availableReachable: new Set(["good" as const]), availablePassives: new Set(["P"]), availableChaosLines: new Set(["atkPct"]), availableChaosEffects: new Set(["UO_X"]),
      armorSetName: (id: string) => id,
    }));
  }
  const sections = (html: string) => LABELS.filter((l) => html.includes(`>${l}</span>`) || html.includes(`>${l}</div>`));

  it("Gear, Special Gear, then one slot", () => {
    expect(sections(render("gear"))).toEqual(["Singularity only", "+0 only", "T0 only", "Not reforged", "Star Level", "Grade", "Class restriction", "Quality",
      "Reachable quality", "Primary Stat", "Secondary Stat", "+15 passive", "Base rolls", "Set Effect"]);
    expect(sections(render("special"))).toEqual(["+0 only", "Star Level", "Grade", "Class (Module)", "Talisman effect", "Primary Stat (Talisman / EE)", "Gems (Talisman / EE)",
      "Chaos (Reactor / Module)"]);
    expect(sections(render("special", { slots: new Set(["talisman"]) }))).toEqual(["+0 only", "Star Level", "Talisman effect", "Primary Stat", "Gems"]);
    expect(sections(render("all", { slots: new Set(["reactor"]) }))).toEqual(["Grade", "Chaos Reactor"]);
    expect(sections(render("all", { slots: new Set(["module"]) }))).toEqual(["Grade", "Class (Module)", "Chaos Module"]);
  });

  it("the EE mains by element, in the game's words, away from the rolled slots", () => {
    expect(render("special")).toContain("DMG Increase vs Fire");
    expect(render("all")).not.toContain("DMG Increase vs Fire");
    expect(render("all", { mains: new Set(["dmgUp@CET_FIRE"]) })).toContain("DMG Increase vs Fire");
  });

  it("an active criterion without a section is named on top, to remove", () => {
    const html = render("special", { quality: new Set(["good"]), stars: new Set([6]) });
    expect(html).toContain("Active, but not for these slots");
    expect(html).toMatch(/title="Remove this filter"[^>]*>Quality ×/);
    expect(html).not.toContain("Star Level ×");
    expect(render("special")).not.toContain("Active, but not for these slots");
  });
});
