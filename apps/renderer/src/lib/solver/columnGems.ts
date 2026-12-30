/**
 * Gems for a rating column. A solve allocates the gems by priority, so the
 * best build of a column (Dmg, EHP…) could still gain by its gems alone: a Min
 * on HP, which puts HP gems in, then showed more EHP than the solve without it
 * (sevih, 20/12). Once a search is done, its best builds of the column the
 * hero is judged on (`SolveRequest.column`) get their gems swapped one by one,
 * each time the swap that raises the column the most, as long as the build
 * stays within the filters.
 *
 * The gems on offer are the solve's (`scoredGems`): never one the priority
 * rejects (negative weight), nor a stat it leaves out under a Max. Nor DMG RED
 * when the priority leaves it out: the EHP ratings read it on normal hits only,
 * where it weighs the most (nine such gems took Anarky from 190 000 to 500 000
 * EHP), far less on a crit.
 */
import type { GearPiece } from "@gear-solver/core";
import {
  applyBucketAdds, BUCKET_ARRAY_LENGTH, computeSetBonuses, finalStatsFromBucketArray, gemOverrideBucketAdds, lostHpBucketAdds,
  lostHpSetBuffs, pieceBucketAdds, setBonusBucketAdds, SIMULATED_HP_FRACTION, teamBuffBucketAdds, type FinalStats,
} from "../composeBuild.js";
import { calcBattlePower } from "./cp.js";
import { pickOrder, type ScoredGem } from "./gems.js";
import { computeCheapRatings, computeScore } from "./ratings.js";
import type { SolveContext } from "./engine.js";
import type { ColumnRef, SolveBuild } from "./types.js";

/** Smallest relative gain worth a swap. */
const MIN_GAIN = 1e-6;

/** The pieces of `build` as the solve counted them (projected), its Talisman
 *  last; null when one isn't in the solve's pools. */
function piecesOf(ctx: SolveContext, build: SolveBuild): GearPiece[] | null {
  const uids = build.pieceUids;
  const slots = ["weapon", "helmet", "armor", "gloves", "boots", "accessory"] as const;
  const out = [...slots.map((s, i) => ctx.pools[s].find((p) => p.uid === uids[i])), ctx.pools.ooparts.find((p) => p.uid === uids[uids.length - 1])];
  return out.every((p) => p != null) ? out : null;
}

/** `build` with the gems that raise `column` the most and `accepts` still
 *  passing, or null when no swap does. */
