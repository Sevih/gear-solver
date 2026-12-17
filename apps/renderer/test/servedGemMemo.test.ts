import { describe, expect, it } from "vitest";
import { gemOverrideBucketAdds, type GemOverride } from "../src/lib/composeBuild.js";
import { GEM_MEMO_BUDGET, gemMemoLimitOf, ServedGemMemo } from "../src/lib/solver/servedGemMemo.js";

describe("ServedGemMemo", () => {
  it("finds a path again, and tells two paths apart", () => {
    const memo = new ServedGemMemo(100);
    const node = memo.child(memo.child(memo.root(1), 10), 20);
    expect(memo.child(memo.child(memo.root(1), 10), 20)).toBe(node);
    expect(memo.child(memo.child(memo.root(2), 10), 20)).not.toBe(node);
    expect(memo.nodeCount).toBe(6);
  });

  it("the trie stays under its limit plus one path, however many paths are walked", () => {
    const memo = new ServedGemMemo(50);
    let most = 0;
    for (let i = 0; i < 5000; i++) {
      let node = memo.root(i);
      for (let d = 0; d < 5; d++) node = memo.child(node, d);
      most = Math.max(most, memo.nodeCount);
    }
    expect(most).toBeGreaterThanOrEqual(50);
    expect(most).toBeLessThanOrEqual(50 + 5);
  });

  it("a path being walked outlives a drop", () => {
    const memo = new ServedGemMemo(1);
    const first = memo.root(1);
    memo.root(2); // drops the trie
    const child = memo.child(first, 5);
    expect(memo.child(first, 5)).toBe(child);
  });

  it("keeps the adds by reference, under the limit, and recomputes the same ones after a drop", () => {
    const memo = new ServedGemMemo(10);
    const deltas: GemOverride[] = Array.from({ length: 35 }, (_, i) => ({ flat: { atk: i + 1 }, pct: { critRate: 3 } }));
    expect(memo.addsOf(deltas[0]!)).toBe(memo.addsOf(deltas[0]!));
    for (const d of deltas) {
      expect(memo.addsOf(d)).toEqual(gemOverrideBucketAdds(d));
      expect(memo.addsCount).toBeLessThanOrEqual(10);
    }
    expect(memo.addsOf(deltas[0]!)).toEqual(gemOverrideBucketAdds(deltas[0]!));
  });

  it("the workers share one budget, whatever their number", () => {
    for (let n = 1; n <= 64; n++) {
      expect(gemMemoLimitOf(n)).toBeGreaterThan(10_000);
      expect(gemMemoLimitOf(n) * n).toBeLessThanOrEqual(GEM_MEMO_BUDGET);
    }
    expect(gemMemoLimitOf(1)).toBe(100_000);
    expect(gemMemoLimitOf(15)).toBe(66_666);
  });
});
