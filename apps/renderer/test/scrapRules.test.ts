// Gear › Scrap's filter rules (lib/inventory/scrapRules.ts): the union of
// the rules (`matchesAnyRule`), their session codec (`RULES_CODEC`: an array,
// the one-filter object format, the default when empty), the chip label
// (`ruleLabel`) and the pure list updates.
import { beforeEach, describe, expect, it } from "vitest";
import { parseGearPiece, type RawItem } from "@gear-solver/core";
import { toUiPiece, type UiPiece } from "../src/design/adapter.js";
import { FILTER_CODEC, emptyFilters, matchesFilters, type FilterState } from "../src/screens/inventory/filters.js";
import { withCopies } from "../src/lib/inventory/copies.js";
import { SCRAP_5, SCRAP_6, SCRAP_MODULE_COPIES, SCRAP_NON_LEGENDARY, SCRAP_REACTOR_BETTER, SCRAP_REACTOR_USELESS, SCRAP_TALISMAN_5, SCRAP_TALISMAN_COPIES } from "../src/lib/storage/inventoryFilterPresets.js";
import { rulesCodec, matchesScrap, withBetterKept, addRule, clampRuleIndex, matchesAnyRule, removeRule, ruleLabel, setRule } from "../src/lib/inventory/scrapRules.js";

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
  slot: "helmet", stars, enhance: 0, bt: 0, reforge: { n: 0, max: 5 }, status: "free", uses: [],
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

describe("every built-in rule", () => {
  it("never offers a piece worn, locked, in a preset or of unknown use", () => {
    const all = [SCRAP_5, SCRAP_6, SCRAP_NON_LEGENDARY, SCRAP_TALISMAN_5, SCRAP_TALISMAN_COPIES, SCRAP_REACTOR_USELESS, SCRAP_REACTOR_BETTER, SCRAP_MODULE_COPIES];
    for (const b of all) expect(b.filters(), b.name).toMatchObject({ showEquipped: false, hideLocked: true, notInPreset: true });
    const p = { ...piece(5, [1]), locked: false };
    expect(matchesFilters(p, SCRAP_5.filters())).toBe(true);
    for (const over of [{ status: "equipped" }, { locked: true }, { uses: ["Preset #1"] }, { uses: undefined }] as Partial<UiPiece>[]) {
      expect(matchesFilters({ ...p, ...over }, SCRAP_5.filters())).toBe(false);
    }
  });
});

describe("matchesScrap: each list judges its own category", () => {
  const talisman = (over: Partial<UiPiece> = {}): UiPiece => ({
    ...piece(5, []), slot: "talisman", locked: false, gemSlots: [{ unlocked: true, gem: null }], ...over,
  });
  /** A reactor by its lines: `dmgUp@CET_FIRE:7` = that token at OptionGrade 7. */
  const reactor = (lines: string[], over: Partial<UiPiece> = {}): UiPiece => ({
    ...piece(0, []), rarity: "epic", slot: "reactor", locked: false, gemSlots: null,
    chaos: { kind: "reactor", effect: null, lines: lines.map((l) => { const [token, g] = l.split(":"); return { token: token!, ...(g ? { grade: Number(g) } : {}) }; }) }, ...over,
  });
  const unequipped: FilterState = { ...emptyFilters(), showEquipped: false };
  const special = [SCRAP_TALISMAN_5.filters(), SCRAP_REACTOR_USELESS.filters()];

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
    for (const over of [{ stars: 6 }, { enhance: 1 }, { locked: true }, { uses: ["Team T"] }, { uses: undefined }, { status: "equipped" }, { gemSlots: [{ unlocked: true, gem }] }] as Partial<UiPiece>[]) {
      expect(offered(talisman(over)), JSON.stringify(over)).toBe(false);
    }
  });

  it("Scrap useless reactors: Crit DMG Reduction and Resilience are useless at any rank", () => {
    const offered = (lines: string[]) => matchesScrap(reactor(lines), { gear: [], special });
    expect(offered(["critDmgReduce:1", "effRes:1"])).toBe(true);
    expect(offered(["critDmgReduce:1", "critDmgReduce:10"])).toBe(true);
    expect(offered(["effRes:1", "dmgUp@CET_FIRE:7"])).toBe(true);
    expect(offered(["effRes:1", "dmgUp@CET_FIRE:6"])).toBe(false);
    expect(offered(["effRes:10", "critDmgReduce:10", "atkPct:10"])).toBe(false);
    expect(offered(["effRes:10", "dmgReduce:10"])).toBe(false);
    expect(offered(["effRes", "critDmgReduce:10"])).toBe(false);
  });

  it("Scrap useless reactors: element lines only, every one below A (6)", () => {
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
    expect(offered(["dmgUp@CET_FIRE:7"], { rarity: "legendary" })).toBe(false);
    expect(offered(["dmgUp@CET_FIRE:7"], { locked: true })).toBe(false);
    expect(offered(["dmgUp@CET_FIRE:7"], { status: "equipped" })).toBe(false);
  });
});