export function withColumnGems(
  ctx: SolveContext, build: SolveBuild, column: ColumnRef["column"], accepts: (b: SolveBuild) => boolean,
): SolveBuild | null {
  const { req, ee, chaos, baseline, scaling } = ctx;
  const ids = [...build.gemAllocation.talisman, ...build.gemAllocation.ee];
  // No allocation: the build keeps the gems socketed on its pieces.
  if (!ids.some((id) => id)) return null;
  const scored = ctx.keptGems?.get(build.pieceUids[build.pieceUids.length - 1] ?? "")?.scored ?? ctx.scoredGems;
  const gems = pickOrder(scored).filter((g) => g.stat !== "dmgReduce" || g.score > 0);
  const gemOf = new Map<number, ScoredGem>(scored.map((g) => [g.id, g]));
  const left = new Map<number, number>();
  for (const g of gems) left.set(g.id, (left.get(g.id) ?? 0) + 1);
  for (const id of ids) if (id) left.set(id, (left.get(id) ?? 0) - 1);
  const pieces = piecesOf(ctx, build);
  if (!pieces) return null;

  // The solver's own additions, in its order (`fillOwn`, `fillCombo`): the
  // same sheet bit for bit.
  const talisman = pieces[6]!;
  const armor = pieces.slice(1, 5);
  const sets = req.game.sets ?? null;
  const base = new Float64Array(BUCKET_ARRAY_LENGTH);
  for (const p of pieces.slice(0, 6)) applyBucketAdds(base, pieceBucketAdds(p, false));
  applyBucketAdds(base, pieceBucketAdds(talisman, true));
  if (ee) applyBucketAdds(base, pieceBucketAdds(ee, true));
  for (const p of chaos) applyBucketAdds(base, pieceBucketAdds(p, false));
  const setAdds = setBonusBucketAdds(computeSetBonuses(armor, sets));
  const teamAdds = req.teamTalismanBuffs?.length ? teamBuffBucketAdds(req.teamTalismanBuffs, talisman) : null;
  const halfHpAdds = lostHpSetBuffs(armor, sets, SIMULATED_HP_FRACTION).length > 0 ? lostHpBucketAdds(armor, sets, SIMULATED_HP_FRACTION) : null;
  const buckets = new Float64Array(BUCKET_ARRAY_LENGTH);
  const sheet = (of: readonly number[], team: boolean, half = false): FinalStats => {
    const delta = { flat: {} as Record<string, number>, pct: {} as Record<string, number> };
    for (const id of of) {
      const g = gemOf.get(id);
      if (!g) continue;
      const bucket = g.percent ? delta.pct : delta.flat;
      bucket[g.stat] = (bucket[g.stat] ?? 0) + g.value;
    }
    buckets.set(base);
    applyBucketAdds(buckets, gemOverrideBucketAdds(delta));
    applyBucketAdds(buckets, setAdds);
    if (team && teamAdds) applyBucketAdds(buckets, teamAdds);
    if (half && halfHpAdds) applyBucketAdds(buckets, halfHpAdds);
    return finalStatsFromBucketArray(baseline, scaling, buckets);
  };
  const built = (of: readonly number[]): SolveBuild => {
    const finalStats = sheet(of, true);
    const n = build.gemAllocation.talisman.length;
    return {
      ...build, finalStats,
      ratings: computeCheapRatings(finalStats, ctx.dmgStat, ctx.dmgSec, ctx.noCrit, ctx.skillFactor, ctx.turnFactor, ctx.target, ctx.launch),
      score: computeScore(finalStats, req.filters.priority),
      gemAllocation: { talisman: of.slice(0, n), ee: of.slice(n) },
    };
  };

  let best = built(ids);
  const start = best.ratings[column];
  for (;;) {
    // The strongest gem left of each stat: a weaker one of it never does better.
    const offer = new Map<string, number>();
    for (const g of gems) {
      if ((left.get(g.id) ?? 0) <= 0) continue;
      const key = `${g.stat}|${g.percent}`;
      const had = offer.get(key);
      if (had == null || gemOf.get(had)!.value < g.value) offer.set(key, g.id);
    }
    let next: SolveBuild | null = null;
    let swap: { out: number; in: number } | null = null;
    const tried = new Set<number>();
    ids.forEach((out, i) => {
      if (tried.has(out)) return;
      tried.add(out);
      for (const id of offer.values()) {
        if (id === out) continue;
        const b = built(ids.map((x, k) => (k === i ? id : x)));
        if (b.ratings[column] > (next ?? best).ratings[column] * (1 + MIN_GAIN) && accepts(b)) { next = b; swap = { out: i, in: id }; }
      }
    });
    if (!next || !swap) break;
    const { out, in: id } = swap as { out: number; in: number };
    if (ids[out]) left.set(ids[out]!, (left.get(ids[out]!) ?? 0) + 1);
    left.set(id, left.get(id)! - 1);
    ids[out] = id;
    best = next;
  }
  if (!(best.ratings[column] > start * (1 + MIN_GAIN))) return null;

  const { halfHp: _, ...rest } = best;
  const fs = best.finalStats;
  const at50 = halfHpAdds ? sheet(ids, true, true) : fs;
  const halfHp = Object.fromEntries((["atk", "def", "spd"] as const).filter((k) => at50[k] !== fs[k]).map((k) => [k, at50[k]]));
  return {
    ...rest, gemsFor: column,
    cp: calcBattlePower({ stats: teamAdds ? sheet(ids, false) : fs, ...ctx.starMeta, skills: ctx.skills, ee, ooparts: talisman }),
    ...(Object.keys(halfHp).length > 0 ? { halfHp } : {}),
  };
}
