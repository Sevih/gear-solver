import { describe, expect, it } from "vitest";
import type { GearPiece } from "@gear-solver/core";
import { chaosViewOf, chaosViews } from "../src/lib/chaos/chaosView.js";

function piece(over: Partial<GearPiece>): GearPiece {
  return {
    uid: "u", itemId: 300000, slot: "chaosReactor", setId: null, armorSetId: null,
    rarity: "unique", star: null, name: "", classLimit: null,
    breakthrough: 0, reforgeCount: 0, enhanceLevel: 0, singularityLevel: 0,
    ascended: false, locked: false, equippedBy: null,
    main: [], subs: [],
    ...over,
  } as unknown as GearPiece;
}

const game = {
  items: {
    "300000": { name: "Chaos Reactor", icon: "TI_Reactor_Attack" },
    "301000": { name: "Chaos Reactor", icon: "TI_Reactor_Attack" },
    "310001": { name: "Chaos Module – Defender", icon: "TI_Module_Defense" },
  },
} as never;

describe("chaosViewOf — a Chaos piece as the UI words it", () => {
  it("a reactor lists its lines, the ELEM line flagged battle only", () => {
    const v = chaosViewOf(piece({
      main: [
        { stat: "atkPct", value: 14, percent: true, source: "option" },
        { stat: "dmgReduce", value: 40, percent: true, source: "option", name: "DMG Reduction vs Light", combatOnly: true },
      ],
    } as Partial<GearPiece>), game)!;
    expect(v.kind).toBe("reactor");
    expect(v.name).toBe("Chaos Reactor");
    expect(v.icon).toBe("TI_Reactor_Attack");
    expect(v.lines).toEqual([
      { text: "Attack +14%", combatOnly: false },
      { text: "DMG Reduction vs Light +40%", combatOnly: true },
    ]);
  });

  it("a module shows its Unique Effect and its class", () => {
    const v = chaosViewOf(piece({
      uid: "m", itemId: 310001, slot: "chaosModule", classLimit: "CCT_DEFENDER",
      chaosEffect: { effect: "UO_MODULE_DEFFENDER_02", level: 1, name: "Bulwark", desc: "Damage taken -50%", combatOnly: false },
    } as Partial<GearPiece>), game)!;
    expect(v.kind).toBe("module");
    expect(v.className).toBe("Defender");
    expect(v.lines).toEqual([{ text: "Damage taken -50%", combatOnly: false }]);
  });

  it("an Astral Prism follows, in its content only", () => {
    const v = chaosViewOf(piece({
      main: [{ stat: "atkPct", value: 14, percent: true, source: "option" }],
      prisms: [
        { itemId: 16101, element: "CET_FIRE", level: 2, content: "BT_STAT_SINGULARITY", stat: "atkPct", value: 6.2, percent: true },
        { itemId: 16315, element: "CET_WATER", level: 1, content: "BT_STAT_CHAOS_LIFT", stat: "hpPct", value: 5, percent: true },
      ],
    } as Partial<GearPiece>), { items: { ...(game as { items: object }).items, "16101": { name: "Crimson Dimension: Smite" } } } as never)!;
    expect(v.lines).toEqual([
      { text: "Attack +14%", combatOnly: false },
      { text: "Crimson Dimension: Smite: Attack +6.2% (Lv 2)", combatOnly: true, content: "Singularity" },
      { text: "Prism #16315: HP +5% (Lv 1)", combatOnly: true, content: "Chaos Rift" },
    ]);
  });

  it("any other piece is not a Chaos view", () => {
    expect(chaosViewOf(piece({ slot: "weapon" }), game)).toBeNull();
  });
});

describe("chaosViews — reactors first, worn first, then by grade", () => {
  it("orders the list", () => {
    const list = chaosViews([
      piece({ uid: "m1", itemId: 310001, slot: "chaosModule" }),
      piece({ uid: "r-rare", itemId: 301000, rarity: "rare" }),
      piece({ uid: "r-free", itemId: 300000 }),
      piece({ uid: "r-worn", itemId: 301000, rarity: "rare", equippedBy: "hero" }),
      piece({ uid: "w", slot: "weapon" }),
    ], game);
    expect(list.map((v) => v.uid)).toEqual(["r-worn", "r-free", "r-rare", "m1"]);
  });
});
