import { mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  createEquipJournalFollower,
  EQUIP_JOURNAL,
  foldEquipEvents,
  parseEquipJournal,
  type EquipEvent,
} from "../src/equip-events.js";

// Counts the reads of the follower (journal, snapshot) by file name; the
// real readFileSync does the work.
const reads = vi.hoisted(() => new Map<string, number>());
/** Run once, right after the next read of `user_item.json`. */
const onRead = vi.hoisted(() => ({ snapshot: null as (() => void) | null }));
vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs")>();
  const readFileSync = ((file: Parameters<typeof real.readFileSync>[0], ...rest: unknown[]) => {
    const name = String(file).split(/[\\/]/).pop()!;
    reads.set(name, (reads.get(name) ?? 0) + 1);
    const out = (real.readFileSync as (...a: unknown[]) => unknown)(file, ...rest);
    if (name === "user_item.json" && onRead.snapshot) { const f = onRead.snapshot; onRead.snapshot = null; f(); }
    return out;
  }) as typeof real.readFileSync;
  return { ...real, default: { ...real, readFileSync }, readFileSync };
});
const readsOf = (name: string) => reads.get(name) ?? 0;

// Uids shaped like the real capture (10-digit strings, far below 2^53).
const HERO_A = "6012124257";
const HERO_B = "4051832267";
const W1 = "6124885095"; // free weapon
const W2 = "6036468941"; // weapon on A
const H1 = "4314195620"; // helmet on B
const H2 = "4314888893"; // free helmet

function snapshot() {
  return {
    ItemList: [
      { ItemUID: W1, CharUID: "0", ItemID: 1 },
      { ItemUID: W2, CharUID: HERO_A, ItemID: 2 },
      { ItemUID: H1, CharUID: HERO_B, ItemID: 3 },
      { ItemUID: H2, CharUID: "0", ItemID: 4 },
    ],
    PresetList: [{ Num: 1 }],
  };
}

const owners = (raw: { ItemList: Array<{ ItemUID: string; CharUID: string }> }) =>
  Object.fromEntries(raw.ItemList.map((it) => [it.ItemUID, it.CharUID]));

// Responses built after CWebRES_ItemEquip / CWebRES_ItemEquipAll (ids as the
// server spells them: JSON strings).
const equip = (seq: number, res: Record<string, string>): EquipEvent =>
  ({ seq, path: "/item/equip", res: { CharUID: "0", UnEquipCharUID: "0", ToEquipUID: "0", ToInvenUID: "0", ...res } });

describe("foldEquipEvents", () => {
  it("plain equip: the piece joins the hero", () => {
    const { next, applied, skipped } = foldEquipEvents(snapshot(), [equip(1, { CharUID: HERO_B, ToEquipUID: W1 })]);
    expect(owners(next)[W1]).toBe(HERO_B);
    expect([applied, skipped]).toEqual([1, 0]);
  });

  it("slot swap: the old piece goes back to the inventory, the new one joins", () => {
    const { next, applied } = foldEquipEvents(snapshot(), [equip(1, { CharUID: HERO_A, ToEquipUID: W1, ToInvenUID: W2 })]);
    expect(owners(next)).toMatchObject({ [W1]: HERO_A, [W2]: "0" });
    expect(applied).toBe(2);
  });

  it("take off: ToEquipUID 0 frees ToInvenUID", () => {
    const { next } = foldEquipEvents(snapshot(), [equip(1, { CharUID: HERO_A, ToInvenUID: W2 })]);
    expect(owners(next)[W2]).toBe("0");
  });

  it("taken from another hero (UnEquipCharUID): the piece changes owner", () => {
    const { next, applied } = foldEquipEvents(snapshot(), [equip(1, { CharUID: HERO_A, UnEquipCharUID: HERO_B, ToEquipUID: H1 })]);
    expect(owners(next)[H1]).toBe(HERO_A);
    expect(applied).toBe(1);
  });

  it("equipAll: UnEquipList, then ToInvenList, then ToEquipList", () => {
    const ev: EquipEvent = {
      seq: 1,
      path: "/item/equipAll",
      res: {
        CharUID: HERO_A,
        ToEquipList: [W1, H1, "0"],
        ToInvenList: [W2, "0", "0"],
        UnEquipList: [{ CharUID: HERO_B, ItemUID: H1 }],
      },
    };
    const { next, applied, skipped } = foldEquipEvents(snapshot(), [ev]);
    expect(owners(next)).toEqual({ [W1]: HERO_A, [W2]: "0", [H1]: HERO_A, [H2]: "0" });
    expect([applied, skipped]).toEqual([3, 0]);
  });

  it("an uid missing from the snapshot is skipped, never invented", () => {
    const { next, applied, skipped } = foldEquipEvents(snapshot(), [equip(1, { CharUID: HERO_A, ToEquipUID: "6199999999", ToInvenUID: W2 })]);
    expect(next.ItemList.map((it) => it.ItemUID)).toEqual([W1, W2, H1, H2]);
    expect(owners(next)[W2]).toBe("0");
    expect([applied, skipped]).toEqual([1, 1]);
  });

  it("numeric ids are accepted while exact, an unsafe one is skipped", () => {
    const ev = (to: number): EquipEvent => ({ seq: 1, path: "/item/equip", res: { CharUID: Number(HERO_A), ToEquipUID: to, ToInvenUID: 0 } });
    expect(owners(foldEquipEvents(snapshot(), [ev(Number(W1))]).next)[W1]).toBe(HERO_A);
    expect(foldEquipEvents(snapshot(), [ev(2 ** 60)]).skipped).toBe(1);
  });

  it("is idempotent: replaying the same events changes nothing", () => {
    const events = [
      equip(1, { CharUID: HERO_A, ToEquipUID: W1, ToInvenUID: W2 }),
      equip(2, { CharUID: HERO_A, UnEquipCharUID: HERO_B, ToEquipUID: H1 }),
    ];
    const once = foldEquipEvents(snapshot(), events);
    const twice = foldEquipEvents(once.next, events);
    expect(twice.next).toEqual(once.next);
    expect(twice.applied).toBe(0);
  });

  it("keeps the other keys and leaves the input untouched", () => {
    const raw = snapshot();
    const { next } = foldEquipEvents(raw, [equip(1, { CharUID: HERO_B, ToEquipUID: W1 })]);
    expect(next.PresetList).toEqual([{ Num: 1 }]);
    expect(owners(raw)[W1]).toBe("0");
  });

  // CWebRES_SingularityLoadDeck and its three siblings: one WSItemEquipAllData
  // per hero, each with its own CharUID (Lineup Record › Restore Team).
  it("loadDeck: each ItemEquipAllList entry as an equipAll onto its own CharUID, null and CharUID 0 skipped", () => {
    const X1 = "6200000011"; // free accessory
    const X2 = "6200000012"; // armor on B
    const raw = snapshot();
    raw.ItemList.push({ ItemUID: X1, CharUID: "0", ItemID: 5 }, { ItemUID: X2, CharUID: HERO_B, ItemID: 6 });
    const ev: EquipEvent = {
      seq: 1,
      path: "/singularity/loadDeck",
      res: {
        ItemEquipAllList: [
          // A takes W1, H1 (worn by B) and X1, gives W2 back to the inventory.
          { CharUID: HERO_A, ToEquipList: [W1, H1, X1], ToInvenList: [W2], UnEquipList: [{ CharUID: HERO_B, ItemUID: H1 }] },
          null,
          // Ignored by the client: would put X1 back in the inventory.
          { CharUID: 0, ToEquipList: [], ToInvenList: [X1], UnEquipList: [] },
          // B takes H2 and keeps X2.
          { CharUID: HERO_B, ToEquipList: [H2, X2], ToInvenList: [], UnEquipList: [] },
        ],
        CharList: [HERO_A, "0", "0", HERO_B],
      },
    };
    const { next, applied, skipped } = foldEquipEvents(raw, [ev]);
    expect(owners(next)).toEqual({ [W1]: HERO_A, [W2]: "0", [H1]: HERO_A, [H2]: HERO_B, [X1]: HERO_A, [X2]: HERO_B });
    expect([applied, skipped]).toEqual([5, 0]);
  });

  it("loadDeck: an empty ItemEquipAllList changes nothing", () => {
    const raw = snapshot();
    const { next, applied, skipped } = foldEquipEvents(raw, [{ seq: 1, path: "/worldBoss/loadDeck", res: { ItemEquipAllList: [], CharList: [] } }]);
    expect(next).toEqual(raw);
    expect([applied, skipped]).toEqual([0, 0]);
  });
});

