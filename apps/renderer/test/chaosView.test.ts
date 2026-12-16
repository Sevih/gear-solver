import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChaosLines } from "../src/design/ChaosLines.js";
import type { GearPiece } from "@gear-solver/core";
import { chaosViewOf } from "../src/lib/chaos/chaosView.js";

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

  it("G1: a prism with its icon reads only its stat and amount; name and level go to the hover", () => {
    const g = { items: { ...(game as { items: object }).items, "16101": { name: "Crimson Dimension: Smite", icon: "TI_Prism_Fire_Singularity" } } } as never;
    const v = chaosViewOf(piece({
      main: [{ stat: "atkPct", value: 14, percent: true, source: "option" }],
      prisms: [{ itemId: 16101, element: "CET_FIRE", level: 2, content: "BT_STAT_SINGULARITY", stat: "atkPct", value: 6.2, percent: true }],
    } as Partial<GearPiece>), g)!;
    expect(v.lines[1]).toEqual({
      text: "Attack +6.2%", combatOnly: true, content: "Singularity", icon: "TI_Prism_Fire_Singularity", detail: "Crimson Dimension: Smite (Lv 2)",
    });
    const html = renderToStaticMarkup(createElement(ChaosLines, { lines: v.lines }));
    expect(html).toContain('src="/img/items/TI_Prism_Fire_Singularity.webp"');
    expect(html).toContain('title="Crimson Dimension: Smite (Lv 2) — In Singularity only — not counted in stats or CP."');
    expect(html).not.toContain("Singularity only)");
    // sevih 16/12 15:40: prisms a third bigger — 26 px on a full card, 20 px compact.
    expect(html).toContain("h-6.5 w-6.5");
    expect(renderToStaticMarkup(createElement(ChaosLines, { lines: v.lines, compact: true }))).toContain("h-5 w-5");
  });

  it("a reactor line and a module effect carry their rank (OptionGrade → SSS…E); a prism none", () => {
    const r = chaosViewOf(piece({
      main: [
        { stat: "atkPct", value: 20, percent: true, source: "option", chaosGrade: 1 },
        { stat: "defPct", value: 8, percent: true, source: "option", chaosGrade: 4 },
        { stat: "hpPct", value: 2, percent: true, source: "option", chaosGrade: 10 },
        { stat: "hpPct", value: 2, percent: true, source: "option", chaosGrade: 11 },
      ],
      prisms: [{ itemId: 16101, element: "CET_FIRE", level: 2, content: "BT_STAT_SINGULARITY", stat: "atkPct", value: 6.2, percent: true }],
    } as Partial<GearPiece>), game)!;
    expect(r.lines.map((l) => l.rank ?? null)).toEqual([
      { letter: "SSS", color: "#b266ff" },
      { letter: "AAA", color: "#F5340E" },
      { letter: "E", color: "#778899" },
      null,
      null,
    ]);
    const m = chaosViewOf(piece({
      uid: "m", itemId: 310001, slot: "chaosModule", classLimit: "CCT_ATTACKER",
      chaosEffect: { effect: "UO_MODULE_ATTACKER_01", level: 1, grade: 6, name: null, desc: "Ultimate +25%", combatOnly: true },
    } as Partial<GearPiece>), game)!;
    expect(m.lines[0]!.rank).toEqual({ letter: "A", color: "#F5340E" });
  });

  it("any other piece is not a Chaos view", () => {
    expect(chaosViewOf(piece({ slot: "weapon" }), game)).toBeNull();
  });
});

