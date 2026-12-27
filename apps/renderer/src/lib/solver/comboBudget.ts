/**
 * The combo budget: cuts every slot's pool so the cartesian stays walkable at
 * the Top % asked for, without losing the pieces a set, a Min or the worn
 * build needs. The rankings and the keep-counts are `poolPrune.ts`'s.
 */
import type { Launch } from "../launchBonus.js";
import type { GameRules, GearPiece } from "@gear-solver/core";
import { resolveStat } from "@gear-solver/core";
import { computeFinalStats, computeFinalStatsInTeam, overTeamMains, type FinalStatsBaseline, type ScalingMap } from "../composeBuild.js";
import type { DamageTarget } from "./target.js";
import { makeCpEvaluator } from "./cp.js";
import { cpRankings } from "./cpRanking.js";
import { debug, debugEnabled } from "../log.js";
import { buildGemPool, gemDeltaOf, gemSlotsOf } from "./gems.js";
import { computeCheapRatings } from "./ratings.js";
import type { DmgRate } from "../dmgRate.js";
import { steeringPriority, type SolveRequest } from "./types.js";
import { planSetIds } from "./setPlans.js";
import { hasPriority } from "../heroPriority/weights.js";
import { priorityScoreOf, magnitudeScoreOf, keepTopUnion, type GemRoll, sheetUpperBound, allocateComboBudget, COMBO_BUDGET, togetherScorer } from "./poolPrune.js";
import type { PrecomputedSolveContext } from "./engine.js";

type Slot = (typeof SLOTS)[number];
const SLOTS = ["weapon", "helmet", "armor", "gloves", "boots", "accessory", "ooparts"] as const;

/** The solve as `precomputeContext` has it when the pools are filled and projected. */
export interface BudgetInput {
  /** Cut in place. */
  pools: Record<Slot, GearPiece[]>;
  /** Slots with their one piece (keep-current, left empty): never cut. */
  lockedSlots: ReadonlySet<string>;
  emptySlots: ReadonlySet<string>;
  /** The whole inventory, for the worn pieces. */
  gear: readonly GearPiece[];
  /** Pieces kept whatever their rank (`SolveRequest.pinPieceUids`). */
  rowPins: ReadonlySet<string>;
  composed: { noGearStats: FinalStatsBaseline; scaling: ScalingMap };
  ee: GearPiece | null;
  chaos: readonly GearPiece[];
  gemPool: ReturnType<typeof buildGemPool>;
  rules: GameRules;
  target: DamageTarget | null;
  launch: Launch | undefined;
  dmgStat: "atk" | "def" | "hp";
  dmgSec: readonly DmgRate[] | undefined;
  noCrit: boolean;
  starMeta: PrecomputedSolveContext["starMeta"];
  skills: PrecomputedSolveContext["skills"];
}

/** What the cut did; the two `debug` fields only with `gs.debug.solver`. */
export type BudgetResult = Required<Pick<PrecomputedSolveContext, "pruned" | "debugKeeps" | "debugRequiredSets">>;

/**
 * Combo-budget per-slot prune (bounds ∏ poolSizes — see below). Needs a
 * ranking signal per slot:
 *   - SOLVE with a substat priority   → rank by it;
 *   - SOLVE CP                        → rank by a CP-weighted proxy;
 *   - else SOLVE (Score) w/o priority → rank by raw roll magnitude (no
 *     objective, but the product still has to be bounded).
 *
 * Required-set protection: pieces belonging to a `req-2pc` / `req-4pc`
 * set are never elided by the prune, regardless of score. Without this
 * guard, a low-scoring set member could be dropped and `checkSetsFeasible`
 * would silently return 0 results (the user sees "no builds" without a clue
 * why). Protected pieces survive on top of the budget slice.
 */
