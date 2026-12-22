/** How SOLVE CP ranks the pieces of a slot (`lib/solver/cpRanking.ts`). */
import { describe, expect, it } from "vitest";
import type { GearPiece } from "@gear-solver/core";
import { cpRankings } from "../src/lib/solver/cpRanking.js";

type Slot = "weapon" | "helmet" | "armor" | "gloves" | "boots";
const SLOTS: Slot[] = ["weapon", "helmet", "armor", "gloves", "boots"];
/** `stars` carries the piece's own worth. */
const piece = (uid: string, slot: Slot, worth: number, set: string | null = null) => ({ uid, slot, star: worth, armorSetId: set }) as unknown as GearPiece;
/** Worth of the pieces, plus 50 for a pair and 200 for four of set X, 60 for a pair of Y; the weapon multiplies. */
const cpOf = (o: Partial<Record<Slot, GearPiece>>): number => {
  const worn = Object.values(o).filter((p) => p !== undefined);
  const n = (set: string) => worn.filter((p) => p.armorSetId === set).length;
  const armor = worn.filter((p) => p.slot !== "weapon").reduce((s, p) => s + p.star!, 0) + (n("X") >= 4 ? 200 : n("X") >= 2 ? 50 : 0) + (n("Y") >= 2 ? 60 : 0);
  return armor * (1 + (o.weapon?.star ?? 0) / 100);
};
const ranked = (pools: Record<Slot, GearPiece[]>, worn: Partial<Record<Slot, GearPiece>> = {}) => {
  const rank = cpRankings(SLOTS, pools, worn, cpOf);
  return Object.fromEntries(SLOTS.map((s, i) => [s, [...pools[s]].sort((a, b) => rank[i]!(b) - rank[i]!(a)).map((p) => p.uid)])) as Record<Slot, string[]>;
};
const ARMOR = ["helmet", "armor", "gloves", "boots"] as const;
const pools = (over: Partial<Record<Slot, GearPiece[]>> = {}): Record<Slot, GearPiece[]> => ({
  weapon: [piece("w1", "weapon", 10), piece("w2", "weapon", 40)],
  ...Object.fromEntries(ARMOR.map((s) => [s, [piece(`${s}-plain`, s, 20), piece(`${s}-x`, s, 5, "X"), piece(`${s}-poor`, s, 4)]])) as Record<(typeof ARMOR)[number], GearPiece[]>,
  ...over,
});

describe("cpRankings", () => {
  it("a set's pieces rank by what the set brings, whatever the hero wears", () => {
    const worn = { helmet: piece("helmet-plain", "helmet", 20) };
    for (const w of [{}, worn]) {
      const r = ranked(pools(), w);
      for (const s of ARMOR) expect(r[s][0]).toBe(`${s}-x`);
      expect(r.weapon).toEqual(["w2", "w1"]);
    }
  });

  it("two pairs count as a layout too", () => {
    const y = (s: Slot) => piece(`${s}-y`, s, 5, "Y"), x = (s: Slot) => piece(`${s}-x`, s, 5, "X"), plain = (s: Slot) => piece(`${s}-plain`, s, 20);
    const r = ranked(pools({ helmet: [plain("helmet"), x("helmet")], armor: [plain("armor"), x("armor")], gloves: [plain("gloves"), y("gloves")], boots: [plain("boots"), y("boots")] }));
    expect(r.helmet[0]).toBe("helmet-x");
    expect(r.boots[0]).toBe("boots-y");
  });

  it("a set that can't be formed brings nothing", () => {
    const r = ranked(pools(Object.fromEntries(["armor", "gloves", "boots"].map((s) => [s, [piece(`${s}-plain`, s as Slot, 20)]]))));
    expect(r.helmet).toEqual(["helmet-plain", "helmet-x", "helmet-poor"]);
  });

  it("copes with an empty slot", () => {
    expect(ranked(pools({ boots: [] })).boots).toEqual([]);
  });
});
