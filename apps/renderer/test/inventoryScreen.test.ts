// InventoryScreen's effects (drill from Gear › Overview or from the Worklist, auto-prune of the pills), its
// Apply handler and its session-kept selection, run through a minimal hooks runtime: Vitest runs in the
// `node` environment (no DOM), so `react` is mocked with state / memo / effect
// slots, the component is called as a plain function and the effects of a
// render run in declaration order after it, like a React commit. The returned
// tree is only read for the props handed to SlotBar, FilterModal and
// ItemDetail.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GameData, GearPiece, GearSlot, Inventory, Lineup } from "@gear-solver/core";
import { toUiPiece, type UiPiece } from "../src/design/adapter.js";
import { emptyFilters, FILTER_CODEC, FILTERS_STORAGE_KEY, type FilterState } from "../src/screens/inventory/filters.js";
import { SCRAP_5, SCRAP_6, SCRAP_NON_LEGENDARY, SCRAP_TALISMAN_5, saveInventoryFilterPreset } from "../src/lib/storage/inventoryFilterPresets.js";

import { rulesCodec } from "../src/lib/inventory/scrapRules.js";

/** One reference, as App passes it. */
const NO_LINEUPS: [] = [];

const runtime = vi.hoisted(() => {
  type Slot = { value?: unknown; deps?: unknown[]; set?: (next: unknown) => void };
  const instances = new Map<string, Slot[]>();
  let slots: Slot[] = [];
  let cursor = 0;
  let pending: Array<() => void> = [];
  let dirty = false;
  const changed = (prev: unknown[] | undefined, next: unknown[] | undefined) =>
    !prev || !next || prev.length !== next.length || prev.some((v, i) => !Object.is(v, next[i]));
  const slot = (): Slot => (slots[cursor++] ??= {});
  return {
    reset() { instances.clear(); },
    /** Render, run the effects, re-render while state changed. `key` names
     *  the component instance whose hook slots are used. */
    render<T>(component: () => T, key = "screen"): T {
      if (!instances.has(key)) instances.set(key, []);
      for (let pass = 0; pass < 20; pass++) {
        slots = instances.get(key)!;
        cursor = 0;
        pending = [];
        dirty = false;
        const out = component();
        for (const effect of pending) effect();
        if (!dirty) return out;
      }
      throw new Error("render loop");
    },
    hooks: {
      useState(initial: unknown) {
        const s = slot();
        if (!s.set) {
          s.value = typeof initial === "function" ? (initial as () => unknown)() : initial;
          s.set = (next) => {
            const v = typeof next === "function" ? (next as (p: unknown) => unknown)(s.value) : next;
            if (!Object.is(v, s.value)) { s.value = v; dirty = true; }
          };
        }
        return [s.value, s.set];
      },
      useMemo(factory: () => unknown, deps?: unknown[]) {
        const s = slot();
        if (changed(s.deps, deps)) { s.value = factory(); s.deps = deps; }
        return s.value;
      },
      useCallback(fn: unknown, deps?: unknown[]) {
        const s = slot();
        if (changed(s.deps, deps)) { s.value = fn; s.deps = deps; }
        return s.value;
      },
      useRef(initial: unknown) {
        const s = slot();
        s.value ??= { current: initial };
        return s.value;
      },
      useEffect(effect: () => void, deps?: unknown[]) {
        const s = slot();
        if (changed(s.deps, deps)) { s.deps = deps; pending.push(effect); }
      },
    },
  };
});

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), ...runtime.hooks }));
vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  createPortal: (children: unknown) => children,
}));
(globalThis as { document?: unknown }).document ??= { body: null, addEventListener: () => {}, removeEventListener: () => {} };

const { InventoryScreen } = await import("../src/screens/inventory/InventoryScreen.js");
const { SlotBar, SubTabBar } = await import("../src/screens/inventory/InventoryTabs.js");
const { FilterButton, FilterModal } = await import("../src/screens/inventory/FilterModal.js");
const { SearchField } = await import("../src/screens/inventory/SearchField.js");
const { Modal } = await import("../src/design/Modal.js");
const { SortHeader } = await import("../src/screens/inventory/SortHeader.js");
const { ScrapCard } = await import("../src/screens/inventory/ScrapCard.js");
const { SortOutView } = await import("../src/screens/inventory/SortOutView.js");
const { SortOutPanel } = await import("../src/screens/inventory/SortOutPanel.js");
const { VirtualGearGrid } = await import("../src/screens/inventory/VirtualGearGrid.js");
const { ItemDetail } = await import("../src/screens/inventory/ItemDetail.js");

// Map-backed Storage stubs — the screen's view state lives in sessionStorage,
// the filter presets in localStorage.
const stub = (m: Map<string, string>) => ({
  getItem: (k: string) => m.get(k) ?? null,
  setItem: (k: string, v: string) => void m.set(k, String(v)),
  removeItem: (k: string) => void m.delete(k),
  clear: () => m.clear(),
  key: () => null,
  get length() { return m.size; },
}) as Storage;
const session = new Map<string, string>();
const local = new Map<string, string>();
beforeEach(() => {
  runtime.reset();
  session.clear();
  local.clear();
  (globalThis as { sessionStorage?: Storage }).sessionStorage = stub(session);
  (globalThis as { localStorage?: Storage }).localStorage = stub(local);
});

