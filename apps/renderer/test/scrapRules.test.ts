// Gear › Scrap's filter rules (lib/inventory/scrapRules.ts): the union of
// the rules (`matchesAnyRule`), their session codec (`RULES_CODEC`: an array,
// the one-filter object format, the default when empty), the chip label
// (`ruleLabel`) and the pure list updates.
import { beforeEach, describe, expect, it } from "vitest";
import { parseGearPiece, type RawItem } from "@gear-solver/core";
import { toUiPiece, type UiPiece } from "../src/design/adapter.js";
import { FILTER_CODEC, emptyFilters, matchesFilters, type FilterState } from "../src/screens/inventory/filters.js";
import { SCRAP_5, SCRAP_6, SCRAP_NON_LEGENDARY, SCRAP_REACTOR_ELEMENT, SCRAP_TALISMAN_5 } from "../src/lib/storage/inventoryFilterPresets.js";
import { rulesCodec, matchesScrap, addRule, clampRuleIndex, matchesAnyRule, removeRule, ruleLabel, setRule } from "../src/lib/inventory/scrapRules.js";

// RULES_CODEC's default reads the Scrap default: an empty localStorage → the built-in.
beforeEach(() => {
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem: () => {} };
});

/** A wire item whose sub lines carry these base stages (BaseLevel = stage - 1). */
const item = (stages: number[]): RawItem => ({
  ItemUID: "1", CharUID: "0", ItemID: 0, Exp: 0, BreakLimitLevel: 0, Quantity: 1, SmeltingCount: 0, IsLock: 0,
  SelectSubOptionNum: 0, SingularityOptionID: 0, SingularityStep: 0, SingularityLevel: 0, OptionList: [],
  SubOptionList: stages.map((st, i) => ({ OptionID: 160001 + i, BaseLevel: st - 1, Level: st - 1 })),
} as RawItem);
const piece = (stars: number, stages: number[]): UiPiece => ({
  ...toUiPiece(parseGearPiece(item(stages))),
  slot: "helmet", stars, enhance: 0, bt: 0, reforge: { n: 0, max: 5 }, status: "free",
});

// The two rules of the request: 6★ that lack three lines at base 3+, and every 5★.
const sixNot333: FilterState = { ...emptyFilters(), stars: new Set([6]), baseRolls: { op: "gte", lines: [3, 3, 3, null], not: true } };
const five: FilterState = { ...emptyFilters(), stars: new Set([5]) };

const RULES_CODEC = rulesCodec("gear");

describe("matchesAnyRule", () => {
  it("shows a piece passing either rule, hides one passing neither", () => {
    const rules = [sixNot333, five];
    expect(matchesAnyRule(piece(6, [3, 3, 2]), rules)).toBe(true);
    expect(matchesAnyRule(piece(5, [2, 2, 1]), rules)).toBe(true);
    expect(matchesAnyRule(piece(5, [4, 4, 4, 4]), rules)).toBe(true);
    expect(matchesAnyRule(piece(6, [3, 3, 3]), rules)).toBe(false);
    expect(matchesAnyRule(piece(6, [4, 4, 4, 4]), rules)).toBe(false);
  });

  it("no rule, or a rule with nothing picked, offers no piece", () => {
    for (const p of [piece(5, [1]), piece(6, [4, 4])]) {
      expect(matchesAnyRule(p, [])).toBe(false);
      expect(matchesAnyRule(p, [emptyFilters()])).toBe(false);
      expect(matchesAnyRule(p, [emptyFilters(), five])).toBe(p.stars === 5);
    }
  });

  it("one rule is matchesFilters", () => {
    for (const p of [piece(6, [3, 3, 2]), piece(6, [3, 3, 3]), piece(5, [2, 2, 1])]) {
      expect(matchesAnyRule(p, [sixNot333])).toBe(matchesFilters(p, sixNot333));
    }
  });
});

