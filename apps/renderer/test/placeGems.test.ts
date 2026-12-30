/**
 * `placeGems` — where a result's gems go: the same gems whatever the split,
 * the crit ones on the Talisman first, for the least gold.
 */
import { describe, expect, it } from "vitest";
import type { GameData } from "@gear-solver/core";
import { GEM_REMOVE_COST, isCritGem, placeGems } from "../src/lib/solver/gems.js";

// 1-9 plain gems, 11-19 crit ones.
const crit = (id: number) => id > 10;
const place = (talisman: number[], ee: number[], onTalisman: number[] = [], onEe: number[] = []) =>
  placeGems({ talisman, ee }, { talisman: onTalisman, ee: onEe }, crit);

describe("placeGems", () => {
  it("bare pieces: the crit gems on the Talisman, what doesn't fit on the EE", () => {
    expect(place([1, 2, 3, 4], [11, 12, 0, 0])).toEqual({ talisman: [11, 12, 1, 2], ee: [3, 4, 0, 0] });
    expect(place([1, 11, 12, 13], [14, 15, 2, 3])).toEqual({ talisman: [11, 12, 13, 14], ee: [15, 1, 2, 3] });
  });

  it("a crit gem socketed on the EE goes to the Talisman, the others move no more than they must", () => {
    expect(place([11, 12, 1, 2], [3, 4, 5, 6], [1, 2, 3, 4], [5, 11, 6, 12])).toEqual({ talisman: [1, 2, 11, 12], ee: [5, 3, 6, 4] });
    expect(place([11, 12, 1, 2], [3, 4, 5, 6], [1, 9, 2, 3], [4, 11, 5, 6])).toEqual({ talisman: [1, 11, 2, 12], ee: [4, 3, 5, 6] });
  });

  it("a gem that stays keeps its piece, before the crit gems gather", () => {
    const stays = (id: number) => id === 2 || id === 12;
    const at = (t: number[], e: number[], ot: number[], oe: number[]) => placeGems({ talisman: t, ee: e }, { talisman: ot, ee: oe }, crit, () => 1, stays);
    expect(at([12, 11, 13], [1, 0, 0], [0, 0, 0], [12, 0, 0])).toEqual({ talisman: [11, 13, 1], ee: [12, 0, 0] });
    expect(at([11, 13, 14], [2, 0, 0], [2, 0, 0], [0, 0, 0])).toEqual({ talisman: [2, 11, 13], ee: [14, 0, 0] });
  });

  it("more crit gems than the Talisman holds: the ones already on the EE stay there", () => {
    expect(place([11, 12, 13], [14, 15, 1], [0, 13, 1], [14, 2, 15])).toEqual({ talisman: [11, 13, 12], ee: [14, 1, 15] });
  });

  it("the gem that must leave the Talisman is the cheapest to take off", () => {
    const stage = (id: number) => (id === 1 ? 2 : 6);
    expect(placeGems({ talisman: [11, 1, 2], ee: [3, 0, 0] }, { talisman: [1, 2, 3], ee: [11, 0, 0] }, crit, stage))
      .toEqual({ talisman: [11, 2, 3], ee: [1, 0, 0] });
  });

  it("a gem on both pieces but wanted once stays on one of them", () => {
    expect(place([11, 1], [2, 3], [11, 1], [11, 1])).toEqual({ talisman: [11, 1], ee: [2, 3] });
  });

  it("no Talisman socket, no gem picked", () => {
    expect(place([], [11, 1], [], [1, 0])).toEqual({ talisman: [], ee: [1, 11] });
    expect(place([], [])).toEqual({ talisman: [], ee: [] });
    expect(place([0, 0], [0, 0], [1, 11], [2, 12])).toEqual({ talisman: [0, 0], ee: [0, 0] });
  });

  it("R-207: with sockets left empty, a new gem goes where there is room", () => {
    // Stages: 1 → 1, 2 → 2, 3 → 4, 4 → 6, crit 11 → 2, 12 → 5 (the review's case).
    const cost = (id: number) => GEM_REMOVE_COST[{ 1: 1, 2: 2, 3: 4, 4: 6, 11: 2, 12: 5 }[id] ?? 0]!;
    const on = { talisman: [1, 4, 4, 0], ee: [4, 2, 1, 1] };
    const placed = placeGems({ talisman: [11, 12, 1, 2], ee: [3, 0, 0, 0] }, on, crit, cost);
    // One removal on each piece, both of stage 1: 2,000 gold.
    expect(placed).toEqual({ talisman: [11, 12, 0, 0], ee: [3, 2, 1, 0] });
  });

  it("on random cases: the same gems, the crit ones on the Talisman, and nothing moves once there", () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((seed / 2_147_483_648) * n); };
    const gem = () => [1, 2, 3, 11, 12][rnd(5)]!;
    const some = (n: number) => Array.from({ length: n }, () => (rnd(5) ? gem() : 0));
    const real = (ids: readonly number[]) => ids.filter((id) => id !== 0);
    const sorted = (ids: readonly number[]) => real(ids).sort((x, y) => x - y);
    for (let n = 0; n < 500; n++) {
      const alloc = { talisman: some(3 + rnd(2)), ee: some(3 + rnd(2)) };
      const on = { talisman: some(alloc.talisman.length), ee: some(alloc.ee.length) };
      const placed = placeGems(alloc, on, crit);
      const wanted = [...real(alloc.talisman), ...real(alloc.ee)];
      const critOnTalisman = Math.min(wanted.filter(crit).length, alloc.talisman.length);
      expect([placed.talisman.length, placed.ee.length]).toEqual([alloc.talisman.length, alloc.ee.length]);
      expect(sorted([...placed.talisman, ...placed.ee])).toEqual(sorted(wanted));
      expect(placed.talisman.filter(crit)).toHaveLength(critOnTalisman);
      // Once there, nothing moves any more.
      expect(placeGems(placed, placed, crit)).toEqual(placed);
    }
  });
});

describe("isCritGem", () => {
  it("crit rate and crit damage only", () => {
    const game = { options: { 1: { st: "ST_ATK", ap: "OAT_RATE", v: 3 }, 2: { st: "ST_CRITICAL_RATE", ap: "OAT_RATE", v: 3 }, 3: { st: "ST_CRITICAL_DMG_RATE", ap: "OAT_RATE", v: 3 } } } as unknown as GameData;
    expect([0, 1, 2, 3, 99].map((id) => isCritGem(id, game))).toEqual([false, false, true, true, false]);
  });
});
