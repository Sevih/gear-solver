/**
 * Chaos reactor / module as ordinary pieces (sevih, 12/12): their own design
 * slots, in Special Gear beside the EE and the talisman, a card like the
 * others with their lines in place of mains, subs and gems.
 */
import { describe, expect, it } from "vitest";
import type { GearPiece } from "@gear-solver/core";
import { toUiPiece } from "../src/design/adapter.js";
import { SLOT_BY, toDesignSlot } from "../src/design/tokens.js";
import { matchesTab, TAB_SLOTS } from "../src/screens/inventory/filters.js";

function piece(over: Partial<GearPiece>): GearPiece {
  return {
    uid: "r1", itemId: 300000, slot: "chaosReactor", setId: null, armorSetId: null,
    rarity: "unique", star: null, name: "", classLimit: null,
    breakthrough: 0, reforgeCount: 0, enhanceLevel: 0, singularityLevel: 0,
    ascended: false, locked: true, equippedBy: "hero1",
    main: [], subs: [],
    ...over,
  } as unknown as GearPiece;
}

const game = {
  equipment: {}, equipmentPassives: {}, multiTierPassives: {}, gems: {},
  items: {
    "300000": { name: "Chaos Reactor", icon: "TI_Reactor_Attack" },
    "310001": { name: "Chaos Module – Defender", icon: "TI_Module_Defense" },
  },
} as never;

describe("Chaos pieces as Special Gear", () => {
  it("their own design slots, with the game's tab icons", () => {
    expect(toDesignSlot("chaosReactor")).toBe("reactor");
    expect(toDesignSlot("chaosModule")).toBe("module");
    expect(SLOT_BY.reactor!.icon).toBe("CM_Inven_Tab_Reactor");
    expect(SLOT_BY.module!.icon).toBe("CM_Inven_Tab_Module");
  });

  it("Special Gear and All hold them, Gear doesn't", () => {
    expect(TAB_SLOTS.special).toEqual(["exclusive", "talisman", "reactor", "module"]);
    const p = toUiPiece(piece({}), game);
    expect(matchesTab(p, "special")).toBe(true);
    expect(matchesTab(p, "all")).toBe(true);
    expect(matchesTab(p, "gear")).toBe(false);
  });

  it("a reactor: name and art from items.json, its lines in place of the mains, no quality", () => {
    const p = toUiPiece(piece({
      main: [
        { stat: "atkPct", value: 14, percent: true, source: "option" },
        { stat: "dmgReduce", value: 40, percent: true, source: "option", name: "DMG Reduction vs Light", combatOnly: true },
      ],
    } as Partial<GearPiece>), game);
    expect(p).toMatchObject({ slot: "reactor", name: "Chaos Reactor", image: "TI_Reactor_Attack", main: [], subs: [], gemSlots: null, quality: null, locked: true, equippedBy: "hero1" });
    expect(p.iconPiece).toMatchObject({ slot: "reactor", image: "TI_Reactor_Attack", stars: 0 });
    expect(p.chaosLines).toEqual([
      { text: "Attack +14%", combatOnly: false },
      { text: "DMG Reduction vs Light +40%", combatOnly: true },
    ]);
    expect(p.searchText).toContain("dmg reduction vs light");
  });

  it("a module: its class as a class limit, its Unique Effect as its line", () => {
    const p = toUiPiece(piece({
      uid: "m1", itemId: 310001, slot: "chaosModule", classLimit: "CCT_DEFENDER",
      main: [{ stat: "dmgReduce", value: 50, percent: true, fromBuff: true, source: "chaosModule" }],
      chaosEffect: { effect: "UO_MODULE_DEFFENDER_02", level: 1, name: "Module Effects", desc: "Reduces damage taken by 50%.", combatOnly: false },
    } as Partial<GearPiece>), game);
    expect(p).toMatchObject({ slot: "module", classLimit: "Defender", class: "Defender", main: [], image: "TI_Module_Defense" });
    expect(p.chaosLines).toEqual([{ text: "Reduces damage taken by 50%.", combatOnly: false }]);
  });

  it("any other piece has no Chaos lines", () => {
    const p = toUiPiece(piece({ uid: "w", itemId: 1, slot: "weapon", star: 6 }), game);
    expect(p.slot).toBe("weapon");
    expect(p.chaosLines).toBeNull();
  });
});