const piece = (uid: string, slot: GearSlot, ticks: number[]): GearPiece => ({
  uid, itemId: 1, slot, setId: null, armorSetId: null, rarity: "unique", star: 6, name: "", classLimit: null,
  breakthrough: 0, reforgeCount: 0, enhanceLevel: 10, singularityLevel: 0, ascended: false, locked: false,
  equippedBy: null, main: [],
  subs: ticks.map((t) => ({ stat: "atkPct", value: 4 * t, percent: true, ticks: t, reforgeTicks: 0 })),
});
const helmet = piece("1", "helmet", [4, 4, 3, 3]);
const talisman = piece("2", "ooparts", []);
const inventory = { gear: [helmet, talisman], characters: [], presets: [] } as unknown as Inventory;
const helmetTier = toUiPiece(helmet).quality!.tier;

/** Every element of the tree, depth first. */
function* walk(node: unknown): Generator<ReactElement> {
  if (Array.isArray(node)) { for (const n of node) yield* walk(n); return; }
  if (!node || typeof node !== "object" || !("props" in node)) return;
  const el = node as ReactElement<{ children?: unknown }>;
  yield el;
  yield* walk(el.props.children);
}
const find = <P>(tree: unknown, type: unknown) => {
  for (const el of walk(tree)) if (el.type === type) return el as ReactElement<P>;
  throw new Error("element not found");
};
type SlotBarProps = Parameters<typeof SlotBar>[0];
type ModalProps = Parameters<typeof FilterModal>[0];
const has = (tree: unknown, type: unknown) => [...walk(tree)].some((el) => el.type === type);
type DetailProps = Parameters<typeof ItemDetail>[0];

function seedSession(tab: string, f: FilterState) {
  session.set("gs.inv.tab", JSON.stringify(tab));
  session.set(FILTERS_STORAGE_KEY, FILTER_CODEC.serialize!(f));
}

describe("InventoryScreen — Scrap and the lineups saved in the game", () => {
  it("offers nothing, and says so, until they are all read; never a piece one of them holds", () => {
    const five = { ...helmet, uid: "5", star: 5, enhanceLevel: 0 };
    const inv = { gear: [five, { ...five, uid: "6" }], characters: [], presets: [] } as unknown as Inventory;
    const lineup = { content: "pursuit", teams: [{ heroes: [{ uid: "1", charId: 1, gear: [five] }, null, null, null], chain: null }] } as unknown as Lineup;
    const of = (lineups: Lineup[] | null) => {
      runtime.reset();
      session.clear();
      const tree = runtime.render(() => InventoryScreen({ inventory: inv, game: null, lineups, mode: "scrap" }));
      return {
        ids: find<{ items: Array<{ id: string }> }>(tree, VirtualGearGrid).props.items.map((p) => p.id).sort(),
        alert: renderToStaticMarkup(([...walk(tree)].find((el) => (el.props as { role?: string }).role === "alert") ?? null) as ReactElement),
      };
    };
    expect(of([])).toEqual({ ids: ["5", "6"], alert: "" });
    expect(of([lineup])).toEqual({ ids: ["6"], alert: "" });
    expect(of(null)).toEqual({ ids: [], alert: expect.stringContaining("Restart the app") as string });
  });
});

describe("InventoryScreen — Sort out", () => {
  const chaos = (uid: string, grade: number, over: object = {}) => ({
    ...piece(uid, "chaosReactor", []), rarity: "rare", enhanceLevel: 0, main: [{ stat: "atkPct", value: 1, percent: true, chaosGrade: grade }], ...over,
  }) as unknown as GearPiece;
  const inv = { gear: [helmet, chaos("7", 10), chaos("8", 3), chaos("9", 10, { locked: true })], characters: [], presets: [] } as unknown as Inventory;
  const game = { equipment: { 1: { canSell: true, canDissolve: true } }, items: {} } as unknown as GameData;
  const draw = (lineups: Lineup[] | null = NO_LINEUPS, mode: "pieces" | "scrap" = "pieces") => runtime.render(() => InventoryScreen({ inventory: inv, game, lineups, mode }));
  type Tabs = { sortOut?: { active: boolean; count: number | null; onOpen: () => void }; setTab: (t: string) => void };

  it("a tab of Pieces only, counting what it offers; another tab leaves it", () => {
    expect(find<Tabs>(draw(), SubTabBar).props.sortOut).toMatchObject({ active: false, count: 1 });
    find<Tabs>(draw(), SubTabBar).props.sortOut!.onOpen();
    expect([has(draw(), SortOutView), has(draw(), VirtualGearGrid)]).toEqual([true, false]);
    expect(find<Tabs>(draw(NO_LINEUPS, "scrap"), SubTabBar).props.sortOut).toBeUndefined();
    expect(has(draw(NO_LINEUPS, "scrap"), VirtualGearGrid)).toBe(true);
    find<Tabs>(draw(), SubTabBar).props.setTab("special");
    expect(has(draw(), SortOutView)).toBe(false);
  });

  it("nothing selected at first; the card leaves « Tick all » to the list", () => {
    find<Tabs>(draw(), SubTabBar).props.sortOut!.onOpen();
    const card = () => find<{ selectedCount: number; onSelectShown?: () => void }>(draw(), ScrapCard).props;
    expect(card().selectedCount).toBe(0);
    expect(card().onSelectShown).toBeUndefined();
    const view = find<{ sorted: { reactors: { piece: UiPiece }[] }; onTickMany: (p: UiPiece[], on: boolean) => void }>(draw(), SortOutView).props;
    view.onTickMany(view.sorted.reactors.map((r) => r.piece).filter((p) => p.id === "7"), true);
    expect([...find<{ selection: Set<string> }>(draw(), SortOutView).props.selection]).toEqual(["7"]);
  });

  it("ticks and unticks several at once; another group empties the panel", () => {
    find<Tabs>(draw(), SubTabBar).props.sortOut!.onOpen();
    type View = { sorted: { reactors: { piece: UiPiece }[] }; selection: Set<string>; selectedId: string | null; onTickMany: (p: UiPiece[], on: boolean) => void; onShow: (id: string) => void; onGroup: (g: string) => void };
    const view = () => find<View>(draw(), SortOutView).props;
    const seven = view().sorted.reactors.map((r) => r.piece).filter((p) => p.id === "7");
    view().onTickMany(seven, true);
    expect([...view().selection]).toEqual(["7"]);
    view().onTickMany(seven, false);
    expect(view().selection.size).toBe(0);
    view().onShow("7");
    expect(find<{ row: { piece: UiPiece } | null }>(draw(), SortOutPanel).props.row?.piece.id).toBe("7");
    view().onGroup("keep");
    expect(has(draw(), SortOutPanel)).toBe(false); // no empty panel
  });

  it("lineups not all read: nothing sorted, no count", () => {
    find<Tabs>(draw(null), SubTabBar).props.sortOut!.onOpen();
    expect(find<{ sorted: unknown }>(draw(null), SortOutView).props.sorted).toBeNull();
    expect(find<Tabs>(draw(null), SubTabBar).props.sortOut!.count).toBeNull();
  });
});

