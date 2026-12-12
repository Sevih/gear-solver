// Inventory tile: the wearer's face (as on the Optimizer's result cards) in
// place of the old "E" badge, their name on hover; the "E" stays when the
// wearer is unknown (sevih, 12/12 12:19). Rendered server-side, the
// equipment icon mocked to a marker.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Character } from "@gear-solver/core";
import type { UiPiece } from "../src/design/adapter.js";

vi.mock("../src/design/EquipmentIcon.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/design/EquipmentIcon.js")>()),
  EquipmentIcon: () => createElement("i", { "data-equipment-icon": "" }),
}));

const { GearTile } = await import("../src/screens/inventory/VirtualGearGrid.js");

const pieceOf = (slot: string, equippedBy: string | null) => ({
  id: `p-${slot}`, slot, name: "Piece", locked: false, equippedBy,
  iconPiece: { slot, rarity: "legendary", stars: 6, enhance: 0, bt: 0, singularity: false },
}) as unknown as UiPiece;
const ame = { uid: "h9", charId: 2000093, name: "Holy Night's Blessing Dianne" } as unknown as Character;

const tile = (piece: UiPiece, equippedChar: Character | null) =>
  renderToStaticMarkup(createElement(GearTile, { piece, equippedChar, active: false, onSelect: () => {} })).replace(/&#x27;/g, "'");
const E_BADGE = />E<\/span>/;

describe("Inventory tile — wearer", () => {
  it.each(["weapon", "boots", "exclusive", "talisman", "chaosReactor", "chaosModule"])(
    "a worn %s shows the wearer's face, named on hover, and no E",
    (slot) => {
      const html = tile(pieceOf(slot, "h9"), ame);
      expect(html).toMatch(/<img src="\/img\/characters\/faceicon\/FI_2000093.webp" alt="Holy Night's Blessing Dianne" title="Equipped on Holy Night's Blessing Dianne"/);
      expect(html).not.toMatch(E_BADGE);
    },
  );

  it("a hero without a name: #charId on hover", () => {
    expect(tile(pieceOf("weapon", "h9"), { ...ame, name: null })).toContain('title="Equipped on #2000093"');
  });

  it("worn by a hero missing from the capture: the E, said on hover", () => {
    const html = tile(pieceOf("weapon", "h404"), null);
    expect(html).toMatch(E_BADGE);
    expect(html).toContain('title="Equipped (hero not in the capture)"');
    expect(html).not.toContain("faceicon");
  });

  it("a free piece: neither face nor E", () => {
    const html = tile(pieceOf("weapon", null), null);
    expect(html).not.toContain("faceicon");
    expect(html).not.toMatch(E_BADGE);
  });
});
