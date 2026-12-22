/** The pieces the equip window of Heroes lists for a slot. */
import { describe, expect, it } from "vitest";
import type { Character, GameData, GearPiece } from "@gear-solver/core";
import { slotChoices } from "../src/lib/heroes/slotChoices.js";

const game = { characters: { "2000001": { cls: "CCT_DEFENDER" }, "2700001": { cls: "CCT_ATTACKER" } } } as unknown as Pick<GameData, "characters">;
const hero = { uid: "h", charId: 2000001, fusionCharId: 0, fusionLevel: 0 } as Character;
const p = (uid: string, slot: string, o: object = {}) => ({ uid, slot, itemId: 1, star: 6, enhanceLevel: 0, reforgeCount: 0, subs: [], main: [], classLimit: null, equippedBy: null, ...o }) as unknown as GearPiece;
const uids = (gear: GearPiece[], slot: Parameters<typeof slotChoices>[2], h = hero) => slotChoices(gear, h, slot, game).map((g) => g.uid);

describe("slotChoices", () => {
  it("keeps the slot's pieces the hero's class can wear, those of others included", () => {
    const gear = [p("mine", "weapon", { classLimit: "CCT_DEFENDER" }), p("other", "weapon", { classLimit: "CCT_MAGE" }), p("any", "weapon", { equippedBy: "x" }), p("helm", "helmet")];
    expect(uids(gear, "weapon").sort()).toEqual(["any", "mine"]);
  });

  it("the worn piece first, then by stars, quality and enhancement", () => {
    const subs = (n: number) => [1, 2, 3, 4].map(() => ({ stat: "atk", value: 1, percent: false, ticks: n }));
    const gear = [p("five", "boots", { star: 5, subs: subs(3) }), p("poor", "boots", { subs: subs(1) }), p("good", "boots", { subs: subs(3) }), p("worn", "boots", { star: 1, equippedBy: "h" }), p("poor10", "boots", { subs: subs(1), enhanceLevel: 10 })];
    expect(uids(gear, "boots")).toEqual(["worn", "good", "poor10", "poor", "five"]);
  });

  it("an Exclusive Equipment is its hero's alone, a fused one's too", () => {
    const gear = [p("k", "exclusive", { itemId: 2000001 }), p("v", "exclusive", { itemId: 2000002 }), p("kf", "exclusive", { itemId: 2700001 })];
    expect(uids(gear, "exclusive")).toEqual(["k"]);
    expect(uids(gear, "exclusive", { ...hero, fusionCharId: 2700001 } as Character).sort()).toEqual(["k", "kf"]);
  });

  it("Talisman and Chaos slots under their own names", () => {
    const gear = [p("t", "ooparts"), p("r", "chaosReactor"), p("m", "chaosModule", { classLimit: "CCT_MAGE" })];
    expect([uids(gear, "talisman"), uids(gear, "reactor"), uids(gear, "module")]).toEqual([["t"], ["r"], []]);
  });
});
