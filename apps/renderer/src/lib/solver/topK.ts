/**
 * The ranking of the builds: the one order (`compareBuilds`), the fixed-size
 * heap each worker keeps its best in (`TopKHeap`) and the rating columns that
 * keep their own best beside the objective.
 */
import type { SolveBuild, SolveMode } from "./types.js";

/** The rating columns a SOLVE also keeps the best builds of, beside its top
 *  by Score (sevih, 20/12): the table sorts the rows it was given, so a build
 *  with more damage than any of them but a lower Score never showed, until a
 *  Min pushed the high Scores out. The ratings of the results table. */
export const RATING_COLUMNS = ["hps", "ehp", "ehps", "dmg", "dmgs"] as const;

/** What builds are ranked by: the solve's objective, or a rating column. */
export type RankKey = SolveMode | (typeof RATING_COLUMNS)[number];

/** Builds kept per rating column. */
export const COLUMN_KEPT = 100;

/** Sentinel used by the heap key: SOLVE → score, SOLVE CP → cp, else the
 *  rating. CP is computed for the top-K only in SOLVE CP mode (sort key); SOLVE
 *  mode defers it to finalizeBuilds. */
function heapKey(b: SolveBuild, by: RankKey): number {
  return by === "score" ? b.score : by === "cp" ? (b.cp ?? -Infinity) : b.ratings[by];
}

/** Element-wise order of two `pieceUids` lists — the ex-aequo tie-break. */
function compareUids(x: readonly string[], y: readonly string[]): number {
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) {
    if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
  }
  return x.length - y.length;
}

/** The ONE ranking order, shared by the per-worker heap and the orchestrator's
 *  merge: the active objective (unrounded score / cp, a null cp last), then
 *  `pieceUids` so ex-aequo builds come out in the same order on every run —
 *  not in heap-arrival order, which varies with the worker split. Negative →
 *  `a` ranks first (an `Array.sort` comparator). */
export function compareBuilds(a: SolveBuild, b: SolveBuild, by: RankKey): number {
  // `-Infinity - -Infinity` is NaN (falsy) → falls through to the tie-break.
  return heapKey(b, by) - heapKey(a, by) || compareUids(a.pieceUids, b.pieceUids);
}

/** How many builds are kept per 6-gear signature (`variantSignature`) — at
 *  each worker's top-K (`TopKHeap`) and again at the merge
 *  (`collapseTalismanVariants`). 3 keeps the top talisman alternatives
 *  comparable without letting one gear combo flood the result table. */
export const TALISMAN_VARIANTS_KEPT = 3;

/** A build's 6-gear signature: `pieceUids` minus the trailing talisman —
 *  weapon..accessory + EE (fixed per hero anyway). */
export function variantSignature(b: SolveBuild): string {
  return b.pieceUids.slice(0, -1).join("|");
}

interface HeapEntry {
  key: number;
  b: SolveBuild;
  /** Position in the heap array — kept in sync by `swap` so a variant can be
   *  replaced in place. */
  pos: number;
  /** `variantSignature`, only when the heap collapses variants. */
  sig: string | null;
}

/** Fixed-capacity min-heap keyed by `heapKey` (ties: `compareBuilds`). push()
 *  drops the lowest-ranked element when full. The key is computed ONCE at push
 *  and cached alongside the build — each sift comparison is then a plain
 *  number read, the `pieceUids` tie-break only on an exact tie.
 *
 *  `variantsKept` > 0 also caps the builds per 6-gear signature: a build whose
 *  signature already holds that many only replaces the worst of them. Without
 *  it a worker's top-K could fill with talisman variants of one gear combo
 *  (near-identical — gems are a global allocation) and drop distinct
 *  candidates the merge-time collapse would have kept. The cap equals the
 *  merge's, so the merged result is unchanged whenever nothing was lost.
 *  Exported so the regression tests can hit it directly without spinning the
 *  whole engine; the solver still uses it internally. */
