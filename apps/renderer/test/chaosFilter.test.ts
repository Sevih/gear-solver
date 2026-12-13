// The Chaos section of the Inventory filters (lib/chaos/chaosFilter.ts):
// a piece's `UiChaos`, `matchesChaos` (lines, effects, minimum rank), the
// codec of the new fields, the rule label, the effect pills, and the modal.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GameData, GearPiece } from "@gear-solver/core";
import { toUiPiece } from "../src/design/adapter.js";
import type { DesignRarity } from "../src/design/tokens.js";
import type { QualityTier } from "../src/lib/quality.js";
import {
  chaosEffectPillText, chaosLineToken, chaosTokenLabel, matchesChaos, uiChaosOf, type ChaosCriteria, type UiChaos,
} from "../src/lib/chaos/chaosFilter.js";
import { ruleLabel } from "../src/lib/inventory/scrapRules.js";
import { FILTER_CODEC, activeFilterCount, emptyFilters, matchesFilters, type FilterState } from "../src/screens/inventory/filters.js";

vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  createPortal: (children: unknown) => children,
}));
(globalThis as { document?: unknown }).document ??= { body: null };
(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: () => null, setItem: () => {} };
const { FilterModal, chaosEffectGroups } = await import("../src/screens/inventory/FilterModal.js");

function piece(over: Partial<GearPiece>): GearPiece {
  return {
    uid: "u", itemId: 300000, slot: "chaosReactor", setId: null, armorSetId: null, rarity: "unique", star: null, name: "Chaos Reactor",
    classLimit: null, breakthrough: 0, reforgeCount: 0, enhanceLevel: 0, singularityLevel: 0, ascended: false, locked: false,
    equippedBy: null, main: [], subs: [],
    ...over,
  } as unknown as GearPiece;
}

const reactor = piece({
  main: [
    { stat: "atkPct", value: 20, percent: true, source: "option", chaosGrade: 1 },
    { stat: "critDmg", value: 8, percent: true, source: "option", chaosGrade: 7 },
    { stat: "dmgUp", value: 40, percent: true, fromBuff: true, combatOnly: true, source: "option", targetElement: "CET_FIRE", chaosGrade: 4 },
  ],
} as Partial<GearPiece>);
const module = piece({
  uid: "m", itemId: 310000, slot: "chaosModule", classLimit: "CCT_ATTACKER",
  chaosEffect: { effect: "UO_MODULE_ATTACKER_01", level: 1, grade: 6, name: null, desc: "Ultimate +25%", combatOnly: true },
} as Partial<GearPiece>);

const crit = (over: Partial<ChaosCriteria>): ChaosCriteria => ({
  chaosLines: new Set(), chaosLineMode: "or", chaosEffects: new Set(), chaosMinRank: 0, ...over,
});

describe("uiChaosOf / chaosLineToken", () => {
  it("a reactor: one token per line (an ELEM line with its element), each with its rank", () => {
    expect(uiChaosOf(reactor)).toEqual({
      kind: "reactor", effect: null,
      lines: [{ token: "atkPct", grade: 1 }, { token: "critDmg", grade: 7 }, { token: "dmgUp@CET_FIRE", grade: 4 }],
    });
  });

  it("a module: its effect and rank; any other piece: null", () => {
    expect(uiChaosOf(module)).toEqual({ kind: "module", lines: [], effect: "UO_MODULE_ATTACKER_01", effectGrade: 6 });
    expect(uiChaosOf(piece({ slot: "weapon" }))).toBeNull();
  });

  it("an ELEM line without its element (older tables) reads @elem", () => {
    expect(chaosLineToken({ stat: "dmgReduce", value: 4, percent: true, fromBuff: true, combatOnly: true })).toBe("dmgReduce@elem");
    expect(chaosTokenLabel("dmgReduce@CET_DARK")).toBe("DMG- vs Dark");
    expect(chaosTokenLabel("dmgReduce@elem")).toBe("DMG- vs element");
  });
});

