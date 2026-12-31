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
  id: `p-${slot}`, slot, name: "Piece", locked: false, equippedBy, stars: 6, enhance: 0, bt: 0, singularity: false, reforge: { n: 0, max: 9 },
  main: [], subs: [], gemSlots: null, chaosLines: slot.startsWith("chaos") ? [] : null, chaos: null,
  iconPiece: { slot, rarity: "legendary", stars: 6, enhance: 0, bt: 0, singularity: false },
}) as unknown as UiPiece;
const ame = { uid: "h9", charId: 2000093, name: "Holy Night's Blessing Dianne" } as unknown as Character;

const tile = (piece: UiPiece, equippedChar: Character | null, flags: { selected?: boolean; excluded?: boolean } = {}) =>
  renderToStaticMarkup(createElement(GearTile, { piece, equippedChar, active: false, onSelect: () => {}, ...flags })).replace(/&#x27;/g, "'");
const E_BADGE = />\s*E\s*<\/span>/;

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

describe("Tile: what tells the piece apart, written on it", () => {
  const sword = { ...pieceOf("weapon", "h9"), enhance: 15, bt: 4, singularity: true, locked: true, classLimit: "Striker", setIcon: "Set_1", reforge: { n: 9, max: 9 },
    main: [{ stat: "atk", label: "", value: "1380", percent: false, name: null }],
    subs: [{ stat: "spd", value: "12", lv: 4, reforges: 2 }, { stat: "critRate", value: "9%", lv: 3, reforges: 0 }] } as unknown as UiPiece;
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  it("level, mains and substats read without a click", () => {
    expect(text(tile(sword, ame))).toBe("+15 R9 T4 6★ 1380 12 9%");
    expect(tile(sword, ame)).toContain('title="Speed 12, 2 from reforges"');
  });

  it("the face is 35 px; set, class, lock, tick and never-used mark share one line, none over the art", () => {
    const html = tile(sword, ame, { selected: true, excluded: true });
    expect(html).toMatch(/faceicon\/FI_2000093\.webp"[^>]*style="width:35px;height:35px/);
    expect(html).toMatch(/Set_1[^]*IG_Turn_Class_Striker[^]*alt="Locked"[^]*title="Selected"[^]*title="Never used \(right-click to allow\)"/);
    expect(html).not.toContain("absolute");
  });

  it("a talisman: its main, its gems, and the slots still empty", () => {
    const gem = { type: "ATK", level: 6, stat: "atk", percent: true, value: 3 };
    const html = tile({ ...pieceOf("talisman", null), main: [{ stat: "atk", label: "", value: "15%", percent: true, name: null }],
      gemSlots: [{ unlocked: true, gem }, { unlocked: true, gem: null }, { unlocked: false, gem: null }] } as unknown as UiPiece, null);
    expect(html).toContain("TI_GEM_ATK_6.webp");
    expect(html).toContain("Lv 6 · ");
    expect(html).toContain('title="Empty gem slot"');
    expect(html).toContain('title="Locked: opens at +5"');
  });
});
