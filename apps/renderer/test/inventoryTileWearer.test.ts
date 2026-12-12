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
const { CharFace, markFaceMissing } = await import("../src/design/EquipmentIcon.js");

const pieceOf = (slot: string, equippedBy: string | null) => ({
  id: `p-${slot}`, slot, name: "Piece", locked: false, equippedBy,
  iconPiece: { slot, rarity: "legendary", stars: 6, enhance: 0, bt: 0, singularity: false },
}) as unknown as UiPiece;
const ame = { uid: "h9", charId: 2000093, name: "Holy Night's Blessing Dianne" } as unknown as Character;

const tile = (piece: UiPiece, equippedChar: Character | null, flags: { selected?: boolean; excluded?: boolean } = {}) =>
  renderToStaticMarkup(createElement(GearTile, { piece, equippedChar, active: false, onSelect: () => {}, ...flags })).replace(/&#x27;/g, "'");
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

describe("Wearer face — shape and missing image", () => {
  const classOf = (html: string) => /class="([^"]*)"/.exec(html.slice(html.indexOf("faceicon")))?.[1]?.split(" ") ?? [];

  it("round on the tile: rounded-full alone, no rounded-md to win by stylesheet order (R-075)", () => {
    const cls = classOf(tile(pieceOf("weapon", "h9"), ame));
    expect(cls).toContain("rounded-full");
    expect(cls).not.toContain("rounded-md");
  });

  it("CharFace: rounded-md by default only", () => {
    const html = (className?: string) => renderToStaticMarkup(createElement(CharFace, { charId: 7, name: "Ame", className }));
    expect(classOf(html())).toContain("rounded-md");
    expect(classOf(html("rounded-full"))).toEqual(expect.not.arrayContaining(["rounded-md"]));
    expect(classOf(html("absolute rounded-full bg-black/60"))).toEqual(expect.not.arrayContaining(["rounded-md"]));
  });

  it("a face known to have no image: every tile of that hero goes straight to the E, no new request (R-076)", () => {
    const lost = { uid: "h7", charId: 2999999, name: "Lost" } as unknown as Character;
    expect(tile(pieceOf("weapon", "h7"), lost)).toContain("FI_2999999");
    markFaceMissing(2999999);
    for (const slot of ["weapon", "helmet", "talisman", "chaosModule"]) {
      const html = tile(pieceOf(slot, "h7"), lost);
      expect(html).not.toContain("faceicon");
      expect(html).toMatch(E_BADGE);
      expect(html).toContain('title="Equipped on Lost"');
    }
  });
});

// sevih, 12/12 16:41: face at 35 px, selection tick on the right. Classes
// only (no layout engine): the face on the left, the tick in the top-right
// corner, the "never used" mark stepping left of the tick, the lock lowered
// to clear the bigger face.
describe("Tile layout — 35 px face on the left, tick on the right", () => {
  const classesOf = (html: string, marker: string) => {
    const at = html.indexOf(marker);
    const open = html.lastIndexOf("<", at);
    return /class="([^"]*)"/.exec(html.slice(open))?.[1]?.split(" ") ?? [];
  };
  const worn = () => pieceOf("weapon", "h9");

  it("the face is 35 px, in the top-left corner", () => {
    const html = tile(worn(), ame, { selected: true, excluded: true });
    expect(html).toMatch(/faceicon\/FI_2000093\.webp"[^>]*style="width:35px;height:35px/);
    expect(classesOf(html, "faceicon")).toEqual(expect.arrayContaining(["left-1", "top-0.5"]));
  });

  it("the tick sits in the top-right corner, nothing of it on the left", () => {
    const cls = classesOf(tile(worn(), ame, { selected: true }), 'title="Selected"');
    expect(cls).toEqual(expect.arrayContaining(["-right-0.5", "-top-0.5", "rounded-bl-md", "rounded-tr-md"]));
    expect(cls.filter((c) => /left/.test(c))).toEqual([]);
  });

  it("never used alone keeps the corner; with the tick it steps left of it", () => {
    const mark = 'title="Never used (right-click to allow)"';
    expect(classesOf(tile(worn(), ame, { excluded: true }), mark)).toContain("right-1");
    const both = classesOf(tile(worn(), ame, { excluded: true, selected: true }), mark);
    expect(both).toContain("right-4");
    expect(both).not.toContain("right-1");
  });

  it("the lock sits below the face (bottom-10)", () => {
    const cls = classesOf(tile({ ...worn(), locked: true } as UiPiece, ame), 'alt="Locked"');
    expect(cls).toContain("bottom-10");
  });
});
