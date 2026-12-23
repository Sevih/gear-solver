// Inventory filter presets (lib/storage/inventoryFilterPresets.ts): the
// `gs.inv.filterPresets` list (codec string per entry, tolerant read, a name
// taken twice overwrites), the built-in "Scrap 5★" / "Scrap 6★" / "Scrap non-legendary" presets read
// through `matchesFilters`, and the Scrap default (`gs.gear.scrap.default`).
import { beforeEach, describe, expect, it } from "vitest";
import { parseGearPiece, type RawItem } from "@gear-solver/core";
import { toUiPiece, type UiPiece } from "../src/design/adapter.js";
import { emptyFilters, matchesFilters, type FilterState } from "../src/screens/inventory/filters.js";
import {
  BUILTINS_OF, INVENTORY_FILTER_PRESETS_KEY, SCRAP_SPECIAL_DEFAULT_KEY, LEGACY_SCRAP_CANDIDATES_ID, SCRAP_5, SCRAP_6, SCRAP_NON_LEGENDARY, SCRAP_DEFAULT_KEY, deleteInventoryFilterPreset, loadInventoryFilterPresets,
  addScrapDefault, removeScrapDefault, saveInventoryFilterPreset, scrapDefaultPresets, setScrapDefault,
} from "../src/lib/storage/inventoryFilterPresets.js";

// Map-backed localStorage stub — Vitest runs in the `node` environment.
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    get length() { return store.size; },
  } as Storage;
});

const stored = () => JSON.parse(store.get(INVENTORY_FILTER_PRESETS_KEY)!) as Array<{ id: string; name: string; filters: string }>;

describe("inventory filter presets — storage", () => {
  it("round-trips a FilterState, Sets included, search cleared", () => {
    const f: FilterState = {
      ...emptyFilters(),
      slots: new Set(["helmet", "boots"]),
      stars: new Set([6]),
      subs: new Set(["spd", "critRate"]),
      subMode: "and",
      armorSets: new Set(["12"]),
      baseRolls: { op: "lt", lines: [2, 2, null, null], not: true },
      notReforged: true,
      query: "boots",
    };
    const saved = saveInventoryFilterPreset("  Speed boots ", f);
    expect(saved?.name).toBe("Speed boots");
    const [p] = loadInventoryFilterPresets();
    expect(p?.name).toBe("Speed boots");
    expect(p?.filters).toEqual({ ...f, query: "" });
    expect(p?.filters.slots).toBeInstanceOf(Set);
    expect(typeof stored()[0]?.filters).toBe("string");
  });

  it("skips a malformed entry and keeps the valid ones", () => {
    saveInventoryFilterPreset("good", emptyFilters());
    const list = stored();
    store.set(INVENTORY_FILTER_PRESETS_KEY, JSON.stringify([
      null,
      { id: "a", name: "no filters", createdAt: 0 },
      { id: "b", name: "bad json", filters: "{", createdAt: 0 },
      { id: "c", name: "array", filters: "[]", createdAt: 0 },
      { id: "d", name: "", filters: "{}", createdAt: 0 },
      { id: "e", name: "x".repeat(25), filters: "{}", createdAt: 0 },
      ...list,
    ]));
    expect(loadInventoryFilterPresets().map((p) => p.name)).toEqual(["good"]);
    store.set(INVENTORY_FILTER_PRESETS_KEY, "not json");
    expect(loadInventoryFilterPresets()).toEqual([]);
  });

  it("an entry stored before a newer field reads its default", () => {
    store.set(INVENTORY_FILTER_PRESETS_KEY, JSON.stringify([{ id: "old", name: "old", filters: JSON.stringify({ stars: [5] }), createdAt: 0 }]));
    const [p] = loadInventoryFilterPresets();
    expect(p?.filters.stars).toEqual(new Set([5]));
    expect(p?.filters.notReforged).toBe(false);
    expect(p?.filters.baseRolls).toEqual(emptyFilters().baseRolls);
  });

  it("a name taken twice overwrites that preset in place", () => {
    const first = saveInventoryFilterPreset("A", { ...emptyFilters(), stars: new Set([5]) });
    saveInventoryFilterPreset("B", emptyFilters());
    const again = saveInventoryFilterPreset("A", { ...emptyFilters(), stars: new Set([6]) });
    expect(again?.id).toBe(first?.id);
    const list = loadInventoryFilterPresets();
    expect(list.map((p) => p.name)).toEqual(["A", "B"]);
    expect(list[0]?.filters.stars).toEqual(new Set([6]));
  });

  it("rejects an empty, a 25-character or a built-in's name", () => {
    expect(saveInventoryFilterPreset("   ", emptyFilters())).toBeNull();
    expect(saveInventoryFilterPreset("x".repeat(25), emptyFilters())).toBeNull();
    expect(saveInventoryFilterPreset(SCRAP_5.name, emptyFilters())).toBeNull();
    expect(saveInventoryFilterPreset(SCRAP_6.name, emptyFilters())).toBeNull();
    expect(saveInventoryFilterPreset(SCRAP_NON_LEGENDARY.name, emptyFilters())).toBeNull();
    expect(saveInventoryFilterPreset("x".repeat(24), emptyFilters())).not.toBeNull();
    expect(loadInventoryFilterPresets()).toHaveLength(1);
  });

  it("a set saved before its name became a built-in's is still listed", () => {
    store.set(INVENTORY_FILTER_PRESETS_KEY, JSON.stringify([{ id: "mine", name: SCRAP_NON_LEGENDARY.name, filters: "{}", createdAt: 0 }]));
    expect(loadInventoryFilterPresets().map((p) => p.id)).toEqual(["mine"]);
  });

  it("deletes by id", () => {
    const a = saveInventoryFilterPreset("A", emptyFilters());
    saveInventoryFilterPreset("B", emptyFilters());
    deleteInventoryFilterPreset(a!.id);
    expect(loadInventoryFilterPresets().map((p) => p.name)).toEqual(["B"]);
  });
});