describe("Scrap outclassed reactors", () => {
  let uid = 0;
  /** Lines `token:grade`; Epic, free. */
  const rct = (id: string, lines: string[], over: Partial<UiPiece> = {}): UiPiece => ({
    ...piece(0, []), id, rarity: "epic", slot: "reactor", locked: false, gemSlots: null,
    chaos: { kind: "reactor", effect: null, lines: lines.map((l) => { const [token, g] = l.split(":"); return { token: token!, ...(g ? { grade: Number(g) } : {}) }; }) }, ...over,
  });
  const both = [SCRAP_REACTOR_USELESS.filters(), SCRAP_REACTOR_BETTER.filters()];
  const offered = (ps: UiPiece[], special = [SCRAP_REACTOR_BETTER.filters()]) =>
    withBetterKept(ps, special).filter((p) => matchesScrap(p, { gear: [], special })).map((p) => p.id);
  const x = rct("x", ["atkPct:8", "atkPct:8"]);

  it("needs 2 others, each line with its own match at the same rank or better", () => {
    expect(offered([x, rct("a", ["atkPct:7", "atkPct:8"])])).toEqual([]);
    expect(offered([x, rct("a", ["atkPct:7", "atkPct:8"]), rct("b", ["atkPct:1", "atkPct:6", "hpPct:10"])])).toEqual(["x"]);
    // One line serves once; the ranks pair up whatever their order; same stat, same element.
    expect(offered([x, rct("a", ["atkPct:1", "hpPct:1"]), rct("b", ["atkPct:1", "hpPct:1"])])).toEqual([]);
    expect(offered([rct("x", ["atkPct:6", "atkPct:9"]), rct("a", ["atkPct:8", "atkPct:5"]), rct("b", ["atkPct:7", "atkPct:7"])])).toEqual([]);
    const fire = rct("x", ["atkPct:8", "dmgUp@CET_FIRE:8"]);
    expect(offered([fire, ...["a", "b"].map((i) => rct(i, ["atkPct:7", "dmgUp@CET_DARK:7"]))])).toEqual([]);
    expect(offered([fire, ...["a", "b"].map((i) => rct(i, ["atkPct:7", "dmgUp@CET_FIRE:7"]))])).toEqual(["x"]);
  });

  it("any rarity counts, equipped or locked too, but only a free Epic is offered", () => {
    const better = [rct("a", ["atkPct:7", "atkPct:7"], { status: "equipped" }), rct("b", ["atkPct:1", "atkPct:1"], { rarity: "legendary", locked: true })];
    expect(offered([x, ...better])).toEqual(["x"]);
    for (const over of [{ status: "equipped" }, { locked: true }, { rarity: "legendary" }] as Partial<UiPiece>[]) expect(offered([{ ...x, ...over }, ...better])).toEqual([]);
  });

  it("twins: 2 stay, the ones in use first, whatever the order", () => {
    const twins = ["9", "10", "11", "12"].map((i) => rct(i, ["atkPct:8", "hpPct:8"]));
    expect(offered(twins)).toEqual(["11", "12"]);
    expect(offered([...twins].reverse()).sort()).toEqual(["11", "12"]);
    expect(offered([...twins.slice(0, 3), { ...twins[3]!, status: "equipped" }])).toEqual(["10", "11"]);
  });

  it("an unknown rank or element is neither offered nor counted", () => {
    const good = [rct("a", ["atkPct:1", "atkPct:1"]), rct("b", ["atkPct:1", "atkPct:1"])];
    expect(offered([rct("x", ["atkPct:8", "atkPct"]), ...good])).toEqual([]);
    expect(offered([x, good[0]!, rct("b", ["atkPct:1", "atkPct:1", "hpPct"])])).toEqual([]);
    expect(offered([rct("x", ["dmgUp@elem:8"]), rct("a", ["dmgUp@elem:1"]), rct("b", ["dmgUp@elem:1"])])).toEqual([]);
  });

  it("a better one another rule offers doesn't count", () => {
    const el = (id: string, g: number) => rct(id, [`dmgUp@CET_FIRE:${g}`, `dmgUp@CET_DARK:${g}`]);
    const three = [el("1", 9), el("2", 8), el("3", 6), rct("4", ["dmgUp@CET_FIRE:9", "atkPct:9"]), rct("5", ["dmgUp@CET_FIRE:9", "atkPct:8"]), rct("6", ["dmgUp@CET_FIRE:8", "atkPct:8"])];
    // 1 and 2 go as element Reactors; 4 has 5 and 6 above it.
    expect(offered(three, both).sort()).toEqual(["1", "2", "4"]);
    const trash = { ...emptyFilters(), slots: new Set(["reactor"]), chaosLines: new Set(["hpPct"]) } as FilterState;
    const ps = [x, rct("a", ["atkPct:7", "atkPct:7"]), rct("b", ["atkPct:7", "atkPct:7", "hpPct:1"])];
    expect(offered(ps)).toEqual(["x"]);
    expect(offered(ps, [SCRAP_REACTOR_BETTER.filters(), trash])).toEqual(["b"]);
  });

  it("a rule for 1 better and a rule for 2: each leaves its own number", () => {
    const two = SCRAP_REACTOR_BETTER.filters();
    const hpOnly = { ...two, betterOwned: 1, chaosLines: new Set(["hpPct"]) };
    // x is outclassed by a, b and c; the rule for 1 already offers a and b.
    const ps = [x, rct("a", ["atkPct:7", "atkPct:7", "hpPct:9"]), rct("b", ["atkPct:7", "atkPct:7", "hpPct:8"]), rct("c", ["atkPct:7", "atkPct:7", "hpPct:7"])];
    expect(offered(ps, [two])).toEqual(["x", "a"]);
    expect(offered(ps, [hpOnly]).sort()).toEqual(["a", "b"]);
    expect(offered(ps, [two, hpOnly]).sort()).toEqual(["a", "b"]);
    expect(offered(ps, [hpOnly, two]).sort()).toEqual(["a", "b"]);
  });

  it("selling everything the Reactor rules offer always leaves 2 as good or better", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const tokens = ["atkPct", "hpPct", "dmgUp@CET_FIRE", "dmgReduce@CET_DARK"];
    const covers = (y: UiPiece, a: UiPiece) => {
      const left = [...y.chaos!.lines];
      return [...a.chaos!.lines].sort((p, q) => q.grade! - p.grade!).reverse().every((l) => {
        const fits = left.filter((m) => m.token === l.token && m.grade! <= l.grade!).sort((p, q) => q.grade! - p.grade!)[0];
        if (fits) left.splice(left.indexOf(fits), 1);
        return !!fits;
      });
    };
    let sold = 0;
    for (let round = 0; round < 40; round++) {
      const ps = Array.from({ length: 60 }, () => rct(String(++uid), Array.from({ length: 2 + rnd(2) }, () => `${tokens[rnd(4)]}:${5 + rnd(6)}`),
        { rarity: rnd(5) ? "epic" : "legendary", locked: !rnd(9), status: rnd(9) ? "free" : "equipped" } as Partial<UiPiece>));
      const element = new Set(offered(ps, [SCRAP_REACTOR_USELESS.filters()]));
      const gone = new Set(offered(ps, both));
      const kept = ps.filter((p) => !gone.has(p.id));
      for (const p of ps) {
        if (!gone.has(p.id) || element.has(p.id)) continue;
        sold++;
        expect(kept.filter((y) => covers(y, p)).length, p.id).toBeGreaterThanOrEqual(2);
      }
    }
    expect(sold).toBeGreaterThan(50);
  });
});