describe("matchesScrap: each list judges its own category", () => {
  const talisman = (over: Partial<UiPiece> = {}): UiPiece => ({
    ...piece(5, []), slot: "talisman", locked: false, gemSlots: [{ unlocked: true, gem: null }], ...over,
  });
  /** A reactor by its lines: `dmgUp@CET_FIRE:7` = that token at OptionGrade 7. */
  const reactor = (lines: string[], over: Partial<UiPiece> = {}): UiPiece => ({
    ...piece(0, []), slot: "reactor", locked: false, gemSlots: null,
    chaos: { kind: "reactor", effect: null, lines: lines.map((l) => { const [token, g] = l.split(":"); return { token: token!, ...(g ? { grade: Number(g) } : {}) }; }) }, ...over,
  });
  const unequipped: FilterState = { ...emptyFilters(), showEquipped: false };
  const special = [SCRAP_TALISMAN_5.filters(), SCRAP_REACTOR_ELEMENT.filters()];

  it("a rule never reaches the other category, nor an EE", () => {
    const ee = talisman({ slot: "exclusive" });
    for (const p of [talisman(), reactor(["atkPct:1"]), ee]) expect(matchesScrap(p, { gear: [unequipped], special: [] })).toBe(false);
    expect(matchesScrap(piece(6, [1]), { gear: [], special: [unequipped] })).toBe(false);
    expect(matchesScrap(piece(6, [1]), { gear: [unequipped], special: [] })).toBe(true);
    expect(matchesScrap(talisman(), { gear: [], special: [unequipped] })).toBe(true);
    expect(matchesScrap(ee, { gear: [unequipped], special: [unequipped, { ...emptyFilters(), slots: new Set(["exclusive"]) }] })).toBe(false);
  });

  it("Scrap 5★ talismans: 5★, +0, no gem, unequipped, unlocked", () => {
    const offered = (p: UiPiece) => matchesScrap(p, { gear: [], special });
    expect(offered(talisman())).toBe(true);
    const gem = { type: "ATK", level: 1, stat: "atk", percent: false, value: 1 };
    for (const over of [{ stars: 6 }, { enhance: 1 }, { locked: true }, { status: "equipped" }, { gemSlots: [{ unlocked: true, gem }] }] as Partial<UiPiece>[]) {
      expect(offered(talisman(over)), JSON.stringify(over)).toBe(false);
    }
  });

  it("Scrap element reactors: element lines only, every one below A (6)", () => {
    const offered = (lines: string[], over = {}) => matchesScrap(reactor(lines, over), { gear: [], special });
    expect(offered(["dmgUp@CET_FIRE:7", "dmgReduce@CET_DARK:10"])).toBe(true);
    expect(offered(["dmgUp@CET_FIRE:7"])).toBe(true);
    // One line at A or better keeps it; so does a normal stat, or a rank unknown.
    expect(offered(["dmgUp@CET_FIRE:6", "dmgReduce@CET_DARK:10"])).toBe(false);
    expect(offered(["dmgUp@CET_FIRE:1", "dmgReduce@CET_DARK:10"])).toBe(false);
    expect(offered(["dmgUp@CET_FIRE:7", "atkPct:10"])).toBe(false);
    expect(offered(["dmgUp@CET_FIRE:7", "dmgUp:10"])).toBe(false);
    expect(offered(["dmgUp@CET_FIRE:7", "dmgReduce@CET_DARK"])).toBe(false);
    expect(offered([])).toBe(false);
    expect(offered(["dmgUp@CET_FIRE:7"], { locked: true })).toBe(false);
    expect(offered(["dmgUp@CET_FIRE:7"], { status: "equipped" })).toBe(false);
  });
});

