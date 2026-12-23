/**
 * The game's equipment screen order: `HERO_GRID`, 5 × 2 with the Chaos pieces
 * (`GearGrid`: Heroes, Presets, Teams, Empty slots, the Optimizer's result
 * cards — sevih 16/12), and its narrow layout `HERO_GRID_NARROW` (Compare).
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HERO_GRID, HERO_GRID_COLUMNS, HERO_GRID_NARROW, SLOTS, toDesignSlot, toEngineSlot } from "../src/design/tokens.js";
import { GearGrid } from "../src/design/GearGrid.js";
import { EmptySlotsPanel } from "../src/screens/builder/EmptySlotsPanel.js";

describe("HERO_GRID", () => {
  it("HERO_GRID: the game's equipment screen with the Chaos pieces, 5 × 2 (sevih 16/12)", () => {
    expect(HERO_GRID_COLUMNS).toBe(5);
    expect(HERO_GRID.slice(0, 5)).toEqual(["weapon", "exclusive", "reactor", "helmet", "armor"]);
    expect(HERO_GRID.slice(5)).toEqual(["accessory", "talisman", "module", "gloves", "boots"]);
    expect([...HERO_GRID].sort()).toEqual(SLOTS.map((s) => s.id).sort());
  });

  it("GearGrid draws the ten cells in that order, five columns", () => {
    const html = renderToStaticMarkup(createElement(GearGrid, { cell: (slot: string) => createElement("i", null, slot) }));
    expect(html).toContain(`grid-template-columns:repeat(${HERO_GRID_COLUMNS}, minmax(0, 1fr))`);
    expect([...html.matchAll(/<i>([a-z]+)<\/i>/g)].map((m) => m[1])).toEqual([...HERO_GRID]);
  });

  it("GearGrid narrow (Compare): 3 + 3, then EE, Reactor / Talisman, Module centered (sevih 16/12 14:41)", () => {
    expect(HERO_GRID_NARROW).toEqual(["weapon", "helmet", "armor", "accessory", "gloves", "boots", "exclusive", "reactor", "talisman", "module"]);
    expect([...HERO_GRID_NARROW].sort()).toEqual([...HERO_GRID].sort());
    const html = renderToStaticMarkup(createElement(GearGrid, { layout: "narrow", cell: (slot: string) => createElement("i", null, slot) }));
    expect(html).toContain("grid-cols-6");
    expect([...html.matchAll(/<i>([a-z]+)<\/i>/g)].map((m) => m[1])).toEqual([...HERO_GRID_NARROW]);
    // The two-cell rows start at column 2 of 6: centered under the three-cell rows.
    expect([...html.matchAll(/class="([^"]*col-start-2[^"]*)"><i>([a-z]+)/g)].map((m) => m[2])).toEqual(["exclusive", "talisman"]);
  });

  it("Empty slots: the ten checkboxes in the game's layout, then « Gems »", () => {
    const html = renderToStaticMarkup(createElement(EmptySlotsPanel, { emptySlots: ["chaosReactor"], dispatch: () => {} }));
    expect([...html.matchAll(/aria-label="([A-Za-z]+)"/g)].map((m) => m[1])).toEqual(
      ["Weapon", "Exclusive", "Reactor", "Helmet", "Armor", "Accessory", "Talisman", "Module", "Gloves", "Boots", "Gems"],
    );
    expect(html).toMatch(/aria-label="Reactor"[^>]*checked=""/);
  });

  it("maps to engine slots and back, the Chaos pieces and the talisman included", () => {
    const engine = HERO_GRID.map(toEngineSlot);
    expect(engine).toEqual(expect.arrayContaining(["chaosReactor", "chaosModule", "ooparts"]));
    expect(engine.map(toDesignSlot)).toEqual([...HERO_GRID]);
  });
});