const subs = (...ids: number[]) => ids.map((OptionID) => ({ OptionID, Level: 0, BaseLevel: 0 }));
// `WSItemData` as the wire spells it (cf. other responses carrying it):
// ItemUID a string, CharUID 0 a number, IsLock a number; no InvenType here.
const wire = (ItemUID: string, CharUID: string | number, ItemID: number, sub: number[], extra: Record<string, unknown> = {}) =>
  ({ ItemUID, CharUID, ItemID, Exp: 0, BreakLimitLevel: 0, Quantity: 1, SmeltingCount: 0, IsLock: 0, OptionList: [0, 0], SubOptionList: subs(...sub), SelectSubOptionNum: 99, SingularityStep: 0, SingularityLevel: 0, SingularityOptionID: 0, ...extra });
const byUid = (raw: { ItemList: Array<{ ItemUID: string }> }, id: string) =>
  raw.ItemList.find((it) => it.ItemUID === id) as Record<string, unknown> | undefined;

describe("foldEquipEvents — whole items (gems, substats)", () => {
  const EE = "6200000001"; // EE on A, one gem socketed
  const GEM = "6200000002"; // stack of that gem in the inventory
  const base = () => ({
    ItemList: [
      ...snapshot().ItemList,
      { ItemUID: EE, CharUID: HERO_A, ItemID: 9, IsLock: 1, InvenType: 0, SubOptionList: subs(15001, 0, 0, 0, 0) },
      { ItemUID: GEM, CharUID: "0", ItemID: 22030, Quantity: 3, IsLock: 0, InvenType: 0, SubOptionList: subs(0, 0, 0, 0, 0) },
    ],
    PresetList: [{ Num: 1 }],
  });
  const gemIds = (raw: { ItemList: Array<{ ItemUID: string }> }, id: string) =>
    (byUid(raw, id)!.SubOptionList as Array<{ OptionID: number }>).map((s) => s.OptionID);

  const insert = (seq: number): EquipEvent =>
    ({ seq, path: "/item/gemInsert", res: { Item: wire(EE, HERO_A, 9, [15001, 15002, 0, 0, 0], { IsLock: 1 }) } });
  const remove = (seq: number): EquipEvent => ({
    seq,
    path: "/item/gemRemove",
    res: { Item: wire(EE, HERO_A, 9, [15001, 0, 0, 0, 0], { IsLock: true }), ItemGem: wire("6200000003", 0, 22031, [0, 0, 0, 0, 0]), Asset_0: 70205983 },
  });

  it("gemInsert: the piece's gems change, its owner and snapshot-only fields stay", () => {
    const { next, applied, skipped } = foldEquipEvents(base(), [insert(1)]);
    expect(gemIds(next, EE)).toEqual([15001, 15002, 0, 0, 0]);
    expect(byUid(next, EE)).toMatchObject({ CharUID: HERO_A, IsLock: 1, InvenType: 0 });
    // The consumed gem stack isn't in the response: left as is.
    expect(byUid(next, GEM)!.Quantity).toBe(3);
    expect([applied, skipped]).toEqual([1, 0]);
  });

  it("gemRemove: the piece loses the gem, the gem item joins the inventory at the end", () => {
    const { next, applied } = foldEquipEvents(foldEquipEvents(base(), [insert(1)]).next, [remove(2)]);
    expect(gemIds(next, EE)).toEqual([15001, 0, 0, 0, 0]);
    expect(byUid(next, EE)).toMatchObject({ IsLock: 1, CharUID: HERO_A });
    expect(next.ItemList.at(-1)).toMatchObject({ ItemUID: "6200000003", CharUID: "0", ItemID: 22031 });
    expect(next.ItemList).toHaveLength(base().ItemList.length + 1);
    expect(applied).toBe(2);
  });

  it("subOptionChange: the substats are replaced", () => {
    const piece = wire(W2, HERO_A, 2, [160001, 160004, 160007, 160010, 0]);
    const { next, applied } = foldEquipEvents(base(), [{ seq: 1, path: "/item/subOptionChange", res: { ItemData: piece } }]);
    expect(byUid(next, W2)!.SubOptionList).toEqual(piece.SubOptionList);
    expect(byUid(next, W2)!.CharUID).toBe(HERO_A);
    expect(applied).toBe(1);
  });

  it("gemChangeOption: the piece and the gem item are both upserted", () => {
    const res = { Item: wire(EE, HERO_A, 9, [15004, 0, 0, 0, 0]), ItemGem: wire(GEM, "0", 22030, [0, 0, 0, 0, 0], { Quantity: 2 }), Asset_0: 1 };
    const { next, applied } = foldEquipEvents(base(), [{ seq: 1, path: "/item/gemChangeOption", res }]);
    expect(gemIds(next, EE)).toEqual([15004, 0, 0, 0, 0]);
    expect(byUid(next, GEM)!.Quantity).toBe(2);
    expect(applied).toBe(2);
  });

  it("mixes with equip moves in journal order", () => {
    const events = [
      equip(1, { CharUID: HERO_B, ToEquipUID: W2 }), // W2: A → B
      { seq: 2, path: "/item/subOptionChange", res: { ItemData: wire(W2, HERO_B, 2, [160002, 0, 0, 0, 0]) } },
      insert(3),
      equip(4, { CharUID: HERO_A, ToInvenUID: EE }), // EE off A, keeps its new gem
    ];
    const { next } = foldEquipEvents(base(), events);
    expect(byUid(next, W2)).toMatchObject({ CharUID: HERO_B });
    expect((byUid(next, W2)!.SubOptionList as unknown[])[0]).toEqual({ OptionID: 160002, Level: 0, BaseLevel: 0 });
    expect(byUid(next, EE)!.CharUID).toBe("0");
    expect(gemIds(next, EE)).toEqual([15001, 15002, 0, 0, 0]);
  });

  it("is idempotent: the last state of a uid wins, a replay changes nothing", () => {
    const events = [insert(1), remove(2), insert(3)];
    const once = foldEquipEvents(base(), events);
    expect(gemIds(once.next, EE)).toEqual([15001, 15002, 0, 0, 0]);
    const twice = foldEquipEvents(once.next, events);
    expect(twice.next).toEqual(once.next);
    expect(twice.applied).toBe(0);
  });

  it("an uid absent from the snapshot is added; a response without a usable item is skipped", () => {
    const fresh = wire("6299999999", HERO_B, 9, [15003, 0, 0, 0, 0]);
    const { next, applied, skipped } = foldEquipEvents(base(), [
      { seq: 1, path: "/item/gemInsert", res: { Item: fresh } },
      { seq: 2, path: "/item/gemInsert", res: {} },
      { seq: 3, path: "/item/subOptionChange", res: { ItemData: { ItemUID: 2 ** 60, CharUID: 0 } } },
    ]);
    expect(next.ItemList.at(-1)).toMatchObject({ ItemUID: "6299999999", CharUID: HERO_B });
    expect([applied, skipped]).toEqual([1, 2]);
  });
});