describe("InventoryScreen — Scrap rules are never narrowed by the view", () => {
  const rulesOf = () => rulesCodec("gear").deserialize(session.get("gs.gear.scrap.filters")!);

  it("no 5★ and no Epic left: the rules keep their criterion, so no 6★ Legendary is offered", () => {
    const free = [{ ...helmet, enhanceLevel: 0 }, { ...talisman, enhanceLevel: 0 }];
    const inv = { gear: free, characters: [], presets: [] } as unknown as Inventory;
    for (const rule of [0, 2]) {
      runtime.reset();
      session.clear();
      session.set("gs.gear.scrap.rule", JSON.stringify(rule));
      const tree = runtime.render(() => InventoryScreen({ inventory: inv, game: null, lineups: NO_LINEUPS, mode: "scrap" }));
      expect(rulesOf()).toEqual([SCRAP_5.filters(), SCRAP_6.filters(), SCRAP_NON_LEGENDARY.filters()]);
      expect(find<{ items: unknown[] }>(tree, VirtualGearGrid).props.items).toEqual([]);
      // Nor called a mistake: a standing rule may have nothing to offer.
      expect(unavailableNotice(tree)).toBeNull();
    }
  });

  it("a visit to Special Gear leaves Gear's rules whole, and edits its own", () => {
    const inv = { gear: [{ ...talisman, star: 5 }], characters: [], presets: [] } as unknown as Inventory;
    const render = () => runtime.render(() => InventoryScreen({ inventory: inv, game: null, lineups: NO_LINEUPS, mode: "scrap" }));
    for (const tab of ["special", "all"] as const) {
      find<{ setTab: (t: string) => void }>(render(), SubTabBar).props.setTab(tab);
      const tree = render();
      // All keeps the list last picked there: Gear's.
      expect(find<SlotBarProps>(tree, SlotBar).props.tab).toBe(tab);
      expect(rulesOf()[0]).toEqual(SCRAP_5.filters());
      expect(find<ModalProps>(tree, FilterModal).props.current).toEqual((tab === "special" ? SCRAP_TALISMAN_5 : SCRAP_5).filters());
      expect(find<{ items: unknown[] }>(tree, VirtualGearGrid).props.items).toEqual([]);
    }
  });
});