describe("Scrap extra modules", () => {
  /** `id:grade`, "e" equipped, "l" locked, "L" Legendary; Epic otherwise. */
  const mod = (spec: string, effect: string | null = "UO_MODULE_ATTACKER_01", classLimit = "Striker"): UiPiece => {
    const [id, g, flag] = spec.split(":");
    return {
      ...piece(0, []), rarity: flag === "L" ? "legendary" : "epic", id: id!, slot: "module", classLimit: classLimit as UiPiece["classLimit"], locked: flag === "l", status: flag === "e" ? "equipped" : "free",
      chaos: { kind: "module", lines: [], effect, ...(g ? { effectGrade: Number(g) } : {}) },
    } as UiPiece;
  };
  const offered = (ps: UiPiece[], over: Partial<FilterState> = {}) =>
    withCopies(ps).filter((p) => matchesScrap(p, { gear: [], special: [{ ...SCRAP_MODULE_COPIES.filters(), ...over }] })).map((p) => p.id);
  const six = ["1:4", "2:9", "3:1", "4:5", "5:5", "6:7"].map((s) => mod(s));

  it("keeps the 5 best ranks, offers the rest; the number can change", () => {
    expect(offered(six)).toEqual(["2"]);
    expect(offered(six.slice(1))).toEqual([]);
    expect(offered(six, { copiesKept: 2 })).toEqual(["2", "4", "5", "6"]);
  });

  it("an equipped or locked copy counts among those kept and is never offered", () => {
    expect(offered([mod("7:10:e"), mod("8:10:l"), ...six])).toEqual(["2", "5", "6"]);
    expect(offered(["1", "2", "3", "4", "5", "6", "7"].map((i) => mod(`${i}:10:${Number(i) % 2 ? "e" : "l"}`)))).toEqual([]);
  });

  it("a Legendary is never offered, and is kept before a better Epic", () => {
    expect(offered(["1", "2", "3", "4", "5", "6", "7"].map((i) => mod(`${i}:10:L`)))).toEqual([]);
    expect(offered([mod("7:10:L"), ...six.slice(1)])).toEqual(["2"]);
    expect(offered([mod("7:10:L"), ...six])).toEqual(["2", "6"]);
  });

  it("same rank: the same ones whatever the order", () => {
    const same = ["9", "10", "11", "12", "13", "100"].map((i) => mod(`${i}:6`));
    expect(offered(same)).toEqual(["100"]);
    expect(offered([...same].reverse())).toEqual(["100"]);
  });

  it("by effect id and class; an unknown effect or rank is never offered", () => {
    expect(offered([...six.slice(0, 4), mod("7:9", "UO_MODULE_ATTACKER_02"), mod("8:9", "UO_MODULE_ATTACKER_01", "Mage")])).toEqual([]);
    expect(offered(Array.from({ length: 8 }, (_, i) => mod(`${i}:9`, null)))).toEqual([]);
    expect(offered(Array.from({ length: 8 }, (_, i) => mod(`${i}`)))).toEqual([]);
  });

  it("another criterion narrows the list without changing who is extra", () => {
    expect(offered([...six, mod("7:10")], { chaosMinRank: 6 })).toEqual([]);
    expect(offered([...six, mod("7:10")], { query: "nothing" })).toEqual([]);
  });
});

