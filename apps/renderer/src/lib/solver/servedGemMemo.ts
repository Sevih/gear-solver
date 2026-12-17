/**
 * Bounded memo of the gem allocations `solveChunk` makes to serve the stat
 * filter minimums (`serveMinFilters`), with the bucket adds of every gem delta
 * a combo is composed with.
 *
 * Both only save work: an allocation is a pure function of its path, the adds
 * one of their delta. But an allocation exists per distinct combination of
 * shortfalls, which multiplies with the number of minimums: on an exhaustive
 * solve (3.2 billion combos, sevih 17/12) with several minimums, one worker
 * kept over 1.5 GB, and every worker shares the renderer process. So past
 * `limit` entries a memo is dropped whole and fills again, the limit being a
 * share of one budget for all the workers (`gemMemoLimitOf`).
 *
 * Pure: no React, no worker.
 */
import { gemOverrideBucketAdds, type BucketAdds, type GemOverride } from "../composeBuild.js";
import type { GemAllocation } from "./gems.js";

/** Entries all the workers of a solve keep together. Measured on a real
 *  account: about 1.2 KB each, so 1.3 GB at most in a renderer that dies
 *  around 4 GB. */
export const GEM_MEMO_BUDGET = 1_000_000;
/** Entries past which a worker gains no more speed. */
const GEM_MEMO_MAX = 100_000;

/** Entries one of `workers` workers keeps. */
export function gemMemoLimitOf(workers: number): number {
  return Math.min(GEM_MEMO_MAX, Math.floor(GEM_MEMO_BUDGET / Math.max(1, workers)));
}

/** Trie node: one level per key of the path. */
export interface ServedGemNode {
  next: Map<number, ServedGemNode>;
  alloc?: GemAllocation;
}

export class ServedGemMemo {
  private roots = new Map<number, ServedGemNode>();
  private adds = new Map<GemOverride, BucketAdds>();
  private nodes = 0;

  constructor(private readonly limit: number) {}

  /** Nodes of the trie, for the tests. */
  get nodeCount(): number { return this.nodes; }
  /** Deltas whose adds are kept, for the tests. */
  get addsCount(): number { return this.adds.size; }

  /** First node of a path. The trie is only dropped here, between two paths:
   *  a path being walked stays whole, and adds one node per level at most. */
  root(key: number): ServedGemNode {
    if (this.nodes >= this.limit) { this.roots.clear(); this.nodes = 0; }
    return this.step(this.roots, key);
  }

  /** The node `key` leads to from `node`, created on first visit. */
  child(node: ServedGemNode, key: number): ServedGemNode {
    return this.step(node.next, key);
  }

  private step(level: Map<number, ServedGemNode>, key: number): ServedGemNode {
    let node = level.get(key);
    if (!node) { node = { next: new Map() }; level.set(key, node); this.nodes++; }
    return node;
  }

  /** `gemOverrideBucketAdds(delta)`, memoized by reference. */
  addsOf(delta: GemOverride): BucketAdds {
    let a = this.adds.get(delta);
    if (!a) {
      if (this.adds.size >= this.limit) this.adds.clear();
      a = gemOverrideBucketAdds(delta);
      this.adds.set(delta, a);
    }
    return a;
  }
}