describe("foldEquipEvents — upgrades (enchant, limit break, smelting, merge, craft)", () => {
  const FODDER = "6300000001"; // free 1★ weapon, eaten by the enhance
  const STONE = "6300000002"; // enhance material stack
  const RESET = "6300000003"; // reset ticket stack
  const PIECE = "6300000004"; // smelting / limit-break material stack
  const base = () => ({
    ItemList: [
      ...snapshot().ItemList,
      { ItemUID: FODDER, CharUID: "0", ItemID: 5, Quantity: 1, InvenType: 0 },
      { ItemUID: STONE, CharUID: "0", ItemID: 30001, Quantity: 40, InvenType: 0 },
      { ItemUID: RESET, CharUID: "0", ItemID: 30002, Quantity: 2, InvenType: 0 },
      { ItemUID: PIECE, CharUID: "0", ItemID: 30003, Quantity: 7, InvenType: 0 },
    ],
    PresetList: [{ Num: 1 }],
  });
  // WSItemSimpleData / WSItemNormalData: uid + new stack count (+ ItemID).
  const simple = (ItemUID: string, Quantity: number, ItemID = 0) => ({ ItemUID, Quantity, ItemID });
  const uids = (raw: { ItemList: Array<{ ItemUID: string }> }) => raw.ItemList.map((it) => it.ItemUID);
  const enchant = (seq: number, exp: number, owner = HERO_A): EquipEvent => ({
    seq,
    path: "/item/enchant",
    res: { Item: wire(W2, owner, 2, [160001, 0, 0, 0, 0], { Exp: exp }), ItemList: [simple(FODDER, 0, 5), simple(STONE, 37, 30001)], Asset_0: 1 },
  });

  it("enchant: the piece is replaced, consumed materials removed or decremented", () => {
    const { next, applied, skipped } = foldEquipEvents(base(), [enchant(1, 1200)]);
    expect(byUid(next, W2)).toMatchObject({ Exp: 1200, CharUID: HERO_A });
    expect(byUid(next, FODDER)).toBeUndefined();
    expect(byUid(next, STONE)).toMatchObject({ Quantity: 37, InvenType: 0, ItemID: 30001 });
    expect(next.ItemList).toHaveLength(base().ItemList.length - 1);
    expect([applied, skipped]).toEqual([3, 0]);
  });

  it("enchantReset: the piece back to +0, the ticket decremented, the materials given back", () => {
    const res = {
      ResetItemData: wire(W2, HERO_A, 2, [160001, 0, 0, 0, 0], { Exp: 0 }),
      UseItemData: wire(RESET, 0, 30002, [0, 0, 0, 0, 0], { Quantity: 1 }),
      GetItemList: [simple(STONE, 43, 30001)],
      Asset_0: 1,
    };
    const { next, applied } = foldEquipEvents(foldEquipEvents(base(), [enchant(1, 1200)]).next, [{ seq: 2, path: "/item/enchantReset", res }]);
    expect(byUid(next, W2)!.Exp).toBe(0);
    // UseItemData only sets the count (CItemInventory.UpdateItem): the
    // snapshot's other fields stay.
    expect(byUid(next, RESET)).toEqual({ ItemUID: RESET, CharUID: "0", ItemID: 30002, Quantity: 1, InvenType: 0 });
    expect(byUid(next, STONE)!.Quantity).toBe(43);
    expect(applied).toBe(3);
  });

  it("breakLimit: the piece is replaced, the pieces it creates join the inventory", () => {
    const res = { Item: wire(W1, 0, 1, [0, 0, 0, 0, 0], { BreakLimitLevel: 1 }), ItemList: [wire("6300000099", 0, 30004, [0, 0, 0, 0, 0], { Quantity: 3 })], Asset_0: 1 };
    const { next, applied } = foldEquipEvents(base(), [{ seq: 1, path: "/item/breakLimit", res }]);
    expect(byUid(next, W1)).toMatchObject({ BreakLimitLevel: 1, CharUID: "0" });
    expect(next.ItemList.at(-1)).toMatchObject({ ItemUID: "6300000099", Quantity: 3, CharUID: "0" });
    expect(applied).toBe(2);
  });

  it("smelting and its reset: the piece's substats and count change, the source stack is decremented", () => {
    const smelt = { Item: wire(H1, HERO_B, 3, [160004, 0, 0, 0, 0], { SmeltingCount: 1 }), srcItem: { ItemUID: PIECE, Quantity: 6 }, Asset_0: 1 };
    const reset = { Item: wire(H1, HERO_B, 3, [160001, 0, 0, 0, 0], { SmeltingCount: 0 }), srcItem: { ItemUID: PIECE, Quantity: 5 }, Asset_0: 1 };
    const one = foldEquipEvents(base(), [{ seq: 1, path: "/item/smelting", res: smelt }]);
    expect(byUid(one.next, H1)).toMatchObject({ SmeltingCount: 1, CharUID: HERO_B });
    expect(byUid(one.next, PIECE)!.Quantity).toBe(6);
    expect(one.applied).toBe(2);
    const two = foldEquipEvents(one.next, [{ seq: 2, path: "/item/smeltingReset", res: reset }]);
    expect(byUid(two.next, H1)!.SmeltingCount).toBe(0);
    expect(byUid(two.next, PIECE)!.Quantity).toBe(5);
  });

  it("merge: the new item joins, the source stack is decremented (0 = gone)", () => {
    const res = { getItem: wire("6300000098", 0, 30005, [0, 0, 0, 0, 0]), useItem: wire(PIECE, 0, 30003, [0, 0, 0, 0, 0], { Quantity: 0 }), Asset_0: 1 };
    const { next, applied } = foldEquipEvents(base(), [{ seq: 1, path: "/item/merge", res }]);
    expect(byUid(next, PIECE)).toBeUndefined();
    expect(next.ItemList.at(-1)).toMatchObject({ ItemUID: "6300000098", ItemID: 30005 });
    expect(applied).toBe(2);
  });

  it("craft: the crafted pieces join, the materials and the additional item are decremented", () => {
    const res = {
      AdditionItem: wire(RESET, 0, 30002, [0, 0, 0, 0, 0], { Quantity: 1 }),
      MaterialItemList: [wire(STONE, 0, 30001, [0, 0, 0, 0, 0], { Quantity: 10 }), wire(PIECE, 0, 30003, [0, 0, 0, 0, 0], { Quantity: 0 })],
      CraftItemList: [wire("6300000097", 0, 7, [160001, 160002, 0, 0, 0]), wire("6300000096", 0, 7, [160003, 0, 0, 0, 0])],
      Asset_0: 1,
    };
    const { next, applied, skipped } = foldEquipEvents(base(), [{ seq: 1, path: "/item/craft", res }]);
    expect(uids(next).slice(-2)).toEqual(["6300000097", "6300000096"]);
    expect(byUid(next, RESET)!.Quantity).toBe(1);
    expect(byUid(next, STONE)!.Quantity).toBe(10);
    expect(byUid(next, PIECE)).toBeUndefined();
    expect([applied, skipped]).toEqual([5, 0]);
  });

  it("a simple entry whose uid the snapshot lacks is skipped; a response with nothing usable too", () => {
    const { next, applied, skipped } = foldEquipEvents(base(), [
      { seq: 1, path: "/item/enchant", res: { Item: wire(W2, HERO_A, 2, [160001, 0, 0, 0, 0], { Exp: 5 }), ItemList: [simple("6399999999", 3), { ItemUID: STONE, Quantity: -1 }] } },
      { seq: 2, path: "/item/dissolve", res: { ItemList: [] } },
      { seq: 3, path: "/item/smelting", res: { srcItem: { ItemUID: PIECE } } },
    ]);
    expect(uids(next)).toEqual(uids(base()));
    expect(byUid(next, STONE)!.Quantity).toBe(40);
    expect([applied, skipped]).toEqual([1, 4]);
  });

  it("mixes with equip moves and gem changes in journal order", () => {
    const events: EquipEvent[] = [
      equip(1, { CharUID: HERO_B, ToEquipUID: W2 }), // W2: A → B
      enchant(2, 900, HERO_B),
      equip(3, { CharUID: HERO_A, ToEquipUID: FODDER }), // consumed already: skipped
      { seq: 4, path: "/item/gemInsert", res: { Item: wire(W2, HERO_B, 2, [160001, 15002, 0, 0, 0], { Exp: 900 }) } },
    ];
    const { next, skipped } = foldEquipEvents(base(), events);
    expect(byUid(next, W2)).toMatchObject({ CharUID: HERO_B, Exp: 900 });
    expect((byUid(next, W2)!.SubOptionList as Array<{ OptionID: number }>)[1]!.OptionID).toBe(15002);
    expect(byUid(next, FODDER)).toBeUndefined();
    expect(skipped).toBe(1);
  });

  it("is idempotent, and an entry removed then upserted again comes back", () => {
    const events: EquipEvent[] = [
      enchant(1, 1200),
      { seq: 2, path: "/item/merge", res: { getItem: wire(FODDER, 0, 5, [0, 0, 0, 0, 0], { Quantity: 1 }), useItem: simple(PIECE, 2) } },
    ];
    const once = foldEquipEvents(base(), events);
    expect(byUid(once.next, FODDER)).toMatchObject({ ItemID: 5, Quantity: 1, CharUID: "0" });
    expect(byUid(once.next, STONE)!.Quantity).toBe(37);
    expect(byUid(once.next, PIECE)!.Quantity).toBe(2);
    const twice = foldEquipEvents(once.next, events);
    expect(twice.next).toEqual(once.next);
    expect(twice.applied).toBe(0);
  });

  // CItemInventory.RemoveItem → DeletePresetEquipUID: in every preset, the
  // first slot holding the removed uid becomes 0.
  describe("presets of a removed piece", () => {
    const withPresets = () => ({
      ...base(),
      PresetList: [
        { PresetType: 0, Num: 1, Name: "", ItemUIDList: [W2, FODDER, "0", "0", "0", "0", "0", "0"], Favorites: 0 },
        { PresetType: 0, Num: 2, Name: "", ItemUIDList: [Number(FODDER), 0, 0, 0, 0, 0, 0, 0], Favorites: 0 },
        { PresetType: 0, Num: 3, Name: "", ItemUIDList: [W1, H2, "0", "0", "0", "0", "0", "0"], Favorites: 0 },
      ],
    });
    const slots = (raw: { PresetList?: unknown }) => (raw.PresetList as Array<{ ItemUIDList: unknown[] }>).map((p) => p.ItemUIDList);

    it("an enchant that eats a preset's piece zeroes its slot, in the slot's own type", () => {
      const raw = withPresets();
      const { next, applied } = foldEquipEvents(raw, [enchant(1, 1200)]);
      expect(slots(next)).toEqual([
        [W2, "0", "0", "0", "0", "0", "0", "0"],
        [0, 0, 0, 0, 0, 0, 0, 0],
        [W1, H2, "0", "0", "0", "0", "0", "0"],
      ]);
      // A preset that didn't hold it keeps its ref; the input is untouched.
      expect((next.PresetList as unknown[])[2]).toBe(raw.PresetList[2]);
      expect(raw.PresetList[0]!.ItemUIDList[1]).toBe(FODDER);
      // W2, FODDER, STONE + the two slots cleared.
      expect(applied).toBe(5);
    });

    it("is idempotent, and a removed piece brought back stays out of the preset", () => {
      const events: EquipEvent[] = [
        enchant(1, 1200),
        { seq: 2, path: "/item/merge", res: { getItem: wire(FODDER, 0, 5, [0, 0, 0, 0, 0], { Quantity: 1 }), useItem: simple(PIECE, 2) } },
      ];
      const once = foldEquipEvents(withPresets(), events);
      expect(slots(once.next)[0]![1]).toBe("0");
      const twice = foldEquipEvents(once.next, events);
      expect(twice.next).toEqual(once.next);
      expect(twice.applied).toBe(0);
    });

    it("a removal that no preset holds leaves PresetList as is; one without ItemUIDList is tolerated", () => {
      const raw = withPresets();
      const dissolve: EquipEvent = { seq: 1, path: "/item/dissolve", req: { ItemList: [H1] }, res: { RewardList: [] } };
      expect(foldEquipEvents(raw, [dissolve]).next.PresetList).toBe(raw.PresetList);
      expect(foldEquipEvents(base(), [enchant(1, 1200)]).next.PresetList).toEqual([{ Num: 1 }]);
    });
  });
});