describe("Scrap extra talismans", () => {
  const tal = (id: number, over: Partial<UiPiece> = {}): UiPiece => ({
    ...piece(6, []), id: String(id), slot: "talisman", locked: false, chaos: null, setId: "3023, 3123", main: [{ stat: "atkPct" }] as UiPiece["main"],
    gemSlots: [{ unlocked: true, gem: null }], ...over,
  });
  const offered = (ps: UiPiece[]) => withCopies(ps).filter((p) => matchesScrap(p, { gear: [], special: [SCRAP_TALISMAN_COPIES.filters()] })).map((p) => p.id);
  const four = [1, 2, 3, 4].map((i) => tal(i));

  it("beyond 4 of the same talisman with the same main stat", () => {
    expect(offered(four)).toEqual([]);
    expect(offered([...four, tal(5), tal(6)])).toEqual(["5", "6"]);
    expect(offered([...four, tal(5, { main: [{ stat: "hpPct" }] as UiPiece["main"] }), tal(6, { setId: "3024, 3124" })])).toEqual([]);
  });

  it("the equipped, locked, enhanced and gemmed ones take the first places, never offered", () => {
    const gem = { type: "ATK", level: 1, stat: "atk", percent: false, value: 1 };
    const used = [tal(7, { status: "equipped" }), tal(8, { locked: true }), tal(9, { enhance: 3 }), tal(10, { gemSlots: [{ unlocked: true, gem }] as UiPiece["gemSlots"] })];
    expect(offered([...used, tal(1)])).toEqual(["1"]);
    expect(offered([...used, tal(11, { locked: true })])).toEqual([]);
  });

  it("a 5★ has its own effect id: it takes no 6★'s place; an unknown id is never offered", () => {
    expect(offered([...four, ...[5, 6].map((i) => tal(i, { stars: 5, setId: "3012" }))])).toEqual([]);
    expect(offered([1, 2, 3, 4, 5, 6].map((i) => tal(i, { setId: null })))).toEqual([]);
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

  it("Special Gear's default: the five built-ins, in order", () => {
    expect(rulesCodec("special").deserialize("{")).toEqual([SCRAP_TALISMAN_5.filters(), SCRAP_TALISMAN_COPIES.filters(), SCRAP_REACTOR_USELESS.filters(), SCRAP_REACTOR_BETTER.filters(), SCRAP_MODULE_COPIES.filters()]);
    expect(rulesCodec("special").deserialize("{").map(ruleLabel)).toEqual([
      "Talisman · 5★ · not in use · +0 · no gems", "Talisman · copies beyond 4 · not in use · +0 · no gems", "Reactor · Epic · only element lines, none A+, besides CDMG RED% RES · not in use",
      "Reactor · Epic · 2 as good or better · not in use",
      "Module · Epic · copies beyond 5 · not in use",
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
    expect(ruleLabel(SCRAP_5.filters())).toBe("5★ · not in use · +0 · T0 · not reforged");
    expect(ruleLabel(SCRAP_6.filters())).toBe("6★ · not ≥ 3/3/3/X · not in use · +0 · T0 · not reforged");
    expect(ruleLabel(SCRAP_NON_LEGENDARY.filters())).toBe("Normal Superior Epic · not in use · +0 · T0 · not reforged");
    expect(ruleLabel({ ...emptyFilters(), showEquipped: false, hideLocked: true })).toBe("unequipped · unlocked");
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