describe("matchesChaos", () => {
  const r = uiChaosOf(reactor)!;
  const m = uiChaosOf(module)!;

  it("inactive: everything passes; active: only Chaos pieces", () => {
    expect(matchesChaos(null, crit({}))).toBe(true);
    expect(matchesChaos(null, crit({ chaosMinRank: 6 }))).toBe(false);
  });

  it("lines pick reactors: any of them, or all in AND mode", () => {
    expect(matchesChaos(r, crit({ chaosLines: new Set(["hpPct", "critDmg"]) }))).toBe(true);
    expect(matchesChaos(r, crit({ chaosLines: new Set(["hpPct", "critDmg"]), chaosLineMode: "and" }))).toBe(false);
    expect(matchesChaos(r, crit({ chaosLines: new Set(["atkPct", "dmgUp@CET_FIRE"]), chaosLineMode: "and" }))).toBe(true);
    expect(matchesChaos(r, crit({ chaosLines: new Set(["dmgUp@CET_WATER"]) }))).toBe(false);
    expect(matchesChaos(m, crit({ chaosLines: new Set(["atkPct"]) }))).toBe(false);
  });

  it("effects pick modules", () => {
    expect(matchesChaos(m, crit({ chaosEffects: new Set(["UO_MODULE_ATTACKER_01"]) }))).toBe(true);
    expect(matchesChaos(m, crit({ chaosEffects: new Set(["UO_MODULE_ATTACKER_02"]) }))).toBe(false);
    expect(matchesChaos(r, crit({ chaosEffects: new Set(["UO_MODULE_ATTACKER_01"]) }))).toBe(false);
  });

  it("lines and effects together: each kind by its own criterion", () => {
    const both = crit({ chaosLines: new Set(["atkPct"]), chaosEffects: new Set(["UO_MODULE_ATTACKER_01"]) });
    expect(matchesChaos(r, both)).toBe(true);
    expect(matchesChaos(m, both)).toBe(true);
  });

  it("the minimum rank applies to the lines picked, or to any line / the effect", () => {
    // critDmg is rank B (7): fails S+ (3); atkPct SSS passes.
    expect(matchesChaos(r, crit({ chaosLines: new Set(["critDmg"]), chaosMinRank: 3 }))).toBe(false);
    expect(matchesChaos(r, crit({ chaosLines: new Set(["critDmg", "atkPct"]), chaosMinRank: 3 }))).toBe(true);
    // AND: every picked line at the rank.
    expect(matchesChaos(r, crit({ chaosLines: new Set(["critDmg", "atkPct"]), chaosLineMode: "and", chaosMinRank: 3 }))).toBe(false);
    // Rank alone: any line of the reactor, the module's effect (A = 6).
    expect(matchesChaos(r, crit({ chaosMinRank: 1 }))).toBe(true);
    expect(matchesChaos(m, crit({ chaosMinRank: 6 }))).toBe(true);
    expect(matchesChaos(m, crit({ chaosMinRank: 3 }))).toBe(false);
  });

  it("an unknown rank fails an active minimum", () => {
    const unranked: UiChaos = { kind: "module", lines: [], effect: "UO_MODULE_ATTACKER_01" };
    expect(matchesChaos(unranked, crit({ chaosMinRank: 6 }))).toBe(false);
    expect(matchesChaos(unranked, crit({ chaosEffects: new Set(["UO_MODULE_ATTACKER_01"]) }))).toBe(true);
  });
});

describe("FilterState: the Chaos fields", () => {
  const ui = toUiPiece(reactor, null);
  const weapon = toUiPiece(piece({ uid: "w", slot: "weapon", star: 6 }), null);

  it("matchesFilters reads them; a non-Chaos piece fails an active section", () => {
    const f: FilterState = { ...emptyFilters(), chaosLines: new Set(["dmgUp@CET_FIRE"]) };
    expect(matchesFilters(ui, f)).toBe(true);
    expect(matchesFilters(weapon, f)).toBe(false);
    expect(matchesFilters(weapon, emptyFilters())).toBe(true);
  });

  it("the codec keeps them; an old or bad value reads the defaults", () => {
    const f: FilterState = { ...emptyFilters(), chaosLines: new Set(["atkPct"]), chaosLineMode: "and", chaosEffects: new Set(["UO_MODULE_MAGE_01"]), chaosMinRank: 3 };
    expect(FILTER_CODEC.deserialize(FILTER_CODEC.serialize!(f))).toEqual(f);
    const old = FILTER_CODEC.deserialize(JSON.stringify({ stars: [6] }));
    expect([old.chaosLines, old.chaosLineMode, old.chaosEffects, old.chaosMinRank]).toEqual([new Set(), "or", new Set(), 0]);
    const bad = FILTER_CODEC.deserialize(JSON.stringify({ chaosLineMode: "xor", chaosMinRank: 5 }));
    expect([bad.chaosLineMode, bad.chaosMinRank]).toEqual(["or", 0]);
  });

  it("counts as one active filter; the rule label names it", () => {
    const f: FilterState = { ...emptyFilters(), chaosLines: new Set(["atkPct", "critDmg"]), chaosEffects: new Set(["UO_MODULE_MAGE_01"]), chaosMinRank: 6 };
    expect(activeFilterCount(f)).toBe(1);
    expect(ruleLabel(f)).toBe("2 lines (any) · 1 module effect · rank A+");
    expect(ruleLabel({ ...emptyFilters(), chaosLines: new Set(["dmgUp@CET_FIRE"]) })).toBe("DMG+ vs Fire");
  });
});