describe("InventoryScreen — Scrap lists", () => {
  const inv = { gear: [{ ...helmet, enhanceLevel: 0 }, talisman, piece("3", "exclusive", [])], characters: [], presets: [] } as unknown as Inventory;
  const render = () => runtime.render(() => InventoryScreen({ inventory: inv, game: null, lineups: NO_LINEUPS, mode: "scrap" }));
  const shown = (tree: unknown) => find<{ items: Array<{ id: string }> }>(tree, VirtualGearGrid).props.items.map((p) => p.id);
  const press = (tree: unknown, label: string) => {
    const b = [...walk(tree)].find((el) => el.type === "button" && [(el.props as { children: unknown }).children].flat().join("") === label);
    (b as ReactElement<{ onClick: () => void }>).props.onClick();
  };

  /** Tables just full enough for the Scrap value card. */
  const scrapGame = new Proxy({ equipment: { 1: { canSell: true } } }, { get: (t, k) => (t as Record<PropertyKey, unknown>)[k] ?? {} }) as unknown as GameData;

  /** The rule chips, by their text without the count. */
  const chip = (tree: unknown, start: string) => [...walk(tree)].find((el) => el.type === "button"
    && String([(el.props as { children: unknown }).children].flat()[0]).startsWith(start)) as ReactElement<{ onClick: () => void; "aria-pressed": boolean; children: unknown[] }>;
  const countOf = (tree: unknown, start: string) => (chip(tree, start).props.children[1] as ReactElement<{ children: number }>).props.children;
  const lit = (tree: unknown) => find<{ highlighted?: Set<string> }>(tree, VirtualGearGrid).props.highlighted;

  it("a click on a rule highlights its pieces, a second one stops; the list and the selection don't move", () => {
    const five = { ...helmet, uid: "5", star: 5, enhanceLevel: 0 };
    const two = { gear: [five, { ...helmet, enhanceLevel: 0 }, talisman], characters: [], presets: [] } as unknown as Inventory;
    const draw = (mode: "scrap" | "pieces" = "scrap") => runtime.render(() => InventoryScreen({ inventory: two, game: null, lineups: NO_LINEUPS, mode }));
    session.set("gs.inv.tab", JSON.stringify("gear"));
    session.set("gs.gear.scrap.filters", rulesCodec("gear").serialize([SCRAP_5.filters(), { ...emptyFilters(), stars: new Set([6]) }]));
    let tree = draw();
    expect(lit(tree)).toBeUndefined();
    expect([countOf(tree, "1 ·"), countOf(tree, "2 ·")]).toEqual([1, 1]);
    const before = shown(tree);
    const selection = session.get("gs.inv.selection");
    chip(tree, "1 ·").props.onClick();
    tree = draw();
    expect(lit(tree)).toEqual(new Set(["5"]));
    expect(chip(tree, "1 ·").props["aria-pressed"]).toBe(true);
    chip(tree, "2 ·").props.onClick();
    tree = draw();
    expect(lit(tree)).toEqual(new Set(["1"]));
    // It follows the rule's edits.
    find<ModalProps>(tree, FilterModal).props.onApply({ ...emptyFilters(), stars: new Set([5, 6]) });
    tree = draw();
    expect(lit(tree)).toEqual(new Set(["5", "1"]));
    expect(countOf(tree, "2 ·")).toBe(2);
    expect(shown(tree)).toEqual(before);
    expect(session.get("gs.inv.selection")).toBe(selection);
    chip(tree, "2 ·").props.onClick();
    expect(lit(draw())).toBeUndefined();
    // Off again after a visit to Pieces or another tab.
    chip(draw(), "1 ·").props.onClick();
    expect(lit(draw())).toBeDefined();
    expect(lit(draw("pieces"))).toBeUndefined();
    expect(lit(draw())).toBeUndefined();
    chip(draw(), "1 ·").props.onClick();
    find<{ setTab: (t: string) => void }>(draw(), SubTabBar).props.setTab("special");
    expect(lit(draw())).toBeUndefined();
  });

  it("Scrap's slot chips only filter the view: neither the rules nor what is stored change, and Select all shown takes what shows", () => {
    const inv = { gear: [helmet, piece("3", "boots", [1]), talisman], characters: [], presets: [] } as unknown as Inventory;
    session.set("gs.inv.tab", JSON.stringify("all"));
    session.set("gs.gear.scrap.filters", rulesCodec("gear").serialize([{ ...emptyFilters(), slots: new Set(["helmet", "boots"]) }]));
    session.set("gs.gear.scrap.specialFilters", rulesCodec("special").serialize([{ ...emptyFilters(), slots: new Set(["talisman"]) }]));
    session.set("gs.gear.scrap.selectMode", "true");
    const draw = () => runtime.render(() => InventoryScreen({ inventory: inv, game: scrapGame, lineups: NO_LINEUPS, mode: "scrap" }));
    const total = () => { const { total: n, of } = find<{ total: number; of: number }>(draw(), SortHeader).props; return [n, of]; };
    expect(total()).toEqual([3, 3]);
    const before = JSON.stringify([...session]);
    const rule = find<ModalProps>(draw(), FilterModal).props.current;
    find<SlotBarProps>(draw(), SlotBar).props.onToggle("helmet");
    expect(total()).toEqual([1, 3]);
    expect(find<SlotBarProps>(draw(), SlotBar).props.selected).toEqual(new Set(["helmet"]));
    expect(find<ModalProps>(draw(), FilterModal).props.current).toEqual(rule);
    expect(JSON.stringify([...session])).toBe(before);
    find<{ onSelectShown: () => void }>(draw(), ScrapCard).props.onSelectShown();
    expect(find<{ selectedCount: number }>(draw(), ScrapCard).props.selectedCount).toBe(1);
    // A tab switch shows everything again.
    find<{ setTab: (t: string) => void }>(draw(), SubTabBar).props.setTab("gear");
    expect(total()).toEqual([2, 2]);
  });

  it("a piece with an Astral Prism: marked on Scrap, left out of Select all shown and counted, taken by a click", () => {
    const prism = { itemId: 1, element: "CET_FIRE", level: 1, content: "BT_STAT_WORLD_BOSS", stat: "atk", value: 5, percent: true };
    const reactor = (uid: string, prisms?: unknown[]) => ({ ...piece(uid, "chaosReactor", []), rarity: "epic", prisms });
    const two = { gear: [reactor("7"), reactor("8", [prism, prism])], characters: [], presets: [] } as unknown as Inventory;
    session.set("gs.inv.tab", JSON.stringify("special"));
    session.set("gs.gear.scrap.specialFilters", rulesCodec("special").serialize([{ ...emptyFilters(), slots: new Set(["reactor"]) }]));
    session.set("gs.gear.scrap.selectMode", "true");
    const draw = () => runtime.render(() => InventoryScreen({ inventory: two, game: scrapGame, lineups: NO_LINEUPS, mode: "scrap" }));
    const card = () => find<{ prismSelected: number; prismLeft: number; selectedCount: number; onSelectShown: () => void; onClear: () => void }>(draw(), ScrapCard).props;
    const state = () => { const c = card(); return [c.selectedCount, c.prismSelected, c.prismLeft]; };
    expect(find<{ warnPrisms: boolean }>(draw(), VirtualGearGrid).props.warnPrisms).toBe(true);
    expect(state()).toEqual([0, 0, 0]);
    card().onSelectShown();
    expect(state()).toEqual([1, 0, 1]);
    find<{ onSelect: (id: string) => void }>(draw(), VirtualGearGrid).props.onSelect("8");
    expect(state()).toEqual([2, 1, 0]);
    card().onClear();
    expect(state()).toEqual([0, 0, 0]);
  });

  it("an EE selected on Pieces isn't counted on Scrap, and stays selected on Pieces", () => {
    session.set("gs.inv.selection", JSON.stringify(["2", "3"]));
    session.set("gs.gear.scrap.specialFilters", rulesCodec("special").serialize([{ ...emptyFilters(), slots: new Set(["talisman"]) }]));
    const card = (mode: "scrap" | "pieces") => {
      const { selectedCount, notOfferedCount } = find<{ selectedCount: number; notOfferedCount: number }>(
        runtime.render(() => InventoryScreen({ inventory: inv, game: scrapGame, lineups: NO_LINEUPS, mode })), ScrapCard).props;
      return [selectedCount, notOfferedCount];
    };
    expect(card("scrap")).toEqual([1, 1]);
    expect(JSON.parse(session.get("gs.inv.selection")!)).toEqual(["2", "3"]);
    runtime.reset();
    expect(card("pieces")).toEqual([2, 0]);
  });

  it("a rule added on Special Gear offers nothing until filled, then its own pieces only, never the EE", () => {
    session.set("gs.inv.tab", JSON.stringify("special"));
    session.set("gs.gear.scrap.filters", "[]");
    session.set("gs.gear.scrap.specialFilters", "[]");
    press(render(), "+ Rule");
    let tree = render();
    expect(shown(tree)).toEqual([]);
    expect(find<ModalProps>(tree, FilterModal).props.open).toBe(true);
    find<ModalProps>(tree, FilterModal).props.onApply({ ...emptyFilters(), showEquipped: false });
    expect(shown(render())).toEqual(["2"]);
    find<{ setTab: (t: string) => void }>(render(), SubTabBar).props.setTab("all");
    expect(shown(render())).toEqual(["2"]);
    find<{ setTab: (t: string) => void }>(render(), SubTabBar).props.setTab("gear");
    tree = render();
    expect(shown(tree)).toEqual([]);
    expect(find<{ counts: { all: number } }>(tree, SubTabBar).props.counts.all).toBe(2);
  });
});

