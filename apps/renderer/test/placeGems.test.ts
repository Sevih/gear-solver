/**
 * `placeGems` — where a result's gems go: the same gems whatever the split,
 * the ones already socketed left alone, the crit ones on the Talisman first.
 */
import { describe, expect, it } from "vitest";
import type { GameData } from "@gear-solver/core";
import { isCritGem, placeGems } from "../src/lib/solver/gems.js";

// 1-9 plain gems, 11-19 crit ones.
const crit = (id: number) => id > 10;
const place = (talisman: number[], ee: number[], onTalisman: number[] = [], onEe: number[] = []) =>
  placeGems({ talisman, ee }, { talisman: onTalisman, ee: onEe }, crit);

describe("placeGems", () => {
  it("bare pieces: the crit gems on the Talisman, what doesn't fit on the EE", () => {
    expect(place([1, 2, 3, 4], [11, 12, 0, 0])).toEqual({ talisman: [11, 12, 1, 2], ee: [3, 4, 0, 0] });
    expect(place([1, 11, 12, 13], [14, 15, 2, 3])).toEqual({ talisman: [11, 12, 13, 14], ee: [15, 1, 2, 3] });
  });

  it("a wanted gem already socketed stays in its socket, a crit one on the EE included", () => {
    const on = place([11, 12, 1, 2], [3, 4, 5, 6], [1, 2, 3, 4], [5, 11, 6, 12]);
    expect(on).toEqual({ talisman: [1, 2, 3, 4], ee: [5, 11, 6, 12] });
  });

  it("only what changes moves: the crit gem to add takes the Talisman's free socket", () => {
    expect(place([11, 12, 1, 2], [3, 4, 5, 6], [1, 9, 2, 3], [4, 11, 5, 6])).toEqual({ talisman: [1, 12, 2, 3], ee: [4, 11, 5, 6] });
  });

  it("a gem on both pieces but wanted once: a crit one stays on the Talisman, another on the EE", () => {
    expect(place([11, 1], [2, 3], [11, 1], [11, 1])).toEqual({ talisman: [11, 2], ee: [3, 1] });
  });

  it("no Talisman socket, no gem picked", () => {
    expect(place([], [11, 1], [], [1, 0])).toEqual({ talisman: [], ee: [1, 11] });
    expect(place([], [])).toEqual({ talisman: [], ee: [] });
    expect(place([0, 0], [0, 0], [1, 11], [2, 12])).toEqual({ talisman: [0, 0], ee: [0, 0] });
  });

  it("on random cases: the same gems, no fewer left in place than by the solver's split", () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((seed / 2_147_483_648) * n); };
    const gem = () => [1, 2, 3, 11, 12][rnd(5)]!;
    // Wanted gems a piece already holds, sockets aside: the ones that don't move.
    const kept = (want: number[], on: number[]) => {
      const left = [...on];
      return want.filter((id) => { const i = id ? left.indexOf(id) : -1; if (i >= 0) left.splice(i, 1); return i >= 0; }).length;
    };
    const sorted = (a: { talisman: number[]; ee: number[] }) => [...a.talisman, ...a.ee].sort((x, y) => x - y);
    for (let n = 0; n < 500; n++) {
      const alloc = { talisman: Array.from({ length: 4 + rnd(2) }, gem), ee: Array.from({ length: 4 + rnd(2) }, gem) };
      const socketed = { talisman: Array.from({ length: 5 }, () => (rnd(4) ? gem() : 0)), ee: Array.from({ length: 5 }, () => (rnd(4) ? gem() : 0)) };
      const placed = placeGems(alloc, socketed, crit);
      expect(sorted(placed)).toEqual(sorted(alloc));
      const stay = (a: typeof alloc) => kept(a.talisman, socketed.talisman.slice(0, alloc.talisman.length)) + kept(a.ee, socketed.ee.slice(0, alloc.ee.length));
      expect(stay(placed)).toBeGreaterThanOrEqual(stay(alloc));
      // Placed on what it just filled, nothing moves any more.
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
