/**
 * What bounds the cartesian: the per-slot rankings and keep-counts of the combo
 * budget (`keepTopUnion`, `allocateComboBudget`), the bound that tells whether
 * a Min is in reach of the kept pieces (`sheetUpperBound`), and the SOLVE CP
 * dominance prune (`pruneDominatedForCp`).
 */
import type { GameData, GearPiece } from "@gear-solver/core";
import { pieceSetLevel } from "@gear-solver/core";
import {
  aggregatePrefixBuckets,
  applyBucketAdds,
  BUCKET_ARRAY_LENGTH,
  computeSetBonuses,
  finalStatsFromBucketArray,
  gemOverrideBucketAdds,
  pieceBucketAdds,
  setBonusBucketAdds,
  teamBuffBucketAdds,
  type BucketAdds,
  type FinalStats,
  type FinalStatsBaseline,
  type GearBuckets,
  type ScalingMap,
  type TeamBuff,
} from "../composeBuild.js";
import { ROLL_NORMS, STAT_TO_PRIORITY } from "./ratings.js";
import { isPctRollWithoutNorm } from "../statRegistry.js";

/** Per-roll priority score for ONE piece: Σ over its rolls of
 *  `priority[userKey] × value / ROLL_NORMS[engineKey]`. Combat-only main options
 *  (conditional +15 singularity stats) are skipped — they're not on the sheet the
 *  score targets — and so is a % main on a flat-only axis (`isPctRollWithoutNorm`).
 *  ROLL_NORMS (per-roll magnitude, e.g. flat atk≈300, atkPct≈40,
 *  crc≈20) NOT STAT_NORMS (endgame final magnitude): the two scales differ ~100×,
 *  so STAT_NORMS here would rank percent rolls 100× too low. Rolls carry engine
 *  keys (`atkPct`, `critRate`, …) while `priority` is user-keyed (`atk`, `crc`, …)
 *  — `STAT_TO_PRIORITY` bridges. Returns a closure so the combo-budget prune can
 *  rank each slot's pool by one cheap pass. */
export function priorityScoreOf(priority: Record<string, number>): (p: GearPiece) => number {
  return (p) => {
    let s = 0;
    for (const r of p.subs) {
      const w = priority[STAT_TO_PRIORITY[r.stat] ?? r.stat] ?? 0;
      if (w) s += w * r.value / (ROLL_NORMS[r.stat] ?? 100);
    }
    for (const r of p.main) {
      if (r.combatOnly || isPctRollWithoutNorm(r)) continue;
      const w = priority[STAT_TO_PRIORITY[r.stat] ?? r.stat] ?? 0;
      if (w) s += w * r.value / (ROLL_NORMS[r.stat] ?? 100);
    }
    return s;
  };
}

/** Priority-agnostic ranking proxy: total normalized roll magnitude of a piece
 *  (Σ value / ROLL_NORMS over its non-combat rolls, minus the % mains on a
 *  flat-only axis — `isPctRollWithoutNorm`). Used ONLY to bound the
 *  Score-mode-without-priority cartesian — there's no objective to optimize, so
 *  we keep the fullest-rolled pieces per slot rather than leaving the pool
 *  unbounded (which is the multi-hundred-million-combo hang). */
export function magnitudeScoreOf(p: GearPiece): number {
  let s = 0;
  for (const r of p.subs) s += r.value / (ROLL_NORMS[r.stat] ?? 100);
  for (const r of p.main) if (!r.combatOnly && !isPctRollWithoutNorm(r)) s += r.value / (ROLL_NORMS[r.stat] ?? 100);
  return s;
}

/** Reference combo budget for the per-slot auto-prune: the cartesian the solver
 *  is allowed to walk at Top% 30 (the former default). At ~5-13M combos/s across
 *  a modern worker pool (Score is heavier per combo than CP) this finishes in
 *  ~1-2s; the Top% slider scales it linearly (`budget = COMBO_BUDGET × topPct/30`,
 *  so the UI default of 60 walks ~16M). Applies to every objective (priority / CP /
 *  magnitude) — a per-slot percentage can't bound the product. */