describe("InventoryScreen — criteria that don't speak of the slots shown", () => {
  const render = () => runtime.render(() => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS }));
  const shown = (tree: unknown) => find<{ items: Array<{ id: string }> }>(tree, VirtualGearGrid).props.items.map((p) => p.id);
  const pattern = { op: "gte" as const, lines: [3, null, null, null] as [number, null, null, null], not: false };

  it("a tab switch by hand drops them: Special Gear isn't emptied by Gear's Base rolls or Singularity only", () => {
    seedSession("gear", { ...emptyFilters(), baseRolls: pattern, singularityOnly: true, showEquipped: false });
    find<{ setTab: (t: string) => void }>(render(), SubTabBar).props.setTab("special");
    const tree = render();
    expect(shown(tree)).toEqual(["2"]);
    expect(find<ModalProps>(tree, FilterModal).props.current).toEqual({ ...emptyFilters(), showEquipped: false });
  });

  it("a slot chip too", () => {
    seedSession("all", { ...emptyFilters(), baseRolls: pattern });
    find<SlotBarProps>(render(), SlotBar).props.onToggle("talisman");
    expect(shown(render())).toEqual(["2"]);
  });

  it("applied from the modal, they stay and the line above the grid names them, Remove clearing them", () => {
    seedSession("special", emptyFilters());
    find<ModalProps>(render(), FilterModal).props.onApply({ ...emptyFilters(), baseRolls: pattern });
    const tree = render();
    expect(shown(tree)).toEqual([]);
    const line = [...walk(tree)].find((el) => el.type === "p" && JSON.stringify((el.props as { children: unknown }).children).includes("Base rolls"));
    expect(line).toBeTruthy();
    const remove = [...walk(line)].find((el) => el.type === "button") as ReactElement<{ onClick: () => void }>;
    remove.props.onClick();
    expect(shown(render())).toEqual(["2"]);
  });
});

describe("InventoryScreen — drill from Gear › Overview", () => {
  it("a quality drill left on Special keeps its tier on the All tab", () => {
    expect(helmetTier).toBeTruthy();
    seedSession("special", { ...emptyFilters(), slots: new Set(["talisman"]) });
    let drill: { quality: typeof helmetTier } | null = { quality: helmetTier };
    const tree = runtime.render(() => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS, drill, onDrillConsumed: () => { drill = null; } }));
    expect(drill).toBeNull();
    expect(find<SlotBarProps>(tree, SlotBar).props.tab).toBe("all");
    const current = find<ModalProps>(tree, FilterModal).props.current;
    expect(current.quality).toEqual(new Set([helmetTier]));
    expect(current.slots.size).toBe(0);
  });
});

