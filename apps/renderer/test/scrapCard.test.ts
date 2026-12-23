import { describe, expect, it } from "vitest";
import type { UiPiece } from "../src/design/adapter.js";
import { offeredOn } from "../src/lib/inventory/scrapRules.js";
import { SCRAP_5, SCRAP_TALISMAN_5 } from "../src/lib/storage/inventoryFilterPresets.js";
import type { InvTab } from "../src/screens/inventory/filters.js";
import type { EquipmentDef, EquipmentTable, ItemsTable } from "@gear-solver/core";
import { scrapValue, type ScrapPiece } from "../src/lib/inventory/scrapValue.js";
import { addAll, materialRows, pruneSelection, pruneShown, scrapScope, toggleSelection } from "../src/lib/inventory/scrapCard.js";

type P = { id: string; name: string };
const a: P = { id: "a", name: "A" };
const b: P = { id: "b", name: "B" };
const c: P = { id: "c", name: "C" };
const byId = new Map([a, b, c].map((p) => [p.id, p]));

describe("scrapScope", () => {
  it("empty selection: the filtered view and its label", () => {
    const s = scrapScope(new Set(), [a, b], byId);
    expect(s.pieces).toEqual([a, b]);
    expect(s.label).toBe("2 shown");
  });

  it("a selection wins, even a piece outside the view", () => {
    const s = scrapScope(new Set(["c", "a"]), [a, b], byId);
    expect(s.pieces).toEqual([c, a]);
    expect(s.label).toBe("2 selected");
  });

  it("an id no longer in the inventory is not counted", () => {
    const s = scrapScope(new Set(["a", "gone"]), [b], byId);
    expect(s.pieces).toEqual([a]);
    expect(s.label).toBe("1 selected");
  });
});

describe("scrapScope on Scrap: ticked and still offered on the open tab", () => {
  const base = { slot: "helmet", stars: 5, enhance: 0, bt: 0, reforge: { n: 0, max: 5 }, status: "free", locked: false, uses: [], rarity: "epic", subs: [], main: [] } as unknown as UiPiece;
  const gear = { ...base, id: "1" };
  const other = { ...base, id: "2", slot: "boots" } as UiPiece;
  const tal = { ...base, id: "3", slot: "talisman", gemSlots: [] } as unknown as UiPiece;
  const rules = { gear: [SCRAP_5.filters()], special: [SCRAP_TALISMAN_5.filters()] };
  const ticked = new Set(["1", "2", "3"]);
  const scope = (pieces: UiPiece[], tab: InvTab = "all", slots?: string[]) => {
    const offered = offeredOn(pieces, tab, rules);
    const shown = slots ? offered.filter((p) => slots.includes(p.slot!)) : offered;
    const s = scrapScope(ticked, shown, new Map(offered.map((p) => [p.id, p])));
    return [s.pieces.map((p) => p.id), s.selected, s.hidden, s.notOffered];
  };

  it("all offered: all priced", () => {
    expect(scope([gear, other, tal])).toEqual([["1", "2", "3"], 3, 0, 0]);
  });

  it("equipped, locked, put in a preset or of unknown use since: out, and said", () => {
    for (const over of [{ status: "equipped" }, { locked: true }, { uses: ["Preset #1"] }, { uses: undefined }] as Partial<UiPiece>[]) {
      expect(scope([{ ...gear, ...over }, other, tal])).toEqual([["2", "3"], 2, 0, 1]);
    }
  });

  it("ticked on another tab: out", () => {
    expect(scope([gear, other, tal], "gear")).toEqual([["1", "2"], 2, 0, 1]);
    expect(scope([gear, other, tal], "special")).toEqual([["3"], 1, 0, 2]);
  });

  it("hidden by a slot button only: priced, and said", () => {
    expect(scope([gear, other, tal], "all", ["boots"])).toEqual([["1", "2", "3"], 3, 2, 0]);
  });

  it("nothing left of the selection: nothing priced, never the view", () => {
    const offered = offeredOn([{ ...gear, id: "9" }], "all", rules);
    expect(scrapScope(new Set(["1"]), offered, new Map(offered.map((p) => [p.id, p])))).toMatchObject({ pieces: [], label: "0 selected", notOffered: 1 });
  });
});

describe("materialRows", () => {
  const BASE: EquipmentDef = {
    slot: "weapon", grade: "IG_UNIQUE", star: 6, classLimit: null, setId: null, armorSetId: null,
    name: null, mainGroup: null, subGroup: null, image: null, effectIcon: null, armorSetIcon: null, class: null,
  };
  const EQUIPMENT: EquipmentTable = {
    "1": { ...BASE, canSell: true, sellPrice: 1000, canDissolve: true, dissolve: { assets: [{ type: "AT_GOLD", min: 100, max: 200 }], items: [{ id: "500", min: 2, max: 4 }, { id: "600", min: 1, max: 1 }] } },
  };
  const ITEMS: ItemsTable = {
    "500": { name: "Stage 2 Enhancement Stone", icon: "TI_Item_Growth_Dissolve_01", itemType: "IT_MATERIAL", itemSubType: "IST_NONE", grade: "IG_NORMAL", canSell: false, sellPrice: 0 },
  };
  const piece: ScrapPiece = { itemId: 1, locked: false, equippedBy: null, enhance: 0 };

  it("name and icon from items; unknown → item <id> and no icon", () => {
    const v = scrapValue([piece, piece], EQUIPMENT, ITEMS);
    expect(materialRows(v, ITEMS)).toEqual([
      { id: "500", name: "Stage 2 Enhancement Stone", icon: "TI_Item_Growth_Dissolve_01", min: 4, max: 8 },
      { id: "600", name: "item 600", icon: null, min: 2, max: 2 },
    ]);
  });

  it("no items table: every icon null", () => {
    const v = scrapValue([piece], EQUIPMENT, null);
    expect(materialRows(v, null).map((m) => [m.name, m.icon])).toEqual([["item 500", null], ["item 600", null]]);
  });
});

describe("selection updates", () => {
  it("toggleSelection: adds then removes, on a new Set", () => {
    const s0 = new Set(["a"]);
    const s1 = toggleSelection(s0, "b");
    expect(s1).not.toBe(s0);
    expect(s0).toEqual(new Set(["a"]));
    expect(s1).toEqual(new Set(["a", "b"]));
    const s2 = toggleSelection(s1, "a");
    expect(s2).toEqual(new Set(["b"]));
    expect(s1).toEqual(new Set(["a", "b"]));
  });

  it("addAll: a new Set with the ids added, the same Set when nothing is new", () => {
    const s0 = new Set(["a"]);
    const s1 = addAll(s0, ["a", "b", "c", "b"]);
    expect(s1).not.toBe(s0);
    expect(s0).toEqual(new Set(["a"]));
    expect(s1).toEqual(new Set(["a", "b", "c"]));
    expect(addAll(s1, ["a", "c"])).toBe(s1);
  });

  it("pruneSelection: a piece gone from the inventory is dropped, on a new Set", () => {
    const s0 = new Set(["a", "gone"]);
    const s1 = pruneSelection(s0, byId);
    expect(s1).not.toBe(s0);
    expect(s0).toEqual(new Set(["a", "gone"]));
    expect(s1).toEqual(new Set(["a"]));
    expect(pruneSelection(s1, byId)).toBe(s1);
  });
});

describe("pruneShown", () => {
  it("keeps a piece still in the inventory, drops one that left, keeps none", () => {
    expect(pruneShown("a", byId)).toBe("a");
    expect(pruneShown("gone", byId)).toBeNull();
    expect(pruneShown(null, byId)).toBeNull();
  });
});