export const COMBO_BUDGET = 8_000_000;

/** Generic top-N selector: score every piece with `scoreOf`, keep the top `n`
 *  (clamped to [1, length]), then re-add the few protected pieces the budget
 *  must not drop:
 *   - For each required set, only its SINGLE top-scoring member not already in
 *     the slice. A slot holds one piece, and a set needs `count` pieces across
 *     DISTINCT armor slots — so keeping ONE member per set per slot already makes
 *     any count (up to 4) formable. Keeping ALL members (the old behaviour) blew
 *     the combo budget: with a required set the armor pools stayed at their full
 *     pre-prune size (a "Speed 4pc" reco on a speed-rich account re-added every
 *     Speed piece → ∏ back to ~2e9 / minutes). The best members are in the top-N
 *     anyway (the priority that defines the build scores them high), so the
 *     dropped tail is low-value gear.
 *   - Every `pinUid` (the hero's currently-equipped piece) so the solver can
 *     always at least reproduce the current build → never a WORSE result.
 *  Shared by every per-slot auto-prune objective (priority / CP / magnitude), so
 *  all three honor set feasibility + pinning identically while staying bounded
 *  to `keep + #requiredSets + #pins`. */
export function keepTopN(
  pieces: GearPiece[],
  scoreOf: (p: GearPiece) => number,
  n: number,
  requiredSetIds: Set<string>,
  pinUids?: Set<string>,
): GearPiece[] {
  if (pieces.length === 0) return pieces;
  const scored = pieces.map((p) => ({ p, s: scoreOf(p) }));
  scored.sort((a, b) => b.s - a.s);
  const keep = Math.max(1, Math.min(pieces.length, n));
  const kept = scored.slice(0, keep).map((e) => e.p);
  if (requiredSetIds.size === 0 && !pinUids?.size) return kept;
  const keptUids = new Set(kept.map((p) => p.uid));
  // Required sets already represented in the top-N slice need no extra member.
  const coveredSets = new Set<string>();
  for (const p of kept) if (p.armorSetId && requiredSetIds.has(p.armorSetId)) coveredSets.add(p.armorSetId);
  // Walk in score order so each set's promoted member is its best, and a pin is
  // added once. At most one member per still-uncovered required set + every pin.
  for (const { p } of scored) {
    if (keptUids.has(p.uid)) continue;
    const uncoveredSet = p.armorSetId != null && requiredSetIds.has(p.armorSetId) && !coveredSets.has(p.armorSetId);
    if (uncoveredSet || pinUids?.has(p.uid)) {
      kept.push(p);
      keptUids.add(p.uid);
      if (uncoveredSet) coveredSets.add(p.armorSetId!);
    }
  }
  return kept;
}

/** Constraint-aware retention for the combo-budget prune. The prune ranks each
 *  slot by the build OBJECTIVE (priority / CP / magnitude), which optimizes a
 *  weighted SUM — but a hard `min` on stat X needs a per-build FLOOR on X that a
 *  sum-ranking doesn't preserve: a piece great at another wanted stat but weak in
 *  X outscores the moderate-X piece the floor needs, so the X-rich pieces get
 *  dropped and the solve returns NOTHING even though a feasible build exists (the
 *  full pool would find it). Reproduced: priority spd+chc+eff, min eff 570 → 0
 *  builds, yet forcing a 2pc-eff set (which whitelists the eff pieces back in)
 *  finds them.
 *
 *  Fix: keep the UNION of the objective's top slice AND one top slice per
 *  min-constrained stat (each scored by that stat's own roll magnitude). The
 *  budget `n` is split evenly across the objective + the `floorScorers`, so the
 *  union size stays ≤ `n` (≈ `⌈n/(k+1)⌉·(k+1)`) and the ∏-keep budget still
 *  holds. With ≥1 kept per slot per constrained stat, the MAX reachable value of
 *  each constrained stat survives the prune → its floor is reachable whenever the
 *  unpruned pool could reach it. No floor scorers (no min filters) → identical to
 *  a plain `keepTopN` by the objective. */