// The plugin journals the client's REQUEST for these (CWebREQ_ItemSell /
// CWebREQ_ItemDissolve / CWebREQ_ItemLock): the responses don't name the pieces.
describe("foldEquipEvents — sale, dissolve and lock (request-carrying lines)", () => {
  const base = () => ({
    ...snapshot(),
    ItemList: snapshot().ItemList.map((it) => ({ ...it, IsLock: 0 })),
    PresetList: [
      { PresetType: 0, Num: 1, Name: "", ItemUIDList: [W1, H2, "0", "0", "0", "0", "0", "0"], Favorites: 0 },
      { PresetType: 0, Num: 2, Name: "", ItemUIDList: [W2, "0", "0", "0", "0", "0", "0", "0"], Favorites: 0 },
    ],
  });
  const uids = (raw: { ItemList: Array<{ ItemUID: string }> }) => raw.ItemList.map((it) => it.ItemUID);
  const slots = (raw: { PresetList?: unknown }) => (raw.PresetList as Array<{ ItemUIDList: unknown[] }>).map((p) => p.ItemUIDList);
  const sell = (seq: number, ItemList: unknown[]): EquipEvent =>
    ({ seq, path: "/item/sell", req: { ItemList }, res: { ResultInfoList: [], Asset_0: 70205983 } });
  const lock = (seq: number, ItemUID: string, IsLock: boolean): EquipEvent =>
    ({ seq, path: "/item/lock", req: { ItemUID, IsLock }, res: {} });
  // CWebRES_ItemDissolve as captured: only RewardList (RT_TOTAL + RT_NORMAL),
  // the materials received at ItemUID 0 — no piece, no top-level ItemList.
  const reward = { ItemList: [{ ItemUID: "0", ItemID: 21102, Quantity: 40 }], AssetList: [{ AssetType: 0, Value: 1200 }] };
  const dissolveRes = { RewardList: [{ RewardType: "RT_TOTAL", ...reward }, { RewardType: "RT_NORMAL", ...reward }] };
  const dissolve = (seq: number, ItemList: unknown[]): EquipEvent =>
    ({ seq, path: "/item/dissolve", req: { ItemList }, res: dissolveRes });

  it("sell: each uid of the request leaves the inventory, off its hero and out of its preset", () => {
    const raw = base();
    const { next, applied, skipped } = foldEquipEvents(raw, [sell(1, [W2, H2])]);
    expect(uids(next)).toEqual([W1, H1]);
    expect(slots(next)).toEqual([
      [W1, "0", "0", "0", "0", "0", "0", "0"],
      ["0", "0", "0", "0", "0", "0", "0", "0"],
    ]);
    // W2 (on A), H2 + the two preset slots cleared.
    expect([applied, skipped]).toEqual([4, 0]);
    expect(uids(raw)).toEqual([W1, W2, H1, H2]);
  });

  it("sell: an uid the snapshot lacks is skipped, the others still leave", () => {
    const { next, applied, skipped } = foldEquipEvents(base(), [sell(1, ["6399999999", H1, "0", null])]);
    expect(uids(next)).toEqual([W1, W2, H2]);
    expect([applied, skipped]).toEqual([1, 3]);
  });

  it("dissolve: each uid of the request leaves, equipped or in a preset; the materials received aren't folded", () => {
    const raw = base();
    const { next, applied, skipped } = foldEquipEvents(raw, [dissolve(1, [W2, H2])]);
    expect(uids(next)).toEqual([W1, H1]);
    expect(slots(next)).toEqual([
      [W1, "0", "0", "0", "0", "0", "0", "0"],
      ["0", "0", "0", "0", "0", "0", "0", "0"],
    ]);
    // W2 (on A), H2 + the two preset slots cleared; nothing joins.
    expect([applied, skipped]).toEqual([4, 0]);
    expect(next.ItemList.some((it) => it.ItemID === 21102)).toBe(false);
    expect(uids(raw)).toEqual([W1, W2, H1, H2]);
  });

  it("dissolve without req (0.5.0 plugin journal) is skipped, and a response ItemList isn't read", () => {
    const events: EquipEvent[] = [
      { seq: 1, path: "/item/dissolve", res: dissolveRes },
      { seq: 2, path: "/item/dissolve", res: { ItemList: [{ ItemUID: H1, Quantity: 0 }], RewardList: [] } },
      { seq: 3, path: "/item/dissolve", req: { ItemList: ["6399999999", null] }, res: dissolveRes },
    ];
    const { next, applied, skipped } = foldEquipEvents(base(), events);
    expect(next.ItemList).toEqual(base().ItemList);
    expect([applied, skipped]).toEqual([0, 4]);
  });

  it("lock then unlock: IsLock follows the request, as a number", () => {
    const locked = foldEquipEvents(base(), [lock(1, W1, true)]);
    expect(byUid(locked.next, W1)!.IsLock).toBe(1);
    expect(locked.applied).toBe(1);
    const both = foldEquipEvents(base(), [lock(1, W1, true), lock(2, W1, false)]);
    expect(byUid(both.next, W1)!.IsLock).toBe(0);
    expect(both.applied).toBe(0);
  });

  it("a sale or lock line without a usable request is skipped, never thrown on", () => {
    const events: EquipEvent[] = [
      { seq: 1, path: "/item/lock", res: {} },
      { seq: 2, path: "/item/sell", res: { ResultInfoList: [], Asset_0: 1 } },
      { seq: 3, path: "/item/lock", req: { ItemUID: W1, IsLock: 1 }, res: {} },
      { seq: 4, path: "/item/lock", req: { ItemUID: "6399999999", IsLock: true }, res: {} },
      { seq: 5, path: "/item/sell", req: ["not", "an", "object"], res: {} },
      { seq: 6, path: "/item/sell", req: { ItemList: [] }, res: {} },
    ];
    const { next, applied, skipped } = foldEquipEvents(base(), events);
    expect(next.ItemList).toEqual(base().ItemList);
    expect([applied, skipped]).toEqual([0, 6]);
  });

  it("mixes with equip moves, upgrades and dissolves in journal order", () => {
    const events: EquipEvent[] = [
      equip(1, { CharUID: HERO_B, ToEquipUID: W1 }), // W1: free → B
      lock(2, W1, true),
      { seq: 3, path: "/item/enchant", res: { Item: wire(W1, HERO_B, 1, [160001, 0, 0, 0, 0], { Exp: 300, IsLock: 1 }), ItemList: [] } },
      dissolve(4, [H1]),
      sell(5, [H2]),
      equip(6, { CharUID: HERO_A, ToEquipUID: H2 }), // sold already: skipped
    ];
    const { next, skipped } = foldEquipEvents(base(), events);
    expect(byUid(next, W1)).toMatchObject({ CharUID: HERO_B, IsLock: 1, Exp: 300 });
    expect(uids(next)).toEqual([W1, W2]);
    expect(slots(next)[0]).toEqual([W1, "0", "0", "0", "0", "0", "0", "0"]);
    expect(skipped).toBe(1);
  });

  it("is idempotent: a replay onto the folded snapshot changes nothing", () => {
    const events: EquipEvent[] = [lock(1, W1, true), sell(2, [W2]), lock(3, H1, true), lock(4, H1, false), dissolve(5, [H2, H1])];
    const once = foldEquipEvents(base(), events);
    const twice = foldEquipEvents(once.next, events);
    expect(twice.next).toEqual(once.next);
    expect(twice.applied).toBe(0);
  });
});