describe("InventoryScreen — back to the filters an Overview click replaced", () => {
  type Drill = { quality?: typeof helmetTier; slot?: "helmet" | "talisman" };
  const show = (d: Drill | null = null) => {
    let drill = d;
    return runtime.render(() => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS, drill, onDrillConsumed: () => { drill = null; } }));
  };
  const back = (tree: unknown) => [...walk(tree)].find((el) => el.type === "button" && (el.props as { children?: unknown }).children === "← Back to the previous filters") as ReactElement<{ onClick: () => void }> | undefined;

  it("tab and filters come back, after two clicks in a row too", () => {
    seedSession("gear", { ...emptyFilters(), slots: new Set(["helmet"]), hideLocked: true });
    show({ quality: helmetTier });
    const tree = show({ slot: "talisman" });
    expect(find<ModalProps>(tree, FilterModal).props.current).toMatchObject({ slots: new Set(["talisman"]), hideLocked: false });
    back(tree)!.props.onClick();
    const restored = show();
    expect(find<SlotBarProps>(restored, SlotBar).props.tab).toBe("gear");
    expect(find<ModalProps>(restored, FilterModal).props.current).toMatchObject({ slots: new Set(["helmet"]), hideLocked: true, quality: new Set() });
    expect(back(restored)).toBeUndefined();
  });

  it("nothing to go back to when nothing was filtered", () => {
    expect(back(show({ quality: helmetTier }))).toBeUndefined();
  });
});

describe("InventoryScreen — Never use only", () => {
  it("keeps the marked pieces only", () => {
    seedSession("all", { ...emptyFilters(), neverUse: true });
    const ids = (excludedPieces: Set<string>) => {
      runtime.reset();
      const tree = runtime.render(() => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS, excludedPieces }));
      return find<{ items: Array<{ id: string }> }>(tree, VirtualGearGrid).props.items.map((p) => p.id);
    };
    expect(ids(new Set(["2"]))).toEqual(["2"]);
    expect(ids(new Set())).toEqual([]);
  });
});

describe("InventoryScreen — search and the filter window", () => {
  const screen = () => runtime.render(() => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS }));
  const shown = (tree: unknown) => find<{ items: Array<{ id: string }> }>(tree, VirtualGearGrid).props.items.length;

  it("the search sits above the grid on Pieces, not counted on the Filter button", () => {
    let tree = screen();
    const all = shown(tree);
    find<{ onChange: (q: string) => void }>(tree, SearchField).props.onChange("no such piece");
    tree = screen();
    expect(all).toBeGreaterThan(0);
    expect(shown(tree)).toBe(0);
    expect(find<{ count: number }>(tree, FilterButton).props.count).toBe(0);
    const scrap = runtime.render(() => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS, mode: "scrap" }), "scrap");
    expect([...walk(scrap)].some((el) => el.type === SearchField)).toBe(false);
  });

  it("a click outside keeps the choices in progress, Cancel drops them", () => {
    const applied: FilterState[] = [];
    const base = find<ModalProps & Parameters<typeof FilterModal>[0]>(screen(), FilterModal).props;
    const props = { ...base, open: true, onClose: () => {}, onApply: (f: FilterState) => { applied.push(f); } };
    const modal = () => runtime.render(() => FilterModal(props), "modal");
    const outside = (tree: unknown) => find<{ onBackdrop: () => void }>(tree, Modal).props.onBackdrop();
    outside(modal());
    expect(applied).toEqual([]); // nothing changed, nothing applied
    const box = [...walk(modal())].find((el) => (el.props as { label?: string }).label === "Hide locked") as ReactElement<{ onChange: () => void }>;
    box.props.onChange();
    const cancel = [...walk(modal())].find((el) => el.type === "button" && (el.props as { children?: unknown }).children === "Cancel") as ReactElement<{ onClick: () => void }>;
    cancel.props.onClick();
    expect(applied).toEqual([]);
    outside(modal());
    expect(applied.map((f) => f.hideLocked)).toEqual([true]);
  });
});

describe("InventoryScreen — piece drill from the Worklist", () => {
  const drillTo = (uid: string) => {
    let drill: { pieceUid: string } | null = { pieceUid: uid };
    const tree = runtime.render(() => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS, drill, onDrillConsumed: () => { drill = null; } }));
    expect(drill).toBeNull();
    return tree;
  };

  it("a visible piece is shown, the tab and filters left alone", () => {
    seedSession("gear", { ...emptyFilters(), slots: new Set(["helmet"]) });
    const tree = drillTo("1");
    expect(find<DetailProps>(tree, ItemDetail).props.piece?.id).toBe("1");
    expect(find<SlotBarProps>(tree, SlotBar).props.tab).toBe("gear");
    expect(find<ModalProps>(tree, FilterModal).props.current.slots).toEqual(new Set(["helmet"]));
    expect(session.get("gs.inv.selected")).toBe(JSON.stringify("1"));
  });

  it("a piece the view hides resets the view to its defaults", () => {
    seedSession("gear", { ...emptyFilters(), slots: new Set(["helmet"]) });
    const tree = drillTo("2");
    expect(find<DetailProps>(tree, ItemDetail).props.piece?.id).toBe("2");
    expect(find<SlotBarProps>(tree, SlotBar).props.tab).toBe("all");
    expect(find<ModalProps>(tree, FilterModal).props.current.slots.size).toBe(0);
  });

  it("an unknown piece is consumed without touching the view", () => {
    seedSession("gear", { ...emptyFilters(), slots: new Set(["helmet"]) });
    const tree = drillTo("gone");
    expect(has(tree, ItemDetail)).toBe(false); // no empty panel
    expect(find<SlotBarProps>(tree, SlotBar).props.tab).toBe("gear");
    expect(find<ModalProps>(tree, FilterModal).props.current.slots).toEqual(new Set(["helmet"]));
  });

  it("asks the grid to bring the piece into view, once", () => {
    const tree = drillTo("2");
    const grid = find<{ scrollTo: string | null; onScrolled: () => void }>(tree, VirtualGearGrid).props;
    expect(grid.scrollTo).toBe("2");
    grid.onScrolled();
    const after = runtime.render(() => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS }));
    expect(find<{ scrollTo: string | null }>(after, VirtualGearGrid).props.scrollTo).toBeNull();
  });

  it("hands the wearer link to the piece card", () => {
    const onOptimizeWearer = () => {};
    const tree = runtime.render(() => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS, onOptimizeWearer, drill: { pieceUid: "1" } }));
    expect(find<DetailProps>(tree, ItemDetail).props.onOptimizeWearer).toBe(onOptimizeWearer);
  });
});