describe("module effect pills", () => {
  it("the game's words, each value turned into X, tags and the final dot dropped", () => {
    expect(chaosEffectPillText("Increases Ultimate Skill damage by <color=#0D99DA>50%</color>.", "E")).toBe("Increases Ultimate Skill damage by X%");
    expect(chaosEffectPillText(null, "UO_MODULE_X")).toBe("UO_MODULE_X");
  });

  const game = {
    chaosModuleOptions: {
      "1": { group: "a", classLimit: "CCT_MAGE", effect: "UO_MODULE_MAGE_01", level: 2, grade: 2, weight: 1, buffId: "", name: null, desc: "Mage <color=#fff>40%</color>.", combatOnly: true, combatEffects: [] },
      "2": { group: "a", classLimit: "CCT_MAGE", effect: "UO_MODULE_MAGE_01", level: 1, grade: 1, weight: 1, buffId: "", name: null, desc: "Mage best <color=#fff>50%</color>.", combatOnly: true, combatEffects: [] },
      "3": { group: "b", classLimit: "CCT_ATTACKER", effect: "UO_MODULE_ATTACKER_01", level: 1, grade: 1, weight: 1, buffId: "", name: null, desc: "Striker <color=#fff>50%</color>.", combatOnly: true, combatEffects: [] },
    },
  } as unknown as Pick<GameData, "chaosModuleOptions">;

  it("grouped by class in the game's order, the strongest row's text; unknown effects under Other", () => {
    expect(chaosEffectGroups(new Set(["UO_MODULE_MAGE_01", "UO_MODULE_ATTACKER_01", "UO_MODULE_NEW"]), game)).toEqual([
      { cls: "Striker", effects: [{ effect: "UO_MODULE_ATTACKER_01", text: "Striker X%", title: "Striker X%" }] },
      { cls: "Mage", effects: [{ effect: "UO_MODULE_MAGE_01", text: "Mage best X%", title: "Mage best X%" }] },
      { cls: "Other", effects: [{ effect: "UO_MODULE_NEW", text: "UO_MODULE_NEW", title: "UO_MODULE_NEW" }] },
    ]);
  });

  function render(current: FilterState, lines: string[], effects: string[]): string {
    return renderToStaticMarkup(createElement(FilterModal, {
      open: true, onClose: () => {}, current, onApply: () => {}, game: game as never,
      availableMains: new Set<string>(), availableSubs: new Set<string>(),
      availableArmorSets: new Map(), availableClasses: new Set<string>(),
      availableStars: new Set<number>(), availableRarities: new Set<DesignRarity>(),
      availableQualities: new Set<QualityTier>(), availableReachable: new Set<QualityTier>(),
      availableChaosLines: new Set(lines), availableChaosEffects: new Set(effects),
      armorSetName: (id: string) => id,
    }));
  }

  it("the modal shows the section only with a Chaos piece in view or a Chaos criterion", () => {
    expect(render(emptyFilters(), [], [])).not.toContain("Chaos (Reactor / Module)");
    const html = render(emptyFilters(), ["critDmg", "atkPct", "dmgUp@CET_FIRE"], ["UO_MODULE_MAGE_01"]);
    expect(html).toContain("Chaos (Reactor / Module)");
    // The game's order: ATK% before C.DMG, ELEM lines last.
    expect(html.indexOf("ATK%")).toBeLessThan(html.indexOf("C.DMG"));
    expect(html.indexOf("C.DMG")).toBeLessThan(html.indexOf("DMG+ vs Fire"));
    expect(html).toContain("Mage best X%");
    for (const label of [">A+<", ">S+<", ">SSS<"]) expect(html).toContain(label);
    const kept = render({ ...emptyFilters(), chaosLines: new Set(["hpPct"]) }, [], []);
    expect(kept).toContain("Chaos (Reactor / Module)");
    expect(kept).toContain('title="No piece in the current view"');
  });
});