// Gains, after CWebRES_DungeonComplete / DungeonUseSweepTicket /
// RecruitEquipmentRecruit / MailGetItem / EventBossReward / ShopBuy: the
// pieces in RewardList[].ItemList (CItemInventory.CreateItems), RewardType as
// the wire sends it (REWARD_TYPE: RT_TOTAL 0, RT_NORMAL 1, RT_FIRST 2).
describe("foldEquipEvents — pieces obtained (drop, sweep, recruit, mail, event boss, shop)", () => {
  const TICKET = "6400000001"; // sweep ticket / recruit item stack
  const NEW1 = "6400000101";
  const NEW2 = "6400000102";
  const NEW3 = "6400000103";
  const base = () => ({
    ItemList: [...snapshot().ItemList, { ItemUID: TICKET, CharUID: "0", ItemID: 40001, Quantity: 5, InvenType: 0 }],
    PresetList: [{ Num: 1 }],
  });
  const uids = (raw: { ItemList: Array<{ ItemUID: string }> }) => raw.ItemList.map((it) => it.ItemUID);
  const piece = (id: string, sub = 160001) => wire(id, 0, 7, [sub, 0, 0, 0, 0]);
  const reward = (RewardType: number, ItemList: unknown[]) => ({ RewardType, UserExp: 0, ItemList, AssetList: [], CharList: [] });

  it("dungeon/complete: the RT_TOTAL pieces join with all their fields, RT_FIRST adds nothing", () => {
    const res = { RewardList: [reward(2, [piece(NEW1)]), reward(0, [piece(NEW1), piece(NEW2, 160002)])], Asset_0: 1 };
    const { next, applied, skipped } = foldEquipEvents(base(), [{ seq: 1, path: "/dungeon/complete", res }]);
    expect(uids(next)).toEqual([...uids(base()), NEW1, NEW2]);
    expect(byUid(next, NEW2)).toEqual({ ...piece(NEW2, 160002), CharUID: "0" });
    expect([applied, skipped]).toEqual([2, 0]);
  });

  it("recruit/equip/recruit: the piece received joins, the recruit item's count follows UseItemList", () => {
    const res = { RewardList: [reward(0, [piece(NEW1)])], UseItemList: [wire(TICKET, 0, 40001, [0, 0, 0, 0, 0], { Quantity: 3 })] };
    const { next, applied, skipped } = foldEquipEvents(base(), [{ seq: 1, path: "/recruit/equip/recruit", res }]);
    expect(next.ItemList.at(-1)).toMatchObject({ ItemUID: NEW1, ItemID: 7 });
    expect(byUid(next, TICKET)).toEqual({ ItemUID: TICKET, CharUID: "0", ItemID: 40001, Quantity: 3, InvenType: 0 });
    expect([applied, skipped]).toEqual([2, 0]);
  });

  it("dungeon/useSweepTicket: the last ticket (Quantity 0) leaves, the pieces join", () => {
    const res = { RewardList: [reward(0, [piece(NEW1), piece(NEW2)]), reward(1, [piece(NEW3)])], ItemData: wire(TICKET, 0, 40001, [0, 0, 0, 0, 0], { Quantity: 0 }) };
    const { next, applied, skipped } = foldEquipEvents(base(), [{ seq: 1, path: "/dungeon/useSweepTicket", res }]);
    expect(byUid(next, TICKET)).toBeUndefined();
    expect(uids(next).slice(-2)).toEqual([NEW1, NEW2]);
    expect(byUid(next, NEW3)).toBeUndefined();
    expect([applied, skipped]).toEqual([3, 0]);
  });

  it("event/boss/reward: the pieces of every RewardList entry join", () => {
    const res = { RewardList: [reward(1, [piece(NEW1)]), reward(3, [piece(NEW2)]), null, { RewardType: 0 }] };
    const { next, applied, skipped } = foldEquipEvents(base(), [{ seq: 1, path: "/event/boss/reward", res }]);
    expect(uids(next).slice(-2)).toEqual([NEW1, NEW2]);
    expect([applied, skipped]).toEqual([2, 0]);
  });

  it("shop/buy: GetItem joins, a UseItem at uid 0 is ignored without a skip", () => {
    const res = { GetItem: piece(NEW1), UseItem: { ItemUID: "0", ItemID: 0, Quantity: 0 }, Asset_0: 1 };
    const { next, applied, skipped } = foldEquipEvents(base(), [{ seq: 1, path: "/shop/buy", res }]);
    expect(next.ItemList.at(-1)).toMatchObject({ ItemUID: NEW1 });
    expect([applied, skipped]).toEqual([1, 0]);
  });

  it("worldBoss/complete: the RT_TOTAL pieces of the grade and the clear rewards join (plugin 0.8.0)", () => {
    const res = { GradeRewardList: [reward(1, [piece(NEW3)]), reward(0, [piece(NEW1)])], ClearRewardList: [reward(0, [piece(NEW2)])] };
    const { next, applied, skipped } = foldEquipEvents(base(), [
      { seq: 1, path: "/worldBoss/complete", res },
      { seq: 2, path: "/worldBoss/complete", res: { GradeRewardList: null, ClearRewardList: [] } },
    ]);
    expect(byUid(next, NEW1)).toBeDefined();
    expect(byUid(next, NEW2)).toBeDefined();
    expect(byUid(next, NEW3)).toBeUndefined();
    expect([applied, skipped]).toEqual([2, 0]);
  });

  it("a gain without any piece (mail without RT_TOTAL, a hero bought) changes nothing and skips nothing", () => {
    const raw = base();
    const { next, applied, skipped } = foldEquipEvents(raw, [
      { seq: 1, path: "/mail/getItem", res: { RewardList: [reward(1, [piece(NEW1)])] } },
      { seq: 2, path: "/shop/buy", res: { GetItem: { ItemUID: 0, Quantity: 0 }, UseItem: { ItemUID: "0", Quantity: 0 }, GetCharacter: { CharID: 1 } } },
      { seq: 3, path: "/dungeon/complete", res: { RewardList: [reward(0, [{ ItemUID: "0", ItemID: 21102, Quantity: 40 }])] } },
    ]);
    expect(next).toEqual(raw);
    expect([applied, skipped]).toEqual([0, 0]);
  });

  it("is idempotent: a replay onto the folded snapshot changes nothing", () => {
    const events: EquipEvent[] = [
      { seq: 1, path: "/dungeon/complete", res: { RewardList: [reward(0, [piece(NEW1)])] } },
      { seq: 2, path: "/recruit/equip/recruit", res: { RewardList: [reward(0, [piece(NEW2)])], UseItemList: [{ ItemUID: TICKET, Quantity: 4 }] } },
    ];
    const once = foldEquipEvents(base(), events);
    const twice = foldEquipEvents(once.next, events);
    expect(twice.next).toEqual(once.next);
    expect(twice.applied).toBe(0);
  });
});

