// Heroes › Progress: each axis of a hero against its maximum, and the order of
// the list (preset heroes by rank, then the fewest axes left).
import { describe, expect, it } from "vitest";
import type { Character, GameData, GearPiece, Inventory, Preset } from "@gear-solver/core";
import { heroProgressRows, presetHeroPlaces, progressOrder } from "../src/lib/heroes/heroProgress.js";

const EXP = Array.from({ length: 121 }, (_, lv) => Math.max(0, lv - 1) * 100);
const TRUST = Array.from({ length: 101 }, (_, lv) => Math.max(0, lv - 1) * 10);
const stars = { "3": { showUIStar: 3, starPlus: 0 }, "5": { showUIStar: 4, starPlus: 1 }, "9": { showUIStar: 6, starPlus: 0 } };
const game = {
  characters: {
    "2000001": { name: "A", star: 3, element: "CET_FIRE", cls: "CCT_MAGE", ingredients: { transcendByStar: stars } },
    "2000002": { name: "B", star: 2, ingredients: { transcendByStar: stars } },
    "2000043": { name: "C", star: 3, ingredients: { transcendByStar: stars } },
    "2700043": { name: "C", star: 3, ingredients: { transcendByStar: stars } },
  },
  expCharacter: EXP, trustCharacter: TRUST,
} as unknown as GameData;

const char = (uid: string, charId: number, over: Partial<Character> = {}): Character => ({
  uid, charId, name: uid, stars: 9, locked: false, exp: EXP[120]!, levelMaxStep: 3, trustExp: TRUST[100]!,
  skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, fusionCharId: 0, fusionLevel: 0, ...over,
});
const ee = (itemId: number, enhanceLevel: number) => ({ uid: `g${itemId}`, itemId, slot: "exclusive", enhanceLevel }) as unknown as GearPiece;
const inv = (characters: Character[], gear: GearPiece[] = []): Inventory => ({ characters, gear, presets: [] });
const left = (i: Inventory) => heroProgressRows(i, game, {}).map((r) => r.left.map((a) => `${a.id} ${a.now}>${a.goal}`));

describe("heroProgressRows", () => {
  it("a maxed hero has nothing left", () => {
    expect(left(inv([char("a", 2000001)], [ee(2000001, 10)]))).toEqual([[]]);
  });

  it("lists each axis below its maximum, in the game's values", () => {
    const c = char("a", 2000001, { exp: EXP[100]!, trustExp: TRUST[10]!, stars: 5, skills: { first: 2, second: 1, ultimate: 2, chainPassive: 1 } });
    expect(left(inv([c]))).toEqual([["level 100>120", "skills 2 · 1 · 2 · 1>5 · 5 · 5 · 5", "affinity 10>100", "transcend 4★+>6★", "ee +0>+10"]]);
  });

  it("a fused hero counts its Core Fusion tier in place of the skills, and two EE", () => {
    const c = char("c", 2000043, { fusionCharId: 2700043, fusionLevel: 5, skills: { first: 3, second: 3, ultimate: 4, chainPassive: 3 } });
    const [row] = heroProgressRows(inv([c], [ee(2700043, 10)]), game, {});
    expect(row!.axes.map((a) => a.id)).toEqual(["level", "fusion", "affinity", "transcend", "ee", "eeFusion"]);
    expect(row!.left.map((a) => a.id)).toEqual(["ee"]);
    expect(row!.baseStar).toBe(3);
  });

  it("an axis left out of the maximum stays shown, never left (sevih, 18/12)", () => {
    const c = char("c", 2000043, { fusionCharId: 2700043, fusionLevel: 5 });
    const goals = { "2000043": { axes: ["eeFusion"] } };
    const [row] = heroProgressRows(inv([c], [ee(2000043, 10), ee(2700043, 4)]), game, {}, goals);
    expect(row!.axes.find((a) => a.id === "eeFusion")).toMatchObject({ excluded: true, now: "+4" });
    expect(row!.left).toEqual([]);
    expect(heroProgressRows(inv([c], [ee(2000043, 10), ee(2700043, 4)]), game, {})[0]!.left.map((a) => a.id)).toEqual(["eeFusion"]);
  });

  it("shares of the way stay between 0 and 1", () => {
    for (const r of heroProgressRows(inv([char("a", 2000001, { exp: 0, trustExp: 0, stars: 0 })]), game, {}))
      for (const a of r.axes) { expect(a.done).toBeGreaterThanOrEqual(0); expect(a.done).toBeLessThanOrEqual(1); }
  });
});

describe("presetHeroPlaces", () => {
  const preset = (num: number, eeUid: string): Preset =>
    ({ num, name: `P${num}`, itemUids: ["0", "0", "0", "0", "0", "0", eeUid, "0"], chaosUids: ["0", "0"], favorite: false, presetType: 0, sortOrder: 0 });
  const i: Inventory = {
    characters: [char("a", 2000001), char("b", 2000002), char("c", 2000043, { fusionCharId: 2700043, fusionLevel: 5 })],
    gear: [ee(2000001, 10), ee(2700043, 10)],
    presets: [preset(1, "g2000001"), preset(2, "g2700043"), preset(3, "0"), preset(4, "g2000001")],
  };

  it("names a preset's hero by its Exclusive Equipment, a Core Fusion's included, in rank order", () => {
    expect(presetHeroPlaces(i, game, { 2: 1, 1: 2 }, {})).toEqual({ c: 1, a: 2 });
  });

  it("the reference picked on the card wins over the Exclusive Equipment", () => {
    expect(presetHeroPlaces(i, game, { 1: 1, 2: 2 }, { 1: { referenceUid: "b", associatedUids: [] } })).toEqual({ b: 1, c: 2, a: 3 });
  });
});

describe("progressOrder", () => {
  it("preset heroes by rank, then the fewest axes left, the maxed ones last", () => {
    const i = inv([
      char("maxed", 2000001), char("two", 2000002, { exp: EXP[100]! }), char("ranked", 2000043, { trustExp: 0 }),
    ], [ee(2000001, 10)]);
    const { preset, others } = progressOrder(heroProgressRows(i, game, { ranked: 1 }));
    expect(preset.map((r) => r.char.uid)).toEqual(["ranked"]);
    expect(others.map((r) => r.char.uid)).toEqual(["two", "maxed"]);
  });
});