export function keepTopUnion(
  pieces: GearPiece[],
  objectiveScore: (p: GearPiece) => number,
  floorScorers: Array<(p: GearPiece) => number>,
  n: number,
  requiredSetIds: Set<string>,
  pinUids?: Set<string>,
): GearPiece[] {
  if (floorScorers.length === 0) return keepTopN(pieces, objectiveScore, n, requiredSetIds, pinUids);
  const scorers = [objectiveScore, ...floorScorers];
  const per = Math.max(1, Math.ceil(n / scorers.length));
  const keptUids = new Set<string>();
  const kept: GearPiece[] = [];
  for (const scoreOf of scorers) {
    for (const p of keepTopN(pieces, scoreOf, per, requiredSetIds, pinUids)) {
      if (!keptUids.has(p.uid)) { keptUids.add(p.uid); kept.push(p); }
    }
  }
  return kept;
}

/** How good a piece of `pool` is at every Min at once: each Min's own score over
 *  the pool's best, square-rooted so a piece fair at all beats one that has a
 *  single stat. */
export function togetherScorer(floors: ReadonlyArray<{ score: (p: GearPiece) => number }>, pool: readonly GearPiece[]): (p: GearPiece) => number {
  const best = floors.map(({ score }) => pool.reduce((m, p) => Math.max(m, score(p)), 0));
  return (p) => floors.reduce((sum, { score }, k) => sum + (best[k]! > 0 ? Math.sqrt(Math.max(0, score(p)) / best[k]!) : 0), 0);
}

/** One gem the solver may socket — its resolved stat (`resolveStat` at tick 1). */
export type GemRoll = { stat: string; value: number; percent: boolean };

/** Upper bound of every sheet stat over the builds `pools` can form: each
 *  bucket entry at its best over the slot's pieces, summed over the slots —
 *  a bound, as the pieces maxing two entries may differ —, plus on each entry
 *  the best of the Talisman + EE gem part (their socketed gems, or their mains
 *  and the `gemSlots` largest gems of `gems` on that entry: the allocation, a
 *  min-serving one included, picks among those), the best armor-set bonus (a
 *  4-pc, or two 2-pc of distinct sets, over the sets and set levels the armor
 *  pools hold) and the team
 *  buffs taken whole. Every sheet stat is
 *  non-decreasing in each bucket entry (see `pruneDominatedForCp`), so no
 *  build of `pools` beats it on any stat. The combo-budget prune engages a
 *  Min's floor scorer only when this bound, on the objective's slice, stays
 *  under the Min (`precomputeContext`). */