/** A wire item whose sub lines carry these base stages (BaseLevel = stage - 1). */
const item = (stages: number[]): RawItem => ({
  ItemUID: "1", CharUID: "0", ItemID: 0, Exp: 0, BreakLimitLevel: 0, Quantity: 1, SmeltingCount: 0, IsLock: 0,
  SelectSubOptionNum: 0, SingularityOptionID: 0, SingularityStep: 0, SingularityLevel: 0, OptionList: [],
  SubOptionList: stages.map((st, i) => ({ OptionID: 160001 + i, BaseLevel: st - 1, Level: st - 1 })),
} as RawItem);
/** A free +0 T0 never-reforged piece of `stars` stars with these base stages. */
const piece = (stars: number, stages: number[], over: Partial<UiPiece> = {}): UiPiece => ({
  ...toUiPiece(parseGearPiece(item(stages))),
  slot: "helmet", stars, enhance: 0, bt: 0, reforge: { n: 0, max: 5 }, status: "free", uses: [], ...over,
});

describe("Scrap 5★ and Scrap 6★ (built-ins)", () => {
  const f5 = SCRAP_5.filters();
  const f6 = SCRAP_6.filters();
  const either = (p: UiPiece) => matchesFilters(p, f5) || matchesFilters(p, f6);
  it("every free 5★ at +0 T0 not reforged, whatever its rolls", () => {
    expect(matchesFilters(piece(5, [2, 2, 1]), f5)).toBe(true);
    expect(matchesFilters(piece(5, [4, 4, 4, 4]), f5)).toBe(true);
    expect(matchesFilters(piece(6, [2, 2, 1]), f5)).toBe(false);
  });

  it("a 6★ only when it lacks three lines at base tier 3: 2/2/1/0 and 3/2/2/1 kept, 3/3/3/0 not", () => {
    expect(matchesFilters(piece(6, [2, 2, 1]), f6)).toBe(true);
    expect(matchesFilters(piece(6, [3, 2, 2, 1]), f6)).toBe(true);
    expect(matchesFilters(piece(6, [3, 3, 3]), f6)).toBe(false);
    expect(matchesFilters(piece(5, [2, 2, 1]), f6)).toBe(false);
  });

  it("(5★) or (6★ not ≥ 3/3/3/X): a 5★ 3/3/3/0 is in, a 6★ 3/3/3/0 is out", () => {
    expect(either(piece(5, [3, 3, 3]))).toBe(true);
    expect(either(piece(6, [3, 3, 3]))).toBe(false);
  });

  it("both leave out an equipped, enhanced, broken-through or reforged piece, a 4★ and a talisman", () => {
    for (const [stars, stages] of [[5, [2, 2, 1]], [6, [2, 2, 1]]] as const) {
      expect(either(piece(stars, [...stages], { status: "equipped" }))).toBe(false);
      expect(either(piece(stars, [...stages], { enhance: 3 }))).toBe(false);
      expect(either(piece(stars, [...stages], { bt: 1 }))).toBe(false);
      expect(either(piece(stars, [...stages], { reforge: { n: 1, max: 5 } }))).toBe(false);
    }
    expect(either(piece(4, [1, 1, 1, 1]))).toBe(false);
    // A 5★ Talisman, an EE, a Chaos piece: never offered for scrap.
    expect(either(piece(5, [], { slot: "talisman" }))).toBe(false);
    expect(either(piece(6, [], { slot: "exclusive" }))).toBe(false);
    expect(either(piece(5, [2, 2, 1], { slot: "module" }))).toBe(false);
    for (const slot of ["weapon", "accessory", "helmet", "armor", "gloves", "boots"] as const) {
      expect(matchesFilters(piece(5, [2, 2, 1], { slot }), f5), slot).toBe(true);
    }
  });

  it("each call hands out fresh Sets", () => {
    expect(SCRAP_5.filters().stars).not.toBe(f5.stars);
    expect(SCRAP_6.filters().stars).not.toBe(f6.stars);
  });
});