describe("InventoryScreen — filter preset outside the tab", () => {
  it("applying a talisman preset on Gear switches to All and shows the chip", () => {
    seedSession("gear", emptyFilters());
    const screen = () => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS });
    let tree = runtime.render(screen);
    expect(find<SlotBarProps>(tree, SlotBar).props.tab).toBe("gear");
    const onApply = find<ModalProps>(tree, FilterModal).props.onApply;
    onApply({ ...emptyFilters(), slots: new Set(["talisman"]) });
    tree = runtime.render(screen);
    const bar = find<SlotBarProps>(tree, SlotBar).props;
    expect(bar.tab).toBe("all");
    expect(bar.selected).toEqual(new Set(["talisman"]));
  });

  it("a preset whose slots fit the tab leaves the tab alone", () => {
    seedSession("gear", emptyFilters());
    const screen = () => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS });
    let tree = runtime.render(screen);
    find<ModalProps>(tree, FilterModal).props.onApply({ ...emptyFilters(), slots: new Set(["helmet"]) });
    tree = runtime.render(screen);
    expect(find<SlotBarProps>(tree, SlotBar).props.tab).toBe("gear");
  });
});

describe("InventoryScreen — selection kept for the session", () => {
  it("reads the piece shown, the selection and its mode back, without the pieces sold since", () => {
    session.set("gs.inv.selected", JSON.stringify("gone"));
    session.set("gs.inv.selection", JSON.stringify(["1", "gone"]));
    session.set("gs.inv.selectMode", "true");
    const tree = runtime.render(() => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS }));
    expect(has(tree, ItemDetail)).toBe(false); // no empty panel
    expect(session.get("gs.inv.selected")).toBe("null");
    expect(JSON.parse(session.get("gs.inv.selection")!)).toEqual(["1"]);
    expect(session.get("gs.inv.selectMode")).toBe("true");
  });

  it("a piece still in the inventory stays shown", () => {
    session.set("gs.inv.selected", JSON.stringify("1"));
    const tree = runtime.render(() => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS }));
    expect(find<DetailProps>(tree, ItemDetail).props.piece?.id).toBe("1");
  });

  it("a stored selection that isn't a list reads as empty", () => {
    session.set("gs.inv.selection", JSON.stringify({ 1: true }));
    runtime.render(() => InventoryScreen({ inventory, game: null, lineups: NO_LINEUPS }));
    expect(session.get("gs.inv.selection")).toBe("[]");
  });
});

/** The amber line above the grid counting the greyed filter values, or null. */
const unavailableNotice = (tree: unknown): string | null => {
  for (const el of walk(tree)) {
    if (el.type !== "p") continue;
    const text = [(el.props as { children?: unknown }).children].flat().join("");
    if (text.includes("without an available piece")) return text;
  }
  return null;
};

describe("InventoryScreen — auto-prune waits for the inventory", () => {
  const kept = () => ({ ...emptyFilters(), subs: new Set(["atkPct", "eff"]) });

  it("no inventory yet: the chips kept for the session stay", () => {
    seedSession("all", kept());
    const tree = runtime.render(() => InventoryScreen({ inventory: null, game: null, lineups: NO_LINEUPS }));
    expect(FILTER_CODEC.deserialize!(session.get(FILTERS_STORAGE_KEY)!).subs).toEqual(new Set(["atkPct", "eff"]));
    expect(unavailableNotice(tree)).toBeNull();
  });

  it("an empty inventory, loaded, prunes them", () => {
    seedSession("all", kept());
    const empty = { gear: [], characters: [], presets: [] } as unknown as Inventory;
    const tree = runtime.render(() => InventoryScreen({ inventory: empty, game: null, lineups: NO_LINEUPS }));
    expect(find<ModalProps>(tree, FilterModal).props.current.subs.size).toBe(0);
  });

  it("a loaded inventory prunes the unavailable chips only, also when it arrives after the mount", () => {
    seedSession("all", kept());
    let inv: Inventory | null = null;
    const screen = () => InventoryScreen({ inventory: inv, game: null, lineups: NO_LINEUPS });
    runtime.render(screen);
    inv = inventory;
    const tree = runtime.render(screen);
    expect(find<ModalProps>(tree, FilterModal).props.current.subs).toEqual(new Set(["atkPct"]));
  });
});