export function sheetUpperBound(
  baseline: FinalStatsBaseline,
  scaling: ScalingMap,
  pools: Readonly<Record<"weapon" | "helmet" | "armor" | "gloves" | "boots" | "accessory" | "ooparts", readonly GearPiece[]>>,
  ee: GearPiece | null,
  sets: GameData["sets"] | null,
  gems: readonly GemRoll[],
  gemSlots: number,
  teamBuffs: readonly TeamBuff[],
  /** The solve's Chaos pieces (`PrecomputedSolveContext.chaos`), in every build. */
  chaos: readonly GearPiece[] = [],
): FinalStats {
  const L = BUCKET_ARRAY_LENGTH;
  const arrOf = (adds: BucketAdds): Float64Array => {
    const a = new Float64Array(L);
    applyBucketAdds(a, adds);
    return a;
  };
  const maxInto = (acc: Float64Array, a: Float64Array): void => {
    for (let i = 0; i < L; i++) if (a[i]! > acc[i]!) acc[i] = a[i]!;
  };
  const addInto = (acc: Float64Array, a: Float64Array): void => {
    for (let i = 0; i < L; i++) acc[i]! += a[i]!;
  };
  /** Each entry at its best over `pieces` (0 for an empty pool). */
  const bestOf = (pieces: readonly GearPiece[], gemOverrideActive: boolean): Float64Array => {
    if (pieces.length === 0) return new Float64Array(L);
    const m = new Float64Array(L).fill(Number.NEGATIVE_INFINITY);
    for (const p of pieces) maxInto(m, arrOf(pieceBucketAdds(p, gemOverrideActive)));
    return m;
  };
  const total = new Float64Array(L);
  for (const slot of ["weapon", "helmet", "armor", "gloves", "boots", "accessory"] as const) addInto(total, bestOf(pools[slot], false));
  // The solve's Chaos pieces are in every build.
  for (const p of chaos) addInto(total, arrOf(pieceBucketAdds(p, false)));

  // Talisman + EE: socketed gems, or the gem override in their place.
  const socketed = bestOf(pools.ooparts, false);
  const overridden = bestOf(pools.ooparts, true);
  if (ee) {
    addInto(socketed, arrOf(pieceBucketAdds(ee, false)));
    addInto(overridden, arrOf(pieceBucketAdds(ee, true)));
  }
  const gemValues = new Map<number, number[]>();
  for (const g of gems) {
    const { idx, val } = gemOverrideBucketAdds(g.percent ? { flat: {}, pct: { [g.stat]: g.value } } : { flat: { [g.stat]: g.value }, pct: {} });
    for (let i = 0; i < idx.length; i++) {
      if (!(val[i]! > 0)) continue;
      const list = gemValues.get(idx[i]!);
      if (list) list.push(val[i]!); else gemValues.set(idx[i]!, [val[i]!]);
    }
  }
  for (const [i, list] of gemValues) {
    list.sort((a, b) => b - a);
    for (let k = 0; k < Math.min(gemSlots, list.length); k++) overridden[i]! += list[k]!;
  }
  maxInto(socketed, overridden);
  addInto(total, socketed);

  // Armor sets: per set, one breakthrough per set level and armor slot.
  if (sets) {
    const ARMOR = ["helmet", "armor", "gloves", "boots"] as const;
    const reps = new Map<string, Array<Map<number, number>>>();
    ARMOR.forEach((slot, si) => {
      for (const p of pools[slot]) {
        const def = p.armorSetId ? sets[p.armorSetId] : undefined;
        if (!def) continue;
        let bySlot = reps.get(p.armorSetId!);
        if (!bySlot) { bySlot = ARMOR.map(() => new Map<number, number>()); reps.set(p.armorSetId!, bySlot); }
        const lv = pieceSetLevel(def, p.breakthrough);
        if (!bySlot[si]!.has(lv)) bySlot[si]!.set(lv, p.breakthrough);
      }
    });
    const bonusOf = (setId: string, bts: number[]): Float64Array => {
      const worn = bts.map((breakthrough) => ({ armorSetId: setId, breakthrough }) as GearPiece);
      return arrOf(setBonusBucketAdds(computeSetBonuses(worn, sets)));
    };
    const best4 = new Float64Array(L);
    const twoPc: Float64Array[] = [];
    for (const [setId, bySlot] of reps) {
      const slotBts = bySlot.map((m) => [...m.values()]).filter((b) => b.length > 0);
      if (slotBts.length < 2) continue;
      const b2 = new Float64Array(L);
      for (let i = 0; i < slotBts.length; i++) {
        for (let j = i + 1; j < slotBts.length; j++) {
          for (const x of slotBts[i]!) for (const y of slotBts[j]!) maxInto(b2, bonusOf(setId, [x, y]));
        }
      }
      twoPc.push(b2);
      if (slotBts.length === 4) {
        for (const a of slotBts[0]!) for (const b of slotBts[1]!) for (const c of slotBts[2]!) for (const d of slotBts[3]!) {
          maxInto(best4, bonusOf(setId, [a, b, c, d]));
        }
      }
    }
    // Two 2-pc of distinct sets: the two largest per entry.
    const setPart = best4;
    for (let i = 0; i < L; i++) {
      let top1 = 0, top2 = 0;
      for (const b2 of twoPc) {
        const v = b2[i]!;
        if (v > top1) { top2 = top1; top1 = v; } else if (v > top2) top2 = v;
      }
      if (top1 + top2 > setPart[i]!) setPart[i] = top1 + top2;
    }
    addInto(total, setPart);
  }

  if (teamBuffs.length > 0) addInto(total, arrOf(teamBuffBucketAdds(teamBuffs, null)));
  return finalStatsFromBucketArray(baseline, scaling, total);
}