describe("foldEquipEvents — custom craft and gem merge", () => {
  const GA = "6500000001"; // gem stack, 3
  const GB = "6500000002"; // gem stack, 1
  const GC = "6500000003"; // gem stack, 2
  const OUT1 = "6500000101"; // gem obtained
  const OUT2 = "6500000102"; // gem obtained
  const CUSTOM = "6500000201"; // custom gear piece crafted
  const gem = (ItemUID: string, Quantity: number, ItemID = 50001) => ({ ItemUID, CharUID: "0", ItemID, Quantity, InvenType: 0 });
  const base = () => ({
    ItemList: [...snapshot().ItemList, gem(GA, 3), gem(GB, 1), gem(GC, 2)],
    PresetList: [{ Num: 1 }],
  });
  const uids = (raw: { ItemList: Array<{ ItemUID: string }> }) => raw.ItemList.map((it) => it.ItemUID);
  const reward = (RewardType: number, ItemList: unknown[]) => ({ RewardType, UserExp: 0, ItemList, AssetList: [], CharList: [] });
  const merge = (seq: number, IsSingle: boolean, ItemUIDList: string[], res: Record<string, unknown>): EquipEvent =>
    ({ seq, path: "/item/gemMerge", req: { ItemUIDList, IsSingle }, res });

  it("customCraft: the piece joins the end of ItemList with all its fields, at Quantity 1", () => {
    const piece = wire(CUSTOM, 0, 9101, [160001, 160002, 0, 0, 0], { Quantity: 0 });
    const res = { ItemCustomData: {}, ItemData: piece, ItemCustomResetTime: "2026-11-06T00:00:00Z", Asset_0: 1000 };
    const { next, applied, skipped } = foldEquipEvents(base(), [{ seq: 1, path: "/item/customCraft", res }]);
    expect(uids(next)).toEqual([...uids(base()), CUSTOM]);
    expect(next.ItemList.at(-1)).toEqual({ ...piece, CharUID: "0", Quantity: 1 });
    expect([applied, skipped]).toEqual([1, 0]);
  });

  it("gemMerge single: two stacks lose 1 (0 = gone), UseItemList sets the other's new count, the RT_NORMAL gem joins", () => {
    const res = {
      RewardList: [reward(0, [gem(OUT2, 1, 50002)]), reward(1, [gem(OUT1, 1, 50002)])],
      UseItemList: [gem(GA, 2)],
      ResultInfoList: [],
      Asset_0: 1,
    };
    const { next, applied, skipped } = foldEquipEvents(base(), [merge(1, true, [GA, GB], res)]);
    expect(byUid(next, GB)).toBeUndefined();
    expect(byUid(next, GA)).toEqual(gem(GA, 2));
    expect(byUid(next, GC)).toEqual(gem(GC, 2));
    expect(byUid(next, OUT1)).toEqual(gem(OUT1, 1, 50002));
    expect(byUid(next, OUT2)).toBeUndefined(); // the RT_TOTAL entry isn't applied
    expect(next.ItemList.at(-1)).toMatchObject({ ItemUID: OUT1 });
    expect([applied, skipped]).toEqual([3, 0]);
  });

  it("gemMerge single on one stack listed twice: it loses 2 before UseItemList", () => {
    const res = { RewardList: [reward(1, [gem(OUT1, 1, 50002)])], UseItemList: [] };
    const { next, applied, skipped } = foldEquipEvents(base(), [merge(1, true, [GA, GA], res)]);
    expect(byUid(next, GA)).toEqual(gem(GA, 1));
    expect([applied, skipped]).toEqual([2, 0]);
  });

  it("gemMerge total: each uid of the request leaves, the gems obtained join", () => {
    const res = { RewardList: [reward(1, [gem(OUT1, 1, 50002), gem(OUT2, 2, 50003)])], UseItemList: [], Asset_0: 1 };
    const { next, applied, skipped } = foldEquipEvents(base(), [merge(1, false, [GA, GB, GC], res)]);
    expect(uids(next)).toEqual([...uids(snapshot()), OUT1, OUT2]);
    expect(byUid(next, OUT2)).toEqual(gem(OUT2, 2, 50003));
    expect([applied, skipped]).toEqual([5, 0]);
  });

  it("gemMerge total: a leftover stack comes back through UseItemList, one at 0 isn't created", () => {
    const res = { RewardList: [reward(1, [gem(OUT1, 1, 50002)])], UseItemList: [gem(GA, 1), gem(GC, 0)] };
    const { next, applied, skipped } = foldEquipEvents(base(), [merge(1, false, [GA, GC], res)]);
    expect(byUid(next, GA)).toEqual(gem(GA, 1));
    expect(byUid(next, GC)).toBeUndefined();
    expect(byUid(next, GB)).toEqual(gem(GB, 1));
    expect([applied, skipped]).toEqual([3, 0]);
  });

  it("gemMerge: an uid the snapshot lacks is skipped; a line without a usable req is skipped whole", () => {
    const res = { RewardList: [reward(1, [gem(OUT1, 1, 50002)])], UseItemList: [] };
    const missing = foldEquipEvents(base(), [merge(1, false, [GB, "6599999999"], res)]);
    expect(byUid(missing.next, GB)).toBeUndefined();
    expect(byUid(missing.next, OUT1)).toBeDefined();
    expect([missing.applied, missing.skipped]).toEqual([2, 1]);
    const raw = base();
    const noReq = foldEquipEvents(raw, [
      { seq: 1, path: "/item/gemMerge", res },
      { seq: 2, path: "/item/gemMerge", req: { ItemUIDList: [GA] }, res },
      { seq: 3, path: "/item/gemMerge", req: { ItemUIDList: GA, IsSingle: true }, res },
    ]);
    expect(noReq.next).toEqual(raw);
    expect([noReq.applied, noReq.skipped]).toEqual([0, 3]);
  });

  it("is idempotent when UseItemList carries the used stacks: a replay changes nothing", () => {
    const events: EquipEvent[] = [
      { seq: 1, path: "/item/customCraft", res: { ItemData: wire(CUSTOM, 0, 9101, [160001, 0, 0, 0, 0]) } },
      merge(2, true, [GA, GC], { RewardList: [reward(1, [gem(OUT1, 1, 50002)])], UseItemList: [gem(GA, 2), gem(GC, 1)] }),
      merge(3, false, [GB], { RewardList: [reward(1, [gem(OUT2, 1, 50003)])], UseItemList: [] }),
    ];
    const once = foldEquipEvents(base(), events);
    const twice = foldEquipEvents(once.next, events);
    expect(twice.next).toEqual(once.next);
    expect(twice.applied).toBe(0);
  });
});