describe("Scrap non-legendary (built-in)", () => {
  const f = SCRAP_NON_LEGENDARY.filters();
  it("every free Normal, Superior or Epic piece at +0 T0 not reforged, whatever its stars and rolls; no Legendary", () => {
    for (const rarity of ["normal", "superior", "epic"] as const) {
      for (const stars of [1, 4, 5, 6]) {
        expect(matchesFilters(piece(stars, [4, 4, 4, 4], { rarity }), f), `${rarity} ${stars}`).toBe(true);
        expect(matchesFilters(piece(stars, [1], { rarity }), f), `${rarity} ${stars}`).toBe(true);
      }
    }
    expect(matchesFilters(piece(6, [1, 1, 1, 1], { rarity: "legendary" }), f)).toBe(false);
  });

  it("leaves out what the others do: equipped, enhanced, broken through, reforged, Special Gear", () => {
    for (const over of [{ status: "equipped" }, { enhance: 1 }, { bt: 1 }, { reforge: { n: 1, max: 6 } },
      { slot: "talisman" }, { slot: "exclusive" }, { slot: "reactor" }, { slot: "module" }] as Partial<UiPiece>[]) {
      expect(matchesFilters(piece(6, [2, 2], { rarity: "epic", ...over }), f), JSON.stringify(over)).toBe(false);
    }
  });
});

describe("Scrap default — Special Gear", () => {
  const ids = (c: "gear" | "special") => scrapDefaultPresets(c).map((p) => p.id);
  const own = BUILTINS_OF.special.map((b) => b.id);

  it("its own list and built-ins, Gear's untouched; a built-in of the other category is skipped", () => {
    expect(ids("special")).toEqual(own);
    const a = saveInventoryFilterPreset("A", emptyFilters())!;
    addScrapDefault(a.id, "special");
    expect(ids("special")).toEqual([...own, a.id]);
    expect(ids("gear")).not.toContain(a.id);
    store.set(SCRAP_SPECIAL_DEFAULT_KEY, JSON.stringify([SCRAP_5.id, a.id]));
    expect(ids("special")).toEqual([a.id]);
    addScrapDefault(a.id, "gear");
    deleteInventoryFilterPreset(a.id);
    expect(ids("special")).toEqual(own);
    expect(ids("gear")).not.toContain(a.id);
  });
});