export class TopKHeap {
  private a: HeapEntry[] = [];
  private groups = new Map<string, HeapEntry[]>();
  constructor(private k: number, private mode: RankKey, private variantsKept = 0) {}
  push(b: SolveBuild): void {
    const key = heapKey(b, this.mode);
    const full = this.a.length >= this.k;
    // Can't enter at all — the common case once full, decided before any
    // signature string is built.
    if (full && !this.beats(key, b, this.a[0]!)) return;
    let sig: string | null = null;
    if (this.variantsKept > 0) {
      sig = variantSignature(b);
      const group = this.groups.get(sig);
      if (group && group.length >= this.variantsKept) {
        // Signature at its cap: compete with its own worst variant only.
        let worst = group[0]!;
        for (const e of group) if (this.below(e, worst)) worst = e;
        if (!this.beats(key, b, worst)) return;
        worst.key = key;
        worst.b = b;
        this.down(worst.pos); // ranks higher now → sinks away from the root
        return;
      }
    }
    const entry: HeapEntry = { key, b, pos: 0, sig };
    if (!full) {
      entry.pos = this.a.length;
      this.a.push(entry);
      this.up(entry.pos);
    } else {
      this.ungroup(this.a[0]!);
      this.a[0] = entry;
      this.down(0);
    }
    if (sig != null) {
      const group = this.groups.get(sig);
      if (group) group.push(entry); else this.groups.set(sig, [entry]);
    }
  }
  toSorted(): SolveBuild[] {
    return this.a.map((e) => e.b).sort((x, y) => compareBuilds(x, y, this.mode));
  }
  /** The lowest key that can still enter: the root's once full (on a tie
   *  `push` decides by `pieceUids`), anything before. */
  get floor(): number {
    return this.a.length < this.k ? -Infinity : this.a[0]!.key;
  }
  /** `(key, b)` ranks above entry `e`. */
  private beats(key: number, b: SolveBuild, e: HeapEntry): boolean {
    return key > e.key || (key === e.key && compareUids(b.pieceUids, e.b.pieceUids) < 0);
  }
  /** Entry `x` ranks below entry `y` (the min-heap order). */
  private below(x: HeapEntry, y: HeapEntry): boolean {
    return x.key < y.key || (x.key === y.key && compareUids(x.b.pieceUids, y.b.pieceUids) > 0);
  }
  private ungroup(e: HeapEntry): void {
    if (e.sig == null) return;
    const group = this.groups.get(e.sig)!;
    group.splice(group.indexOf(e), 1);
    if (group.length === 0) this.groups.delete(e.sig);
  }
  private swap(i: number, j: number): void {
    const x = this.a[i]!, y = this.a[j]!;
    this.a[i] = y; y.pos = i;
    this.a[j] = x; x.pos = j;
  }
  private up(i: number): void {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.below(this.a[i]!, this.a[p]!)) {
        this.swap(i, p);
        i = p;
      } else break;
    }
  }
  private down(i: number): void {
    const n = this.a.length;
    while (true) {
      const l = 2 * i + 1;
      const r = 2 * i + 2;
      let m = i;
      if (l < n && this.below(this.a[l]!, this.a[m]!)) m = l;
      if (r < n && this.below(this.a[r]!, this.a[m]!)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
  }
}

/** One heap per rating column, `k` builds each unless `own` gives it its size. */
export const columnHeaps = (k: number, own: Partial<Record<(typeof RATING_COLUMNS)[number], number>> = {}): Record<(typeof RATING_COLUMNS)[number], TopKHeap> => {
  const of = (by: (typeof RATING_COLUMNS)[number]) => new TopKHeap(own[by] ?? k, by, TALISMAN_VARIANTS_KEPT);
  return { hps: of("hps"), ehp: of("ehp"), ehps: of("ehps"), dmg: of("dmg"), dmgs: of("dmgs") };
};