describe("foldEquipEvents — plugin 0.6.0 gestures", () => {
  const PRISM = "6170037189";
  const BOX = "6170034063";
  const TOKEN = "6113842954";
  const base = () => ({
    ItemList: [
      { ItemUID: W1, CharUID: "0", ItemID: 1, Exp: 0, SpecialOptionID: 7 },
      { ItemUID: W2, CharUID: HERO_A, ItemID: 2, SingularityLevel: 1 },
      { ItemUID: PRISM, CharUID: "0", ItemID: 16122, Quantity: 3 },
      { ItemUID: BOX, CharUID: "0", ItemID: 30384, Quantity: 2 },
      { ItemUID: TOKEN, CharUID: "0", ItemID: 24004, Quantity: 568 },
    ],
    PresetList: [{ PresetType: 0, Num: 1, Name: "QQ==", ItemUIDList: [Number(W2)], Favorites: 0 }],
  });
  const ev = (seq: number, path: string, res: unknown, req?: unknown): EquipEvent => ({ seq, path, res, ...(req ? { req } : {}) });
  const byUid = (raw: { ItemList: Array<Record<string, unknown>> }) => Object.fromEntries(raw.ItemList.map((it) => [it.ItemUID, it]));

  it("special enhance and Singularity: the piece in full, the stacks spent", () => {
    const { next } = foldEquipEvents(base(), [
      ev(1, "/item/enchantSpecial", { Asset_0: 5, Item: { ItemUID: W1, CharUID: "0", ItemID: 1, Exp: 9000 }, ItemList: [{ ItemUID: TOKEN, Quantity: 500 }] }),
      ev(2, "/item/singularity/stepUp", { TargetItemData: { ItemUID: W2, CharUID: HERO_A, ItemID: 2, SingularityLevel: 3 }, AssetList: [], ItemList: [] }),
    ]);
    expect(byUid(next)[W1]).toMatchObject({ Exp: 9000, SpecialOptionID: 7 });
    expect(byUid(next)[W2]).toMatchObject({ SingularityLevel: 3 });
    expect(byUid(next)[TOKEN]!.Quantity).toBe(500);
  });

  it("prisms: socketed (the stack's new count), changed into nothing (the request's uid leaves)", () => {
    const { next, skipped } = foldEquipEvents(base(), [
      ev(1, "/item/prismInsert", { Item: { ItemUID: W2, CharUID: HERO_A, ItemID: 2 }, ItemGemList: [{ ItemUID: PRISM, Quantity: 2 }] }),
      ev(2, "/item/prismChangeOption", { Item: null, RewardList: [{ RewardType: 0, ItemList: [{ ItemUID: "6170042797", CharUID: 0, ItemID: 16141, Quantity: 4 }] }], Asset_0: 1 }, { ItemUID: PRISM }),
    ]);
    expect(byUid(next)[PRISM]).toBeUndefined();
    expect(byUid(next)["6170042797"]).toMatchObject({ ItemID: 16141, Quantity: 4 });
    expect(skipped).toBe(0);
  });

  it("a box opened: one fewer, the RT_NORMAL reward joins", () => {
    const { next } = foldEquipEvents(base(), [
      ev(1, "/item/useBox", { Item: { ItemUID: BOX, Quantity: 1 }, RewardList: [{ RewardType: 1, ItemList: [{ ItemUID: "6170042528", CharUID: 0, ItemID: 61006, Quantity: 9 }] }] }),
    ]);
    expect(byUid(next)[BOX]!.Quantity).toBe(1);
    expect(byUid(next)["6170042528"]).toMatchObject({ ItemID: 61006, Quantity: 9 });
  });

  it("hero gestures and Personal Gift: the materials spent", () => {
    const { next } = foldEquipEvents(base(), [
      ev(1, "/character/skillEnchant", { Character: { CharUID: HERO_A }, Asset_0: 1, ItemList: [{ ItemUID: TOKEN, Quantity: 560 }] }),
      ev(2, "/gift/enchant", { AssetList: [], UseItemList: [{ ItemUID: TOKEN, Quantity: 540 }] }, { GiftID: 1001, Level: 1, CharID: 2000037 }),
    ]);
    expect(byUid(next)[TOKEN]!.Quantity).toBe(540);
  });

  it("presets edited in game: written, locked, deleted", () => {
    const write = ev(1, "/item/presetUpdate", {}, { PresetType: 0, Num: 2, Name: "Qg==", ItemList: [Number(W1)], IsFavorites: 1, IsLock: 1 });
    const { next, applied } = foldEquipEvents(base(), [write]);
    expect(next.PresetList).toEqual([
      { PresetType: 0, Num: 1, Name: "QQ==", ItemUIDList: [Number(W2)], Favorites: 0 },
      { PresetType: 0, Num: 2, Name: "Qg==", ItemUIDList: [Number(W1)], Favorites: 1 },
    ]);
    expect(byUid(next)[W1]!.IsLock).toBe(1);
    expect(applied).toBe(2);
    const gone = foldEquipEvents(next, [write, ev(2, "/item/presetDelete", {}, { PresetType: 0, Num: 1 })]).next;
    expect(gone.PresetList!.map((p) => p.Num)).toEqual([2]);
    expect(foldEquipEvents(base(), [ev(1, "/item/presetDelete", {})]).skipped).toBe(1);
  });

  it("presets reordered in game: the list's whole order, the other type's untouched; a replay changes nothing", () => {
    const order = (PresetType: number, ...nums: number[]) => ({ PresetType, SortOrder: nums.map((Num, i) => ({ Num, SortOrder: nums.length - i })) });
    const raw = { ...base(), PresetOrderList: [order(0, 1, 2), order(1, 5)] };
    // The client writes 0 inside whatever the list: the request's own type counts.
    const move = ev(1, "/item/presetOrderUpdate", {}, { PresetType: 0, PresetOrderList: [order(0, 2, 1)] });
    const once = foldEquipEvents(raw, [move]);
    expect(once.next.PresetOrderList).toEqual([order(0, 2, 1), order(1, 5)]);
    expect(once).toMatchObject({ applied: 1, skipped: 0 });
    expect(foldEquipEvents(once.next, [move])).toMatchObject({ next: once.next, applied: 0 });
    const master = ev(2, "/item/presetOrderUpdate", {}, { PresetType: 1, PresetOrderList: [order(0, 6, 5)] });
    expect(foldEquipEvents(raw, [master]).next.PresetOrderList).toEqual([order(0, 1, 2), order(1, 6, 5)]);
    // No order yet in the snapshot; a line without a request.
    expect(foldEquipEvents(base(), [move]).next).toMatchObject({ PresetOrderList: [order(0, 2, 1)] });
    expect(foldEquipEvents(raw, [ev(1, "/item/presetOrderUpdate", {})])).toMatchObject({ applied: 0, skipped: 1 });
  });

  it("is idempotent: a replay onto the folded snapshot changes nothing", () => {
    const events = [
      ev(1, "/item/prismInsert", { Item: { ItemUID: W2, CharUID: HERO_A, ItemID: 2 }, ItemGemList: [{ ItemUID: PRISM, Quantity: 2 }] }),
      ev(2, "/item/presetUpdate", {}, { PresetType: 0, Num: 1, Name: "QQ==", ItemList: [Number(W1)], IsFavorites: 0, IsLock: 0 }),
      ev(3, "/item/useBox", { Item: { ItemUID: BOX, Quantity: 1 }, RewardList: [] }),
    ];
    const once = foldEquipEvents(base(), events).next;
    expect(foldEquipEvents(once, events)).toMatchObject({ next: once, applied: 0 });
  });
});

describe("foldEquipEvents — any reward (plugin 0.7.0)", () => {
  const raw = { ItemList: [{ ItemUID: "1", CharUID: "0", ItemID: 30205, Quantity: 5 }, { ItemUID: "2", CharUID: "0", ItemID: 24004, Quantity: 9 }] };
  const ev = (path: string, res: unknown) => ({ seq: 1, at: "", path, res });
  const fold = (path: string, res: unknown) => {
    const { next, skipped } = foldEquipEvents(raw, [ev(path, res)]);
    return { items: next.ItemList.map((i) => `${i.ItemUID}:${String(i.Quantity)}`), skipped };
  };

  it("the end of a Rift: the RT_TOTAL pieces join, the stacks take their new count", () => {
    const res = { ChaosRiftInfo: {}, RewardList: [{ RewardType: 1, ItemList: [{ ItemUID: "1", Quantity: 2 }] }, { RewardType: 0, ItemList: [{ ItemUID: "9", CharUID: 0, ItemID: 301000, Quantity: 1 }, { ItemUID: "1", Quantity: 7 }] }] };
    expect(fold("/chaosRift/complete", res)).toEqual({ items: ["1:7", "2:9", "9:1"], skipped: 0 });
  });

  it("a Depth reward: one reward, not a list", () => {
    expect(fold("/chaosRift/depth/reward/confirm", { RewardList: { RewardType: 0, ItemList: [{ ItemUID: "9", ItemID: 300000, Quantity: 1 }] } }).items).toEqual(["1:5", "2:9", "9:1"]);
  });

  it("a craft of consumables: the materials spent, the reward", () => {
    expect(fold("/item/craftConsume", { MaterialItemList: [{ ItemUID: "2", Quantity: 0 }], RewardList: [{ RewardType: 0, ItemList: [{ ItemUID: "1", Quantity: 6 }] }] }).items).toEqual(["1:6"]);
  });

  it("gold only, or no reward: nothing changes, nothing skipped", () => {
    expect(fold("/mission/reward", { RewardList: [{ RewardType: 0, AssetList: [], ItemList: [] }] })).toEqual({ items: ["1:5", "2:9"], skipped: 0 });
    expect(fold("/mission/reward", { RewardList: null })).toEqual({ items: ["1:5", "2:9"], skipped: 0 });
  });
});