/** Water-fill per-slot keep-counts so the product stays within `budget`. Process
 *  slots smallest-first: each gets a fair share `floor(remaining^(1/slotsLeft))`,
 *  and a slot smaller than its share is kept whole — its unused budget flows to
 *  the remaining (larger) slots. Guarantees `∏ keep ≤ budget` (each step divides
 *  the running budget by the count it just committed) while never trimming a
 *  slot that already fits. Returns counts aligned to the input order. */
export function allocateComboBudget(counts: number[], budget: number): number[] {
  const order = counts.map((c, i) => ({ c, i })).sort((a, b) => a.c - b.c);
  const keep = new Array<number>(counts.length).fill(0);
  let remaining = Math.max(1, budget);
  let slotsLeft = counts.length;
  for (const { c, i } of order) {
    // The root of a perfect power can come out just under it (1000 ** (1/3)).
    const root = Math.floor(remaining ** (1 / slotsLeft));
    const fair = Math.max(1, (root + 1) ** slotsLeft <= remaining ? root + 1 : root);
    const k = Math.max(1, Math.min(c, fair));
    keep[i] = k;
    remaining = Math.max(1, Math.floor(remaining / k));
    slotsLeft--;
  }
  return keep;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Phase 3 — CP-mode dominance prune
 * CP is monotone non-decreasing in every FinalStat, and every FinalStat is
 * monotone non-decreasing in each gear bucket entry (`composeMultStat` and the
 * additive stats only ever ADD the gear contribution; SPD's buff rate,
 * `applySpdRate`, truncates total × (1000 + rate‰) / 1000, non-decreasing in
 * the rate (`spdRate`, total ≥ 0) and in the total as long as the rate stays
 * above −100 %: the hero's rate is ≥ 0 and the only negative gear rate is one
 * weapon's −30 % (Phantasm Necrosis), so the sum stays > −1000‰). So if
 * piece X's stat contribution is ≥ piece Y's on every CP-relevant bucket axis
 * (and > on one), then for ANY fixed choice of the other slots
 * `CP(build with X) ≥ CP(build with Y)` — Y can never produce a higher-CP
 * build than X. Drop the dominated pieces before the cartesian
 * (multiplicative combo-count cut, exact at the top of the CP ranking; only
 * weakly-worse near-duplicates leave the tail).
 * ───────────────────────────────────────────────────────────────────────── */

/** The bucket axes `finalStatsFromBuckets` actually reads — i.e. the only
 *  contributions that move a FinalStat (and thus CP). Dominance compares these
 *  ONLY: a difference on any other key can't change CP, so ignoring it both
 *  prevents dropping a CP-equal piece over an irrelevant stat and tightens the
 *  prune. `pct` and `buffPct` read the same rate keys, `flat` and `buffFlat`
 *  the same flat keys. */
const CP_FLAT_KEYS = ["atk", "def", "hp", "spd", "eff", "effRes", "dmgUp", "dmgReduce", "pen", "critDmgReduce"] as const;
const CP_RATE_KEYS = ["atkPct", "defPct", "hpPct", "spd", "spdRate", "critRate", "critDmg", "eff", "effRes", "dmgUp", "dmgReduce", "pen", "critDmgReduce"] as const;

/** Does X's contribution dominate Y's — ≥ on every CP-relevant axis and > on at
 *  least one? Missing keys count as 0. A strict edge on a CP-relevant axis means
 *  `CP_X ≥ CP_Y` (≥, not >, because CP floors — a tie on rounding still leaves Y
 *  weakly worse, never better, so it's safely droppable). Pieces equal on every
 *  relevant axis are NOT dominated (strict stays false) → both kept. */
function bucketDominatesStrict(x: GearBuckets, y: GearBuckets): boolean {
  let strict = false;
  for (const k of CP_FLAT_KEYS) {
    const xv = x.flat[k] ?? 0, yv = y.flat[k] ?? 0;
    if (xv < yv) return false;
    if (xv > yv) strict = true;
  }
  for (const k of CP_RATE_KEYS) {
    const xv = x.pct[k] ?? 0, yv = y.pct[k] ?? 0;
    if (xv < yv) return false;
    if (xv > yv) strict = true;
  }
  for (const k of CP_RATE_KEYS) {
    const xv = x.buffPct[k] ?? 0, yv = y.buffPct[k] ?? 0;
    if (xv < yv) return false;
    if (xv > yv) strict = true;
  }
  for (const k of CP_FLAT_KEYS) {
    const xv = x.buffFlat[k] ?? 0, yv = y.buffFlat[k] ?? 0;
    if (xv < yv) return false;
    if (xv > yv) strict = true;
  }
  return strict;
}

/** Dominance group of an armor piece for `pruneDominatedForCp`: its set AND its
 *  level in that set (`pieceSetLevel`). A BT3 and a BT4 of the same set read
 *  different set rows, so the BT3 must never eliminate the BT4 on raw stats. */
export function armorSetKeyOf(g: GearPiece, sets: GameData["sets"] | null | undefined): string {
  if (!g.armorSetId) return "—";
  return `${g.armorSetId}|${pieceSetLevel(sets?.[g.armorSetId], g.breakthrough)}`;
}

/** Drop pieces strictly dominated (per `bucketDominatesStrict`) by another in
 *  the SAME group of the slot. `groupKeyOf` partitions so incomparable pieces
 *  are never pitted: armor by `armorSetId` + set level (`armorSetKeyOf`: set
 *  bonus + feasibility differ across sets and levels), weapon/accessory by effect id (CP ignores effects, but a
 *  distinct effect is a distinct build the user may want, so we never elide the
 *  last piece of an effect). Pieces carry whatever stats the active reforge mode
 *  left them with (captured in "disable", ceiling-projected otherwise) — the
 *  caller prunes the post-projection pool, so the compared vector is exactly the
 *  one the solver composes. O(n²) per group — groups are small. Pure; exported
 *  for tests. */
export function pruneDominatedForCp(pieces: GearPiece[], groupKeyOf: (p: GearPiece) => string): GearPiece[] {
  if (pieces.length < 2) return pieces;
  const buckets = pieces.map((p) => aggregatePrefixBuckets([p]));
  const groups = new Map<string, number[]>();
  for (let i = 0; i < pieces.length; i++) {
    const k = groupKeyOf(pieces[i]!);
    const arr = groups.get(k);
    if (arr) arr.push(i); else groups.set(k, [i]);
  }
  const dropped = new Set<number>();
  for (const idxs of groups.values()) {
    for (const yi of idxs) {
      if (dropped.has(yi)) continue;
      for (const xi of idxs) {
        if (xi === yi || dropped.has(xi)) continue;
        // A dropped xi is itself dominated by a surviving piece that
        // (transitively) also dominates yi, so skipping it loses no kill.
        if (bucketDominatesStrict(buckets[xi]!, buckets[yi]!)) { dropped.add(yi); break; }
      }
    }
  }
  if (dropped.size === 0) return pieces;
  return pieces.filter((_, i) => !dropped.has(i));
}
