// Points paid with whole items, the fewest wasted (sevih, 18/12).
import { describe, expect, it } from "vitest";
import { leastOver, type PointUnit } from "../src/lib/heroes/leastOver.js";

const paid = (units: readonly PointUnit[], counts: readonly number[]) => counts.reduce((s, n, i) => s + n * units[i]!.value, 0);

/** Every combination: the least sum ≥ need, or everything. */
function brute(need: number, units: readonly PointUnit[]): number {
  let best = Infinity;
  const walk = (i: number, sum: number) => {
    if (sum >= need) { best = Math.min(best, sum); return; }
    if (i === units.length) return;
    for (let n = 0; n <= units[i]!.count; n++) walk(i + 1, sum + n * units[i]!.value);
  };
  walk(0, 0);
  return best === Infinity ? units.reduce((s, u) => s + u.value * u.count, 0) : best;
}

describe("leastOver", () => {
  it("sevih's case: one big present less, the smaller ones to fill in exactly", () => {
    // Favourite presents (×1.5): 1500, 750, 300, 150. Greedy: 3 × 1500 = 4500 for 4200.
    const units = [{ value: 1500, count: 10 }, { value: 750, count: 10 }, { value: 300, count: 10 }, { value: 150, count: 10 }];
    const counts = leastOver(4200, units);
    expect(paid(units, counts)).toBe(4200);
    expect(counts).toEqual([2, 1, 1, 1]);
  });

  it("the big ones first among the cheapest sums, the small ones kept", () => {
    const units = [{ value: 100, count: 20 }, { value: 500, count: 4 }];
    expect(leastOver(1000, units)).toEqual([0, 2]);
  });

  it("everything when the stock doesn't reach the need, nothing for no need", () => {
    const units = [{ value: 250, count: 3 }, { value: 600, count: 1 }];
    expect(leastOver(5000, units)).toEqual([3, 1]);
    expect(leastOver(0, units)).toEqual([0, 0]);
    expect(leastOver(100, [])).toEqual([]);
  });

  it("a unit worth nothing or held 0 times is never taken", () => {
    expect(leastOver(300, [{ value: 0, count: 5 }, { value: 200, count: 0 }, { value: 100, count: 9 }])).toEqual([0, 0, 3]);
  });

  it("the game's XP food over a full level 1 → 100, at once", () => {
    const units = [{ value: 8000, count: 2000 }, { value: 2500, count: 50 }, { value: 600, count: 50 }, { value: 250, count: 50 }];
    // Every value is a multiple of 50: 9 984 100 is the least sum that can pass the need.
    const counts = leastOver(9_984_065, units);
    expect(paid(units, counts)).toBe(9_984_100);
    expect(counts[0]).toBeGreaterThanOrEqual(1240);
  });

  it("matches every combination on random stocks", () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n; };
    const values = [100, 150, 200, 250, 300, 500, 600, 750, 1000, 1500, 2500, 8000];
    for (let t = 0; t < 400; t++) {
      const units = Array.from({ length: 1 + rnd(4) }, () => ({ value: values[rnd(values.length)]!, count: rnd(6) }));
      const need = rnd(9000);
      const counts = leastOver(need, units);
      counts.forEach((n, i) => expect(n).toBeLessThanOrEqual(units[i]!.count));
      expect(paid(units, counts)).toBe(brute(need, units));
    }
  });
});