describe("Scrap default", () => {
  const ids = () => scrapDefaultPresets().map((p) => p.id);
  const two = [SCRAP_5.id, SCRAP_6.id];
  const builtins = [...two, SCRAP_NON_LEGENDARY.id];

  it("absent, unreadable, empty or naming only unknown sets → the built-ins", () => {
    expect(scrapDefaultPresets().map((p) => [p.id, p.name, p.title])).toEqual([
      [SCRAP_5.id, "Scrap 5★", SCRAP_5.title], [SCRAP_6.id, "Scrap 6★", SCRAP_6.title],
      [SCRAP_NON_LEGENDARY.id, "Scrap non-legendary", SCRAP_NON_LEGENDARY.title],
    ]);
    expect(scrapDefaultPresets().map((p) => p.filters)).toEqual([SCRAP_5.filters(), SCRAP_6.filters(), SCRAP_NON_LEGENDARY.filters()]);
    for (const raw of ["{", "42", '""', "[]", "[3, null]", JSON.stringify({ id: "x" }), JSON.stringify("gone"), JSON.stringify(["gone", "also"])]) {
      store.set(SCRAP_DEFAULT_KEY, raw);
      expect(ids(), raw).toEqual(builtins);
    }
  });

  it("the former default (exactly Scrap 5★ and Scrap 6★) gains Scrap non-legendary; any other list stays", () => {
    const a = saveInventoryFilterPreset("A", emptyFilters())!;
    for (const former of [two, [...two].reverse()]) {
      store.set(SCRAP_DEFAULT_KEY, JSON.stringify(former));
      expect(ids()).toEqual([...former, SCRAP_NON_LEGENDARY.id]);
    }
    for (const chosen of [[SCRAP_5.id], [SCRAP_6.id], [a.id, ...two]]) {
      store.set(SCRAP_DEFAULT_KEY, JSON.stringify(chosen));
      expect(ids()).toEqual(chosen);
    }
  });

  it("Scrap non-legendary dropped by hand stays dropped", () => {
    store.set(SCRAP_DEFAULT_KEY, JSON.stringify(two));
    removeScrapDefault(SCRAP_NON_LEGENDARY.id);
    expect(ids()).toEqual(two);
    const a = saveInventoryFilterPreset("A", emptyFilters())!;
    addScrapDefault(a.id);
    expect(ids()).toEqual([...two, a.id]);
    deleteInventoryFilterPreset(a.id);
    expect(ids()).toEqual(two);
    addScrapDefault(SCRAP_NON_LEGENDARY.id);
    expect(ids()).toEqual(builtins);
    expect(store.get(SCRAP_DEFAULT_KEY)).toBe(JSON.stringify(builtins));
  });

  it("the former built-in (\"Scrap candidates\") reads as the two it became, in its place; alone, as the default", () => {
    const a = saveInventoryFilterPreset("A", emptyFilters())!;
    store.set(SCRAP_DEFAULT_KEY, JSON.stringify(LEGACY_SCRAP_CANDIDATES_ID));
    expect(ids()).toEqual(builtins);
    store.set(SCRAP_DEFAULT_KEY, JSON.stringify([a.id, LEGACY_SCRAP_CANDIDATES_ID]));
    expect(ids()).toEqual([a.id, ...two]);
    // Adding then writes the new ids: the old one is gone from storage.
    const b = saveInventoryFilterPreset("B", emptyFilters())!;
    addScrapDefault(b.id);
    expect(store.get(SCRAP_DEFAULT_KEY)).toBe(JSON.stringify([a.id, ...two, b.id]));
  });

  it("a string (one-set format) reads as a list of one; a user set → its name and filters, without search", () => {
    const saved = saveInventoryFilterPreset("Junk", { ...emptyFilters(), stars: new Set([4]), query: "ring" })!;
    store.set(SCRAP_DEFAULT_KEY, JSON.stringify(saved.id));
    const [p, ...rest] = scrapDefaultPresets();
    expect(rest).toEqual([]);
    expect(p).toMatchObject({ id: saved.id, name: "Junk" });
    expect(p!.filters).toEqual({ ...emptyFilters(), stars: new Set([4]), query: "" });
  });

  it("an array reads in order, unknown ids skipped", () => {
    const a = saveInventoryFilterPreset("A", emptyFilters())!;
    const b = saveInventoryFilterPreset("B", emptyFilters())!;
    store.set(SCRAP_DEFAULT_KEY, JSON.stringify([b.id, "gone", SCRAP_6.id, a.id, b.id]));
    expect(ids()).toEqual([b.id, SCRAP_6.id, a.id]);
    expect(scrapDefaultPresets().map((p) => p.name)).toEqual(["B", "Scrap 6★", "A"]);
  });

  it("setScrapDefault writes the list, an empty one the built-ins'", () => {
    const a = saveInventoryFilterPreset("A", emptyFilters())!;
    setScrapDefault([a.id]);
    expect(store.get(SCRAP_DEFAULT_KEY)).toBe(JSON.stringify([a.id]));
    setScrapDefault([]);
    expect(store.get(SCRAP_DEFAULT_KEY)).toBe(JSON.stringify(builtins));
  });

  it("add appends to the sets in use, remove drops one, the built-ins back when none is left", () => {
    const a = saveInventoryFilterPreset("A", emptyFilters())!;
    addScrapDefault(a.id);
    expect(ids()).toEqual([...builtins, a.id]);
    addScrapDefault(a.id);
    expect(ids()).toEqual([...builtins, a.id]);
    removeScrapDefault(SCRAP_5.id);
    removeScrapDefault(SCRAP_6.id);
    removeScrapDefault(SCRAP_NON_LEGENDARY.id);
    expect(ids()).toEqual([a.id]);
    removeScrapDefault(a.id);
    expect(ids()).toEqual(builtins);
    expect(store.get(SCRAP_DEFAULT_KEY)).toBe(JSON.stringify(builtins));
  });

  it("deleting a set drops it from the list, the built-ins back when the list empties", () => {
    const a = saveInventoryFilterPreset("A", emptyFilters())!;
    const b = saveInventoryFilterPreset("B", emptyFilters())!;
    const c = saveInventoryFilterPreset("C", emptyFilters())!;
    setScrapDefault([a.id, b.id]);
    deleteInventoryFilterPreset(c.id);
    expect(store.get(SCRAP_DEFAULT_KEY)).toBe(JSON.stringify([a.id, b.id]));
    deleteInventoryFilterPreset(b.id);
    expect(ids()).toEqual([a.id]);
    deleteInventoryFilterPreset(a.id);
    expect(ids()).toEqual(builtins);
    expect(store.get(SCRAP_DEFAULT_KEY)).toBe(JSON.stringify(builtins));
  });
});