describe("InventoryScreen — auto-prune of the +15 passives", () => {
  // A +15 weapon carrying the Dimensional Singularity passive.
  const DS = "Increased DMG within Dimensional Singularity";
  const weapon: GearPiece = {
    ...piece("5", "weapon", []),
    main: [{ stat: "dmgUp", value: 120, percent: true, source: "singularity", name: DS, desc: "[A] Increases DMG", combatOnly: true }],
  } as GearPiece;
  const withPassive = { gear: [helmet, talisman, weapon], characters: [], presets: [] } as unknown as Inventory;

  it("a family no piece of the scope carries is dropped, the one carried stays", () => {
    seedSession("all", { ...emptyFilters(), passives: new Set([DS, "DMG Increase vs Fire"]) });
    const tree = runtime.render(() => InventoryScreen({ inventory: withPassive, game: null, lineups: NO_LINEUPS }));
    expect(find<ModalProps>(tree, FilterModal).props.current.passives).toEqual(new Set([DS]));
    expect(unavailableNotice(tree)).toBeNull();
  });

  it("the scope narrowing to a slot without it prunes the family", () => {
    seedSession("gear", { ...emptyFilters(), passives: new Set([DS]) });
    const screen = () => InventoryScreen({ inventory: withPassive, game: null, lineups: NO_LINEUPS });
    let tree = runtime.render(screen);
    expect(find<ModalProps>(tree, FilterModal).props.current.passives).toEqual(new Set([DS]));
    find<SlotBarProps>(tree, SlotBar).props.onToggle("helmet");
    tree = runtime.render(screen);
    expect(find<ModalProps>(tree, FilterModal).props.current.passives.size).toBe(0);
    expect(unavailableNotice(tree)).toBeNull();
  });
});

describe("InventoryScreen — filter preset applied on another scope", () => {
  // EFF only on boots: available on Gear with no slot, absent from the helmets.
  const boots: GearPiece = { ...piece("3", "boots", []), subs: [{ stat: "eff", value: 8, percent: true, ticks: 2, reforgeTicks: 0 }] };
  const withBoots = { gear: [helmet, talisman, boots], characters: [], presets: [] } as unknown as Inventory;
  const screen = () => InventoryScreen({ inventory: withBoots, game: null, lineups: NO_LINEUPS });

  it("Helmet + sub EFF: EFF stays, greyed in the modal, and the line counts it", () => {
    seedSession("gear", emptyFilters());
    let tree = runtime.render(screen);
    expect(unavailableNotice(tree)).toBeNull();
    find<ModalProps>(tree, FilterModal).props.onApply({ ...emptyFilters(), slots: new Set(["helmet"]), subs: new Set(["eff", "atkPct"]) });
    tree = runtime.render(screen);
    const modal = find<ModalProps>(tree, FilterModal).props;
    expect(modal.current.subs).toEqual(new Set(["eff", "atkPct"]));
    expect(modal.availableSubs.has("eff")).toBe(false);
    expect(unavailableNotice(tree)).toBe("1 filter without an available piece");
  });

  it("removing the greyed value with a click clears the line", () => {
    seedSession("gear", emptyFilters());
    let tree = runtime.render(screen);
    find<ModalProps>(tree, FilterModal).props.onApply({ ...emptyFilters(), slots: new Set(["helmet"]), subs: new Set(["eff"]) });
    tree = runtime.render(screen);
    find<ModalProps>(tree, FilterModal).props.onApply({ ...emptyFilters(), slots: new Set(["helmet"]) });
    tree = runtime.render(screen);
    expect(find<ModalProps>(tree, FilterModal).props.current.subs.size).toBe(0);
    expect(unavailableNotice(tree)).toBeNull();
  });

  it("same scope: unchanged, the value stays greyed and counted", () => {
    seedSession("gear", { ...emptyFilters(), slots: new Set(["helmet"]) });
    let tree = runtime.render(screen);
    find<ModalProps>(tree, FilterModal).props.onApply({ ...emptyFilters(), slots: new Set(["helmet"]), subs: new Set(["eff"]) });
    tree = runtime.render(screen);
    expect(find<ModalProps>(tree, FilterModal).props.current.subs).toEqual(new Set(["eff"]));
    expect(unavailableNotice(tree)).toBe("1 filter without an available piece");
  });

  it("a slot chip toggled by hand afterwards still prunes", () => {
    seedSession("gear", emptyFilters());
    let tree = runtime.render(screen);
    find<ModalProps>(tree, FilterModal).props.onApply({ ...emptyFilters(), slots: new Set(["helmet"]), subs: new Set(["eff"]) });
    tree = runtime.render(screen);
    find<SlotBarProps>(tree, SlotBar).props.onToggle("talisman");
    tree = runtime.render(screen);
    expect(find<ModalProps>(tree, FilterModal).props.current.subs.size).toBe(0);
  });
});

describe("FilterModal — Load of a filter preset", () => {
  it("keeps the search typed in the draft", () => {
    const saved = saveInventoryFilterPreset("Talismans", { ...emptyFilters(), slots: new Set(["talisman"]) })!;
    const modal = runtime.render(() => FilterModal({
      open: true, onClose: () => {}, current: { ...emptyFilters(), query: "boots" }, onApply: () => {},
      availableMains: new Set(), availableSubs: new Set(), availableArmorSets: new Map(), availableClasses: new Set(),
      availableStars: new Set(), availableRarities: new Set(), availableQualities: new Set(), availableReachable: new Set(),
      armorSetName: (id: string) => id,
    }), "modal");
    const row = [...walk(modal)].find((el) => typeof el.type === "function" && el.type.name === "PresetsRow")!;
    const PresetsRow = row.type as (p: typeof row.props) => unknown;
    let loaded: FilterState | null = null;
    const props = { ...(row.props as object), onLoad: (f: FilterState) => { loaded = f; } };
    let tree = runtime.render(() => PresetsRow(props), "row");
    find<{ onChange: (e: unknown) => void }>(tree, "select").props.onChange({ target: { value: saved.id } });
    tree = runtime.render(() => PresetsRow(props), "row");
    const load = [...walk(tree)].find((el) => el.type === "button" && (el.props as { children?: unknown }).children === "Load")!;
    (load.props as { onClick: () => void }).onClick();
    expect(loaded!.slots).toEqual(new Set(["talisman"]));
    expect(loaded!.query).toBe("boots");
  });
});