describe("RULES_CODEC", () => {
  it("round-trips an array, Sets included", () => {
    const rules = [sixNot333, { ...five, query: "ring", subMode: "and" as const }];
    const back = RULES_CODEC.deserialize(RULES_CODEC.serialize(rules));
    expect(back).toEqual(rules);
    expect(back[0]!.stars).toBeInstanceOf(Set);
  });

  it("reads a single object (the one-filter format) as one rule", () => {
    expect(RULES_CODEC.deserialize(FILTER_CODEC.serialize!(five))).toEqual([five]);
  });

  it("an empty list stays empty", () => {
    expect(RULES_CODEC.deserialize("[]")).toEqual([]);
  });

  it("Special Gear's default: 5★ talismans, then element reactors", () => {
    expect(rulesCodec("special").deserialize("{")).toEqual([SCRAP_TALISMAN_5.filters(), SCRAP_REACTOR_ELEMENT.filters()]);
    expect(rulesCodec("special").deserialize("{").map(ruleLabel)).toEqual([
      "Talisman · 5★ · unequipped · unlocked · +0 · no gems", "Reactor · only element lines, none A+ · unequipped · unlocked",
    ]);
  });

  it("unreadable or holding no object → the default rules", () => {
    for (const raw of ["", "{", "[1, null]", "42"]) {
      expect(RULES_CODEC.deserialize(raw), raw).toEqual([SCRAP_5.filters(), SCRAP_6.filters(), SCRAP_NON_LEGENDARY.filters()]);
    }
  });
});

describe("ruleLabel", () => {
  it("names only what is active, in order", () => {
    expect(ruleLabel(SCRAP_5.filters())).toBe("5★ · unequipped · +0 · T0 · not reforged");
    expect(ruleLabel(SCRAP_6.filters())).toBe("6★ · not ≥ 3/3/3/X · unequipped · +0 · T0 · not reforged");
    expect(ruleLabel(SCRAP_NON_LEGENDARY.filters())).toBe("Normal Superior Epic · unequipped · +0 · T0 · not reforged");
    expect(ruleLabel(emptyFilters())).toBe("New rule");
    expect(ruleLabel({ ...emptyFilters(), slots: new Set(["helmet"]) })).toBe("Any piece");
    expect(ruleLabel({ ...emptyFilters(), slots: new Set(["module"]) })).toBe("Module");
    expect(ruleLabel(five)).toBe("5★");
  });

  it("one stat by name, several by count, the search last", () => {
    const f: FilterState = {
      ...emptyFilters(),
      rarities: new Set(["legendary", "epic"]),
      quality: new Set(["good", "poor"]),
      mains: new Set(["atkPct"]),
      subs: new Set(["atkPct", "spd"]),
      armorSets: new Set(["7", "12"]),
      baseRolls: { op: "lt", lines: [2, null, null, null], not: false },
      singularityOnly: true,
      query: " ring ",
    };
    expect(ruleLabel(f)).toBe('Epic Legendary · Q: Poor Good · ATK% · 2 subs · 2 sets · < 2/X/X/X · singularity · "ring"');
  });

  it("the +15 passives by short label, the minimum grade once unless C", () => {
    const one: FilterState = { ...emptyFilters(), passives: new Set(["Increased DMG within Dimensional Singularity"]), passiveMinGrade: "A" };
    expect(ruleLabel(one)).toBe("DS DMG+ ≥ A");
    const two: FilterState = { ...one, passives: new Set(["Increased DMG within Dimensional Singularity", "DMG Increase vs Fire"]), passiveMinGrade: "C" };
    expect(ruleLabel(two)).toBe("DS DMG+ / vs Fire DMG+");
    expect(ruleLabel({ ...emptyFilters(), passiveMinGrade: "S" })).toBe("New rule");
  });
});

describe("rule list updates", () => {
  it("setRule replaces one rule, addRule appends", () => {
    const rules = [sixNot333, five];
    expect(setRule(rules, 1, emptyFilters())).toEqual([sixNot333, emptyFilters()]);
    expect(setRule(rules, 5, emptyFilters())).toBe(rules);
    expect(addRule(rules, emptyFilters())).toEqual([sixNot333, five, emptyFilters()]);
    expect(rules).toHaveLength(2);
  });

  it("removeRule may empty the list", () => {
    expect(removeRule([sixNot333, five], 0)).toEqual([five]);
    expect(removeRule([five], 0)).toEqual([]);
  });

  it("the active index is held within the list", () => {
    expect(clampRuleIndex(3, 2)).toBe(1);
    expect(clampRuleIndex(-1, 2)).toBe(0);
    expect(clampRuleIndex("x", 2)).toBe(0);
    expect(clampRuleIndex(1, 2)).toBe(1);
  });
});
