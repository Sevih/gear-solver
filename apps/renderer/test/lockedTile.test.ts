// The game's lock on the small gear tiles: where asked for (Heroes, Presets,
// Worklist), on a locked piece only.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SlotMini, type IconPiece } from "../src/design/EquipmentIcon.js";

const piece = (locked: boolean): IconPiece => ({ slot: "weapon", rarity: "legendary", stars: 6, enhance: 15, bt: 2, singularity: false, locked });
const tile = (locked: boolean, lock?: boolean) => renderToStaticMarkup(createElement(SlotMini, { slot: "weapon", piece: piece(locked), size: 55, ...(lock ? { lock } : {}) }));

describe("SlotMini — the game's lock", () => {
  it("shows on a locked piece where asked for, nowhere else", () => {
    expect(tile(true, true)).toContain("CT_Slot_Lock");
    expect(tile(false, true)).not.toContain("CT_Slot_Lock");
    expect(tile(true)).not.toContain("CT_Slot_Lock");
  });
});