export function pruneToBudget(req: SolveRequest, {
  pools, lockedSlots, emptySlots, gear, rowPins, composed, ee, chaos, gemPool, rules, target, launch, dmgStat, dmgSec, noCrit, starMeta, skills,
}: BudgetInput): BudgetResult {
  const { game, filters, heroUid } = req;
  const priority = steeringPriority(req.mode, filters.priority);
  let debugKeeps: number[] | null = null;
  let debugRequiredSets: string[] | null = null;
  const requiredSetIds = planSetIds(filters.setPlans);
  if (debugEnabled("solver")) debugRequiredSets = Array.from(requiredSetIds);
  // Absolute combo budget — a per-slot PERCENTAGE never bounds the PRODUCT. 30%
  // of seven ~40-50-piece pools is still ~7e8 combos (measured on a real
  // account: 703M / 142s in Score mode with a priority set). `allocateComboBudget`
  // water-fills per-slot keep-counts so ∏ keep ≤ budget (small slots kept whole,
  // the surplus flowing to the big armor slots); the Top% slider scales the
  // budget (normalized so 30 → 8M; the UI default is 60 → ~16M — field
  // feedback showed 30's slice regularly missing the true best build; 100
  // already short-circuited to exhaustive above). Applies to BOTH objectives
  // — only the per-slot RANKING differs. Set
  // members are preserved by `keepTopN` regardless of rank, else a low-ranked
  // required-set piece could drop and `checkSetsFeasible` would silently return
  // 0 builds.
  const capSlots = SLOTS.filter((s) => !lockedSlots.has(s));
  const budget = COMBO_BUDGET * (filters.topPct / 30);
  const keeps = allocateComboBudget(capSlots.map((s) => pools[s].length), budget);
  if (debugEnabled("solver")) debugKeeps = keeps;
  // Hard MIN-stat constraints need per-slot floor retention on TOP of the
  // objective ranking (see `keepTopUnion`) — else the prune drops the pieces a
  // floor needs and the solve returns nothing though a feasible build exists.
  // One floor scorer per min-constrained stat, ranking pieces by that stat's
  // own roll magnitude (`priorityScoreOf` with a single unit weight bridges the
  // roll keys → the FinalStats/priority key). Only MIN bounds matter: a MAX
  // bound is honored by the in-loop filter, and dropping over-cap pieces early
  // is harmless. Applies to every objective branch below.
  //
  // A floor scorer takes its share of the slot's budget off the objective, so
  // it is engaged only for a Min the objective's own slice can't reach: the
  // sheet's upper bound over that slice (`sheetUpperBound`) under the Min.
  // Engaged for a Min the objective's builds already meet, it halved their
  // slice and its strongest pieces overshot a Max on the same stat — Max SPD
  // 164 alone gave builds at 162, Min 162 + Max 164 none. A Min the slice
  // reaches therefore leaves the pools as without it.
  // A Talisman main the team already gives brings only what it has over it.
  const teamBuffs = req.teamTalismanBuffs ?? [];
  const inTeam = (scoreOf: (p: GearPiece) => number) => (teamBuffs.length === 0 ? scoreOf
    : (p: GearPiece) => scoreOf(p.slot === "ooparts" ? overTeamMains(p, teamBuffs) : p));
  const minBounds = Object.entries(filters.statFilters)
    .filter(([, b]) => b?.min != null)
    .map(([k, b]) => ({ key: k, min: b!.min!, score: inTeam(priorityScoreOf({ [k]: 1 })) }));
  // SOLVE CP pins the currently-equipped piece of each slot so the current
  // build is always reachable → the solver can never return a lower CP than
  // the hero already has, even when the piece doesn't rank in the budget's
  // top-K. Its second search pins its own reference (`cpRef`) instead: the
  // first one already had the worn gear.
  const refUids = req.cpRef && new Set(req.cpRef.pieceUids);
  const equipped = req.mode === "cp" ? gear.filter((g) => (refUids ? refUids.has(g.uid) : g.equippedBy === heroUid)) : [];
  // Plus, in any mode, the pieces of the result row a cell's "Min ≥ / Max ≤"
  // was set from (`pinPieceUids`, that gesture's solve only): its bound
  // re-splits the budget (a Min halves the objective's slice for its floor
  // scorer), which could cut a piece of the row it was read on.
  const pinOf = (slot: string): Set<string> | undefined => {
    const cur = equipped.find((g) => g.slot === slot);
    if (!cur && rowPins.size === 0) return undefined;
    const pins = new Set(rowPins);
    if (cur) pins.add(cur.uid);
    return pins;
  };
  // The objective's ranking of each slot of `capSlots`.
  let objectives: Array<(p: GearPiece) => number>;
  if (req.columnRef) {
    // Second search of a SOLVE: what the piece brings to the rating column,
    // in the best build known for it (sets, crit cap and gems included).
    const { column, pieceUids, gemAllocation } = req.columnRef;
    const refUids = new Set(pieceUids);
    const gemIds = gemAllocation ? [...gemAllocation.talisman, ...gemAllocation.ee].filter((id) => id) : [];
    const refGems = gemIds.length > 0 ? gemDeltaOf(gemIds, game) : undefined;
    const refOf = (slot: (typeof SLOTS)[number]) => pools[slot].find((g) => refUids.has(g.uid)) ?? gear.find((g) => g.slot === slot && refUids.has(g.uid));
    const refPieces = SLOTS.map((slot) => ({ slot, piece: refOf(slot) }));
    const fixed = [...(ee ? [ee] : []), ...chaos];
    objectives = capSlots.map((slot) => {
      const others = [...refPieces.flatMap((r) => (r.slot !== slot && r.piece ? [r.piece] : [])), ...fixed];
      // Memoized: a slot is ranked again once a floor scorer is engaged.
      const memo = new Map<GearPiece, number>();
      return (p: GearPiece): number => {
        let v = memo.get(p);
        if (v === undefined) {
          const fs = computeFinalStatsInTeam(composed.noGearStats, composed.scaling, others.concat(p), game, teamBuffs, refGems);
          v = computeCheapRatings(fs, dmgStat, dmgSec, noCrit, 1, 1, target, launch)[column];
          memo.set(p, v);
        }
        return v;
      };
    });
  } else if (hasPriority(priority)) {
    // Explicit substat priority (SOLVE) — rank each slot by the
    // per-roll priority score. The build score is largely additive over
    // per-piece scores, so the highest-scoring pieces per slot make the best
    // builds; the budget just drops the long tail of weak combos.
    const scoreOf = inTeam(priorityScoreOf(priority));
    objectives = capSlots.map(() => scoreOf);
  } else if (req.mode === "cp") {
    // CP-weighted auto-prune — makes "max CP" tractable without a hand-tuned
    // priority (the default-Top% case the user actually hits): each piece is
    // worth the CP of the best outfit it can be part of, its set formed
    // (`cpRanking.ts`). The Talisman is ranked too: with the same slots every
    // one gets the same gems, so they differ almost only by their main. The EE
    // and the Chaos pieces are the solve's.
    const cpEval = makeCpEvaluator({
      showUIStar: starMeta.showUIStar, starPlus: starMeta.starPlus, skills, ee, fused: starMeta.fused,
    });
    const fixed = [...(ee ? [ee] : []), ...chaos];
    // A slot kept as it is (or left empty) has its one piece, the others start from what is worn.
    const worn = Object.fromEntries(SLOTS.flatMap((slot) => {
      const p = lockedSlots.has(slot) || emptySlots.has(slot) ? pools[slot][0] : equipped.find((g) => g.slot === slot);
      return p ? [[slot, p]] : [];
    }));
    // An outfit past a Max can't be shown: worth less the further it goes.
    const maxBounds = Object.entries(filters.statFilters).flatMap(([key, b]) => (b?.max != null ? [{ key, max: b.max }] : []));
    objectives = cpRankings(capSlots, pools, worn, (o) => {
      const fs = computeFinalStats(composed.noGearStats, composed.scaling, [...Object.values(o).filter((p) => p !== undefined), ...fixed], game);
      const sheet = fs as unknown as Record<string, number>;
      return maxBounds.reduce((cp, { key, max }) => (sheet[key]! > max ? cp * Math.max(0, max / sheet[key]!) : cp), cpEval(fs, o.ooparts ?? null));
    });
  } else {
    // SOLVE (Score) with NO priority — the score is uniformly 0, so there's no
    // objective to rank by. We still must bound the product (leaving the pools
    // full is the 7e8-combo cartesian that hangs), so keep the budget's share
    // of the fullest-rolled pieces per slot (`magnitudeScoreOf`). Results are
    // inherently arbitrary here (no priority = no objective); this only keeps
    // the solve from hanging.
    objectives = capSlots.map(() => magnitudeScoreOf);
  }
  const pruneWith = (floors: typeof minBounds, together = false): GearPiece[][] =>
    capSlots.map((slot, i) => keepTopUnion(pools[slot], objectives[i]!, [
      ...floors.map((f) => f.score), ...(together ? [togetherScorer(floors, pools[slot])] : []),
    ], keeps[i]!, requiredSetIds, pinOf(slot)));
  // Objective alone first; then, while a Min not yet engaged is out of reach
  // of the slices kept so far, its floor scorer joins (each one engaged
  // shrinks the objective's slice, so the others are checked again).
  // Each Min checked alone may be in reach while no build of the slices meets
  // them together: the search found nothing (`minRescue`) keeps the best
  // pieces of every Min, and the ones best at all of them at once.
  let kept = req.minRescue ? pruneWith(minBounds, minBounds.length > 1) : pruneWith([]);
  if (minBounds.length > 0 && !req.minRescue) {
    const gems: GemRoll[] = [];
    for (const [id, count] of gemPool) {
      const r = resolveStat(id, 1, game.options);
      if (r) for (let k = 0; k < count; k++) gems.push({ stat: r.stat, value: r.value, percent: r.percent });
    }
    const talismanRule = rules.gemSlots.ooparts;
    const gemSlots = talismanRule.base + talismanRule.unlocks.reduce((n, u) => n + u.slots, 0) + gemSlotsOf(ee, rules);
    const engaged = new Set<(typeof minBounds)[number]>();
    for (;;) {
      const slices = { ...pools };
      capSlots.forEach((slot, i) => { slices[slot] = kept[i]!; });
      const bound = sheetUpperBound(
        composed.noGearStats, composed.scaling, slices, ee, game.sets ?? null, gems, gemSlots, req.teamTalismanBuffs ?? [],
        chaos,
      ) as unknown as Record<string, number>;
      // A key the sheet doesn't carry has no bound: its floor scorer stays.
      const short = minBounds.filter((m) => !engaged.has(m) && !(bound[m.key]! >= m.min));
      if (short.length === 0) break;
      for (const m of short) engaged.add(m);
      kept = pruneWith(minBounds.filter((m) => engaged.has(m)));
    }
    if (debugEnabled("solver")) debug("solver", "min-floor-scorers", { engaged: minBounds.filter((m) => engaged.has(m)).map((m) => m.key) });
  }
  const pruned = capSlots.some((slot, i) => kept[i]!.length < pools[slot].length);
  capSlots.forEach((slot, i) => { pools[slot] = kept[i]!; });
  return { pruned, debugKeeps, debugRequiredSets };
}