describe("parseEquipJournal", () => {
  it("reads complete lines only and drops malformed ones", () => {
    const text = [
      JSON.stringify(equip(1, { CharUID: HERO_B, ToEquipUID: W1 })),
      "not json",
      JSON.stringify({ seq: 2, path: "/item/equip", res: {} }),
      '{"seq":3,"path":"/item/eq', // torn: the plugin is mid-append
    ].join("\n");
    expect(parseEquipJournal(text).map((e) => e.seq)).toEqual([1, 2]);
    expect(parseEquipJournal("")).toEqual([]);
  });
});

describe("createEquipJournalFollower", () => {
  function folder() {
    const dir = mkdtempSync(join(tmpdir(), "gs-eq-"));
    const file = join(dir, "user_item.json");
    writeFileSync(file, JSON.stringify(snapshot()));
    // Back-date it, so a rewrite always shows a different mtime.
    utimesSync(file, new Date(2026, 0, 1), new Date(2026, 0, 1));
    const journal = (events: EquipEvent[]) =>
      writeFileSync(join(dir, EQUIP_JOURNAL), events.map((e) => JSON.stringify(e) + "\n").join(""));
    const read = () => owners(JSON.parse(readFileSync(file, "utf-8")) as ReturnType<typeof snapshot>);
    return { dir, file, journal, read };
  }

  it("folds new lines once, then stays idle until the journal grows", () => {
    const f = folder();
    const follower = createEquipJournalFollower(f.dir);
    f.journal([equip(1, { CharUID: HERO_B, ToEquipUID: W1 })]);
    expect(follower.sync()).toBe(1);
    expect(f.read()[W1]).toBe(HERO_B);
    const mtime = statSync(f.file).mtimeMs;
    expect(follower.sync()).toBe(0);
    expect(statSync(f.file).mtimeMs).toBe(mtime);
    f.journal([equip(1, { CharUID: HERO_B, ToEquipUID: W1 }), equip(2, { CharUID: HERO_A, ToInvenUID: W2 })]);
    expect(follower.sync()).toBe(1);
    expect(f.read()).toMatchObject({ [W1]: HERO_B, [W2]: "0" });
  });

  it("an inventory the game writes meanwhile stays; the next look folds onto it", () => {
    const f = folder();
    const follower = createEquipJournalFollower(f.dir);
    f.journal([equip(1, { CharUID: HERO_B, ToEquipUID: W1 })]);
    onRead.snapshot = () => writeFileSync(f.file, JSON.stringify({ ...snapshot(), ItemList: snapshot().ItemList.slice(0, 3) }));
    expect(follower.sync()).toBe(0);
    expect(f.read()).toEqual({ [W1]: "0", [W2]: HERO_A, [H1]: HERO_B });
    expect(follower.sync()).toBe(1);
    expect(f.read()).toEqual({ [W1]: HERO_B, [W2]: HERO_A, [H1]: HERO_B });
  });

  it("remembers what it folded across an app restart", () => {
    const f = folder();
    f.journal([equip(1, { CharUID: HERO_B, ToEquipUID: W1 })]);
    expect(createEquipJournalFollower(f.dir).sync()).toBe(1);
    const mtime = statSync(f.file).mtimeMs;
    expect(createEquipJournalFollower(f.dir).sync()).toBe(0);
    expect(statSync(f.file).mtimeMs).toBe(mtime);
  });

  it("starts from zero after a truncation by a new /user/item", () => {
    const f = folder();
    const follower = createEquipJournalFollower(f.dir);
    f.journal([equip(1, { CharUID: HERO_B, ToEquipUID: W1 }), equip(2, { CharUID: HERO_A, ToInvenUID: W2 })]);
    expect(follower.sync()).toBe(2);
    // New lobby: the plugin empties the journal, then rewrites the snapshot.
    f.journal([]);
    writeFileSync(f.file, JSON.stringify(snapshot()));
    expect(follower.sync()).toBe(0);
    expect(f.read()[W1]).toBe("0");
    // A new move after the lobby lands on the fresh snapshot.
    f.journal([equip(3, { CharUID: HERO_A, ToEquipUID: H2 })]);
    expect(follower.sync()).toBe(1);
    expect(f.read()).toMatchObject({ [H2]: HERO_A, [W1]: "0", [W2]: HERO_A });
  });

  it("replays a new game session whose seq restarted at 1, even unseen while empty", () => {
    const f = folder();
    const follower = createEquipJournalFollower(f.dir);
    f.journal([equip(1, { CharUID: HERO_B, ToEquipUID: W1 }), equip(2, { CharUID: HERO_A, ToInvenUID: W2 })]);
    expect(follower.sync()).toBe(2);
    // Game restarted: login rewrote the snapshot and truncated, then one move.
    writeFileSync(f.file, JSON.stringify(snapshot()));
    f.journal([equip(1, { CharUID: HERO_A, ToEquipUID: H2 })]);
    expect(follower.sync()).toBe(1);
    expect(f.read()).toMatchObject({ [H2]: HERO_A, [W1]: "0", [W2]: HERO_A });
  });

  it("reads and parses nothing while the journal's size and mtime and the snapshot's mtime hold", () => {
    const f = folder();
    const follower = createEquipJournalFollower(f.dir);
    f.journal([equip(1, { CharUID: HERO_B, ToEquipUID: W1 })]);
    expect(follower.sync()).toBe(1);
    reads.clear();
    for (let i = 0; i < 10; i++) expect(follower.sync()).toBe(0);
    expect(readsOf(EQUIP_JOURNAL)).toBe(0);
    expect(readsOf("user_item.json")).toBe(0);
    // Journal touched without a new line: read once, the snapshot not parsed.
    const later = new Date(Date.now() + 60_000);
    utimesSync(join(f.dir, EQUIP_JOURNAL), later, later);
    expect(follower.sync()).toBe(0);
    expect(follower.sync()).toBe(0);
    expect(readsOf(EQUIP_JOURNAL)).toBe(1);
    expect(readsOf("user_item.json")).toBe(0);
    // Snapshot replaced underneath (a lobby): journal re-read, snapshot parsed and refolded.
    writeFileSync(f.file, JSON.stringify(snapshot()));
    utimesSync(f.file, new Date(2026, 0, 2), new Date(2026, 0, 2));
    expect(follower.sync()).toBe(1);
    expect(readsOf(EQUIP_JOURNAL)).toBe(2);
    expect(readsOf("user_item.json")).toBe(1);
    expect(f.read()[W1]).toBe(HERO_B); // (the test's own read: one more)
    // A new line: read and folded again.
    f.journal([equip(1, { CharUID: HERO_B, ToEquipUID: W1 }), equip(2, { CharUID: HERO_A, ToInvenUID: W2 })]);
    expect(follower.sync()).toBe(1);
    expect(readsOf(EQUIP_JOURNAL)).toBe(3);
    expect(readsOf("user_item.json")).toBe(3);
  });

  it("reads nothing after the app's own write-back either", () => {
    const f = folder();
    const follower = createEquipJournalFollower(f.dir);
    f.journal([equip(1, { CharUID: HERO_B, ToEquipUID: W1 })]);
    expect(follower.sync()).toBe(1);
    writeFileSync(f.file, JSON.stringify(snapshot()));
    follower.noteSnapshotWritten();
    reads.clear();
    expect(follower.sync()).toBe(0);
    expect(readsOf(EQUIP_JOURNAL)).toBe(0);
    expect(readsOf("user_item.json")).toBe(0);
    expect(f.read()[W1]).toBe("0");
  });

  it("does not replay the journal over the app's own write-back", () => {
    const f = folder();
    const follower = createEquipJournalFollower(f.dir);
    f.journal([equip(1, { CharUID: HERO_B, ToEquipUID: W1 })]);
    expect(follower.sync()).toBe(1);
    // Game closed, local edit: W1 back to the inventory.
    const edited = snapshot();
    writeFileSync(f.file, JSON.stringify(edited));
    follower.noteSnapshotWritten();
    expect(follower.sync()).toBe(0);
    expect(f.read()[W1]).toBe("0");
  });
});
