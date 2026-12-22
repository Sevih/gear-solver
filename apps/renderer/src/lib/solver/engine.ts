/**
 * Solver engine — pure compute pipeline for one worker's chunk.
 *
 *   prepareContext(req)      → builds per-slot filtered pools, hero baseline
 *                              + scaling, scored gem pool. Done once per solve.
 *   solveChunk(ctx, idx, N,  → enumerates the partitioned cartesian, prunes
 *              onPerm, opts)   on set + effect constraints, calls evalCombo
 *                              for survivors, returns top-K heap + counters.
 *   finalizeBuilds(ctx, builds, mode) → in SOLVE mode, lazily computes CP for
 *                                       the top-N (SOLVE CP already has it).
 *
 * Worker-free — exported functions are pure (no `self.postMessage`, no
 * React). The worker thin-wraps these and translates progress callbacks
 * into postMessage events.
 */
import { launchOf, launchBuffsOf, type Launch } from "../launchBonus.js";
import type { GameData, GearPiece, ReforgeCeiling, RolledStat } from "@gear-solver/core";
import { composeCharStats, personalGiftOf, DEFAULT_RULES, effectiveCharacter, expToLevel, gameRulesOf, isChaosSlot, pieceSetLevel, projectMainToCeiling, resolveStat, type GameRules } from "@gear-solver/core";
import {
  aggregatePrefixBuckets,
  applyBucketAdds,
  BUCKET_ARRAY_LENGTH,
  computeFinalStats,
  computeFinalStatsPlusRoll,
  computeSetBonuses,
  critRateUncappedOf,
  finalStatsFromBucketArray,
  gemOverrideBucketAdds,
  lostHpBucketAdds,
  lostHpSetBuffs,
  SIMULATED_HP_FRACTION,
  PERCENT_STATS,
  pieceBucketAdds,
  rollGainOnSheet,
  setBonusBucketAdds,
  teamBuffBucketAdds,
  type BucketAdds,
  type FinalStats,
  type FinalStatsBaseline,
  type GearBuckets,
  type GemOverride,
  type ScalingMap,
  type TeamBuff,
} from "../composeBuild.js";
import { SINGULARITY_MODE, ratedDef, heroFightOf, inFight, resolveTarget, withTargetCounted, type DamageTarget } from "./target.js";
import { availableChaos, ownerGate, pickChaos } from "../chaos/chaosPick.js";
import { alternativesOfBuild, collapseEquivalents } from "./equivalents.js";
import { calcBattlePower, makeCpEvaluator } from "./cp.js";
import { cpRankings } from "./cpRanking.js";
import { debug, debugEnabled } from "../log.js";
import { isLowerPriority } from "../storage/heroPriority.js";
import { gradeAtLeast, passiveGroupOf, passiveOfGearPiece, requiredFamiliesOf, withRequestedPassiveCounted } from "../singularityPassives.js";
import { presetBlockedUids } from "../presets/presetHolds.js";
import { allocateGems, allocateGemsByCp, allocateGemsCapped, allocateGemsReachingCap, allocateGemsServingMins, buildGemPool, CRC_OVERSHOOT_CEIL, gemDeltaEquals, gemDeltaOf, gemRemoveCost, gemSlotsOf, isCritGem, placeGems, scoreGemPool, type GemAllocation, type GemMinNeed, type ScoredGem } from "./gems.js";
import { computeCheapRatings, computeScore, ROLL_NORMS, STAT_TO_PRIORITY, type CheapRatings } from "./ratings.js";
import { isPctRollWithoutNorm } from "../statRegistry.js";
import { buildSig } from "./buildSlots.js";
import { withColumnGems } from "./columnGems.js";
import { dmgRatesOf, type DmgRate } from "../dmgRate.js";
import { dmgSkillFactor, turnSkillFactor } from "../dmgSkill.js";
import type { PoolSizes, SetPlan, SolveBuild, SolveMode, SolveRequest } from "./types.js";
import { allSetsComplete, armorSetWhitelist, planSetIds, setsFeasible } from "./setPlans.js";
import { gearPieceQualityTier, QUALITY_TIERS, type QualityTier } from "../quality.js";
import { applyRerollPotential } from "./reroll.js";
import { gemMemoLimitOf, ServedGemMemo } from "./servedGemMemo.js";
import { mainStatKeysOf } from "./builderFilters.js";
import { spreadFamilyPicks, talismanFamilies } from "./talismanFamily.js";
import { hasPriority } from "../heroPriority/weights.js";

/** Map engine GearSlot → design SlotId used by the BuilderScreen's
 *  mainPicks / effect chip maps. Only `ooparts` differs (UI calls it
 *  Talisman); the rest are 1:1. */
function engineToDesign(slot: string): string {
  return slot === "ooparts" ? "talisman" : slot;
}

/** Reforge-mode preview: how aggressively to project each pool piece toward
 *  an endgame ceiling before scoring. `disable` keeps pieces as captured; the
 *  others project main stats + substat reforge ticks toward a 6★ endgame, each
 *  piece stopping at its own ceiling (`pieceReforgePlan`):
 *   - `classic`    → +10, NOT ascended, 6 reforge ticks            (label "+10R6")
 *   - `ascended10` → +10, ascended for the reforges only, 9 ticks  (label "+10R9")
 *   - `ascended`   → +15 full Singularity, 9 ticks + passive       (label "+15R9")
 *  Ascending (50 chips) grants +3 reforges (R6→R9) and unlocks +10→+15 — nothing
 *  else. The Singularity passive (DMG± on weapon/acc vs armor) AND the +11→+15
 *  main-stat steps unlock ONLY at +15. So `ascended10` is `classic`'s exact
 *  ceiling (+10 main stat) with 3 extra reforges and NO passive — the
 *  cost-conscious endgame that skips the steep +10→+15 enhancement (chips at
 *  90/80/70/60/40%). Only `ascended` (+15) adds the steps + passive on top.
 *  A piece that can't ascend (under 6★, or a 6★ that isn't `unique`) stops at
 *  +10 with its own reforge count and no passive, whatever the mode. */
export type ReforgeMode = "disable" | "classic" | "ascended10" | "ascended";

type ReforgePlans = Record<Exclude<ReforgeMode, "disable">, { ceiling: ReforgeCeiling; budget: number }>;

const reforgePlansCache = new WeakMap<GameRules, ReforgePlans>();

/** Per-mode projection plan — the MODE's ceiling: the enhance ceiling fed to
 *  `projectMainToCeiling` (main-stat re-scale) and the reforge budget fed to
 *  `simulateReforges` (substat ticks), as a 6★ `unique` piece reaches them. A
 *  piece is projected to the min of this and its own ceiling
 *  (`pieceReforgePlan`). `ceiling.ascended` is a MAIN-STAT formula flag (use the
 *  Singularity main-stat path) AND gates the passive — so `ascended10` keeps
 *  `ascended: false` (its +10 main stat is unchanged by ascending; only the
 *  reforge budget grows). The budgets come from the contract `enhance.json ›
 *  reforge` (fallback: DEFAULT_RULES): a 6★'s count, plus the ascended bonus in
 *  the modes that ascend. Memoized per rules object. */
function reforgePlansOf(rules: GameRules): ReforgePlans {
  const hit = reforgePlansCache.get(rules);
  if (hit) return hit;
  const six = rules.reforge.countByStar[6] ?? 6;
  const plans: ReforgePlans = {
    classic:    { ceiling: { enhanceLevel: 10, ascended: false, singularityLevel: 0 }, budget: six },
    ascended10: { ceiling: { enhanceLevel: 10, ascended: false, singularityLevel: 0 }, budget: six + rules.reforge.ascendedBonus },
    ascended:   { ceiling: { enhanceLevel: 15, ascended: true,  singularityLevel: 5 }, budget: six + rules.reforge.ascendedBonus },
  };
  reforgePlansCache.set(rules, plans);
  return plans;
}

/** Reforge mode the "Maxed only" toggle gates on, or null when nothing is
 *  gated (toggle off, or reforge mode "disable" = pieces in their current
 *  state whatever the level). Non-null → the solve admits only pieces ALREADY
 *  at their own ceiling in that mode or better (`meetsMaxedFloor`), taken
 *  as-is (no projection). Exported for tests. */
export function maxedFloorOf(onlyMaxed: boolean, mode: ReforgeMode): Exclude<ReforgeMode, "disable"> | null {
  return onlyMaxed && mode !== "disable" ? mode : null;
}

/** Does the piece meet the "Maxed only" investment floor of `mode`? The floor
 *  is the piece's own ceiling in that mode (`pieceReforgePlan`) — what the
 *  projection would bring it to: a 6★ `unique` needs the mode's state
 *  (+10R6 → ≥ +10 & ≥ 6 reforges · +10R9 → ≥ +10 & ≥ 9 · +15R9 → ≥ +15 & ≥ 9);
 *  a piece that can't ascend needs +10 and its own budget (its star under 6★,
 *  6 for a 6★), whatever the mode. A piece with no star (item absent from the
 *  contract) has no known ceiling (budget 0 in `pieceReforgePlan`): it keeps
 *  the mode's floor, an unknown piece is not "maxed" by default. Talisman is
 *  gated on enhance only (gems replace reforge there), and at most on its own
 *  ceiling: it has no Singularity, so it stops at `talismanMaxEnhance` (+10,
 *  the contract's `enhance.maxEnhanceLevel`) — a +15 floor would empty its pool
 *  and every +15R9 "Maxed only" solve would return 0 builds. EE never reaches
 *  the pool filter; it is gated on the mode's enhance only, for symmetry. Null
 *  mode = nothing gated. */
export function meetsMaxedFloor(
  g: GearPiece,
  slot: string,
  mode: Exclude<ReforgeMode, "disable"> | null,
  talismanMaxEnhance: number,
  rules: GameRules = DEFAULT_RULES,
): boolean {
  if (!mode) return true;
  const plans = reforgePlansOf(rules);
  const modeEnhance = plans[mode].ceiling.enhanceLevel;
  if (slot === "ooparts") return g.enhanceLevel >= Math.min(modeEnhance, talismanMaxEnhance);
  if (slot === "exclusive") return g.enhanceLevel >= modeEnhance;
  const floor = g.star == null ? plans[mode] : pieceReforgePlan(g, mode, rules);
  return g.enhanceLevel >= floor.ceiling.enhanceLevel && g.reforgeCount >= floor.budget;
}

/** Can the piece ascend (Singularity)? Only a 6★ `unique` one — the game's
 *  `CItem.IsSingularityActivate` gate. Ascension is what unlocks +11→+15, the
 *  +3 reforges and the Singularity passive. */
function canAscend(piece: GearPiece): boolean {
  return piece.star === 6 && piece.rarity === "unique";
}

/** The ceiling a piece is projected to in a reforge mode: the min of the mode
 *  (`reforgePlansOf`) and what the piece can reach. A piece that can't ascend
 *  stops at +10 (the `classic` ceiling: no ascension, no passive) whatever the
 *  mode; its reforge budget is the game's (`maxReforgesOf`: its star under 6★,
 *  6 for a 6★, 9 for a 6★ `unique` in a mode that ascends — +10R9, +15R9),
 *  capped by the mode's. `projectMainToCeiling` still never downgrades a piece
 *  already above the ceiling. */
export function pieceReforgePlan(
  piece: GearPiece,
  mode: Exclude<ReforgeMode, "disable">,
  rules: GameRules = DEFAULT_RULES,
): { ceiling: ReforgeCeiling; budget: number } {
  const plans = reforgePlansOf(rules);
  const plan = plans[mode];
  const ascends = canAscend(piece);
  return {
    ceiling: ascends ? plan.ceiling : plans.classic.ceiling,
    budget: Math.min(plan.budget, maxReforgesOf(piece, ascends && mode !== "classic", rules)),
  };
}

/** Project a single pool piece to its reforge-mode ceiling (`pieceReforgePlan`):
 *  main-stat re-scale (`projectMainToCeiling`) + substat reforge ticks
 *  (`simulateReforges`) up to the piece's budget in that mode. With `reroll`,
 *  the Transistone potential (`applyRerollPotential`: one line's base up to
 *  stage 4, or 3 beside a stage-4 line) goes first, so the reforge ticks then spread under the LV6 cap of
 *  the raised line. `disable` without `reroll`, and Talisman/EE, return the
 *  piece untouched. Shared by `precomputeContext` (pool scoring) and the
 *  Builder's bottom gear band (display), so the previewed card matches the
 *  scored stats. */
export function projectPieceForReforge(
  piece: GearPiece,
  game: GameData,
  mode: ReforgeMode,
  priority: Record<string, number>,
  /** No-priority tick weights (`reforgeTickWeights`) — see `simulateReforges`. */
  tickWeights?: ReforgeTickWeights,
  /** Apply the Transistone potential (`SolverOptions.rerollPotential`). */
  reroll = false,
): GearPiece {
  // No rolled subs to reforge: Talisman / EE, Chaos reactor / module.
  if (piece.slot === "ooparts" || piece.slot === "exclusive" || isChaosSlot(piece.slot)) return piece;
  const base = reroll ? applyRerollPotential(piece, game, { priority }) : piece;
  if (mode === "disable") return base;
  const rules = gameRulesOf(game);
  const plan = pieceReforgePlan(base, mode, rules);
  const projected = simulateReforges(projectMainToCeiling(base, game, plan.ceiling), priority, plan.budget, tickWeights, rules);
  // The unconditional Singularity passive (DMG+ on weapon/accessory, DMG- on the
  // four armor pieces) unlocks ONLY at +15 — not at ascension. So only the +15
  // plan carries `ceiling.ascended`; +10R9 (ascended for reforges) and +10R6
  // both go without it, and so does a piece that can't ascend.
  return plan.ceiling.ascended ? addProjectedSingularity(projected) : projected;
}

/** Best-grade unconditional Singularity passive granted at full ascension —
 *  the optimistic ceiling the ascended preview projects on a piece that can
 *  ascend (6★ `unique`). Weapon/accessory roll an unconditional
 *  DMG+ (`ST_DMG_BOOST`), the four armor pieces an unconditional DMG-
 *  (`ST_DMG_REDUCE_RATE`); these are the top values in `singularity-options.json`
 *  (DMG+ v=500 → 50%, DMG- v=250 → 25%, both stored ×10 → percent). A
 *  data-consistency test guards the numbers against table changes. */
const SINGULARITY_CEILING = { dmgUp: 50, dmgReduce: 25 } as const;
/** Slots whose unconditional Singularity passive is DMG+ (the rest get DMG-). */
const SINGULARITY_DMGUP_SLOTS = new Set(["weapon", "accessory"]);

/** Append the projected unconditional Singularity passive to an ascended-
 *  projected gear piece. No-op when the piece already carries a `singularity`
 *  main entry (an already-ascended piece keeps its REAL rolled value — we never
 *  overwrite a known roll with the ceiling). Talisman/EE never reach here
 *  (`projectPieceForReforge` returns them untouched). */
function addProjectedSingularity(piece: GearPiece): GearPiece {
  if (!piece.slot || piece.main.some((m) => m.source === "singularity")) return piece;
  const isDmgUp = SINGULARITY_DMGUP_SLOTS.has(piece.slot);
  const entry: RolledStat = {
    stat: isDmgUp ? "dmgUp" : "dmgReduce",
    value: isDmgUp ? SINGULARITY_CEILING.dmgUp : SINGULARITY_CEILING.dmgReduce,
    percent: true,
    fromBuff: true,
    source: "singularity",
    name: isDmgUp ? "DMG Increase to target" : "Reduced DMG Taken from targets",
    // Rich-text desc with the colored grade letter, verbatim from the top-grade
    // option in singularity-options.json (DMG+ id 300126 / DMG- id 310066, both
    // grade "S+") so the projected passive renders with the same colored grade
    // letter as a real rolled one (the piece card, `GearCard`, renders `desc`).
    desc: isDmgUp
      ? '<color=#ff00ff>S+</color> DMG dealt to targets increases by <color=#0D99DA>50%</color>'
      : '<color=#ff00ff>S+</color> DMG taken from targets decreases by <color=#0D99DA>25%</color>',
    combatOnly: false,
  };
  return { ...piece, main: [...piece.main, entry] };
}

/* ─────────────────────────────────────────────────────────────────────────
 * Phase 1+2 — prepareContext
 * Builds the precompute that's reused across every combo: hero baseline +
 * scaling, per-slot filtered pools (drop ineligible pieces), scored gem pool.
 * ───────────────────────────────────────────────────────────────────────── */

/** Everything `solveChunk` / `finalizeBuilds` need that doesn't depend on
 *  which chunk a worker is running. Computed once per solve (by the
 *  orchestrator on the main thread) and broadcast to every worker via
 *  `SolveRequest.precomputed`, so the same per-slot filter / reforge sim
 *  / gem-pool work isn't re-done N times across the worker pool.
 *
 *  Structured-clone safe: only plain objects, arrays, `Map`s and `Set`s. */
export interface PrecomputedSolveContext {
  baseline: FinalStatsBaseline;
  scaling: ScalingMap;
  /** Hero's own EE — solver doesn't enumerate EE pieces, just gem-fills this. */
  ee: GearPiece | null;
  /** The Chaos reactor / module of the solve, picked once
   *  (`lib/chaos/chaosPick.ts`) and in every build (not enumerated): their
   *  lines count on each sheet, as on the current one. Empty when none is
   *  available (or the game data has no Chaos table). */
  chaos: GearPiece[];
  /** Per-slot pre-filtered pools (after options + class + main + effect drops). */
  pools: {
    weapon: GearPiece[];
    helmet: GearPiece[];
    armor: GearPiece[];
    gloves: GearPiece[];
    boots: GearPiece[];
    accessory: GearPiece[];
    ooparts: GearPiece[];
  };
  poolSizes: PoolSizes;
  /** Top-K gems by priority×value — solver greedily slices from this list. */
  scoredGems: ScoredGem[];
  /** Pre-aggregated gem buckets per talismanSlots variant (4 or 5).
   *  `null` entry = no positive-scoring gems → solver falls back to the
   *  piece's own socketed subs (no override). Empty map = priority is
   *  uniformly zero, same fallback path. */
  gemDeltaByTalismanSlots: Map<number, GemOverride | null>;
  /** Cached UID-list display for each surviving build's gem allocation,
   *  keyed by talismanSlots. Identical across combos (greedy picks the
   *  same top-K from a static pool), so allocate once. */
  gemAllocByTalismanSlots: Map<number, { talisman: number[]; ee: number[] }>;
  /** Skill levels for the CP calc (always reachable per-character). */
  skills: { first: number; second: number; ultimate: number; chainPassive: number };
  /** Star metadata for the CP calc — captured once. */
  starMeta: { showUIStar: number; starPlus: number; fused: boolean };
  /** Hero's damage-scaling stat (atk default; def/hp for off-ATK heroes) —
   *  the offensive ratings score against it. Constant per solve. */
  dmgStat: "atk" | "def" | "hp";
  /** Damage the hero draws from other stats (`dmgRatesOf`: kit, EE worn) — undefined for the
   *  pure-single-stat majority. Constant per solve. */
  dmgSec?: readonly DmgRate[];
  /** Hero can never crit (Rhona / K.Tamamo / G.Nella) — the offensive ratings
   *  score with `pCrit = 0` so CHC/CHD gear isn't rewarded for them. */
  noCrit: boolean;
  /** Best-skill total factor (`bestSkill.factor / 1000`, ×1 when the hero has
   *  no skill data — `dmgSkillFactor`). Scales the per-hit `dmg`/`mcd`;
   *  constant per solve, so it never changes the ranking. */
  skillFactor: number;
  /** Rotation factor per turn (`rotation.factorPerTurn / 1000`, best skill
   *  when the snapshot has no rotation — `turnSkillFactor`). Scales the
   *  per-turn `dmgs`/`mcds`; constant per solve, never changes the ranking. */
  turnFactor: number;
  /** The boss the offensive ratings score against (`solver/target.ts`), null
   *  (or absent) for the reference enemy. Constant per solve. */
  target?: DamageTarget | null;
  /** PEN and damage of the hero's own attacks (`launchOf`: kit, EE worn), for `target`;
   *  absent for none. Constant per solve. */
  launch?: Launch;
  /** Set requirements as an OR-list of AND-plans. Used for branch-and-prune
   *  in the armor cartesian (feasible = at least one plan still reachable). */
  setPlans: SetPlan[];
  excludedSets: Set<string>;
  /** When false, every armor piece must belong to a completed set (no
   *  singleton / null-set filler) — enforced at the boots leaf. The armor
   *  pools are also pre-pruned to set-admissible pieces (see `armorSetWhitelist`). */
  allowBrokenSets: boolean;
  /** Required-effect icons per slot — when set, the slot's pool was already
   *  filtered to those icons in `buildPool`, but we still need the
   *  excluded set for tertiary checks. */
  excludedWeaponEffects: Set<string>;
  excludedAccessoryEffects: Set<string>;
  /** Representative uid → the uids of its equivalent pieces
   *  (`equivalents.ts`), dropped from the pools; `finalizeBuilds` puts each
   *  build's share on `SolveBuild.alternatives`. */
  alternatives?: Record<string, string[]>;
  /** Per-tick CP weights the reforge projection used (no priority, projection
   *  on) — null otherwise. The Builder's gear band passes them back to
   *  `projectPieceForReforge` so its cards show the ticks the engine scored. */
  reforgeTickWeights: ReforgeTickWeights | null;
  /** The combo budget left pieces out of the search (`SolveArgs.column`). */
  pruned?: boolean;
  /** CP of the hero's CURRENTLY-equipped build (socketed gems, no override) —
   *  computed only when `gs.debug.solver` is on, else null. Surfaced so the
   *  footer's "Copy Debug Info" can show top-CP-vs-current at a glance (a top
   *  below current = a search/recall bug; a current below the in-game number =
   *  a compose/CP gap). CP mode only (null in Score mode). */
  debugCurCp?: number | null;
  /** The combo-budget keep-counts per slot (order: weapon, helmet, armor,
   *  gloves, boots, accessory, ooparts), or null when topPct=100 / debug off.
   *  A version+behaviour probe: its presence proves the combo-budget prune ran
   *  (new code), and the values vs `poolSizes` show whether `keepTopN` actually
   *  trimmed (a keep of 11 against a pool of 38 = trimmed). */
  debugKeeps?: number[] | null;
  /** The required-set ids (`planSetIds(setPlans)`) the prune must preserve, or
   *  null (debug off / topPct=100). When non-empty, `keepTopN` re-adds the single
   *  top-scoring member of each of these sets missing from the budget slice — so
   *  a pool can exceed its keep-count by at most one piece per listed set. */
  debugRequiredSets?: string[] | null;
}

/** Per-worker context — the precomputed bundle plus a back-pointer to the
 *  worker's own `SolveRequest` (needed by `solveChunk`/`finalizeBuilds`
 *  for chunk-specific fields like inventory + filters + mode). */
export interface SolveContext extends PrecomputedSolveContext {
  req: SolveRequest;
}

/** Build a SolveContext for one solve run. Throws if the hero isn't found
 *  or compose ingredients are missing. */
/** The piece of a slot left empty (`options.emptySlots`): no uid (`""` in
 *  `pieceUids`), no slot (so no gem slot, no set, nothing in a diff), no stat. */
export function emptyPieceOf(_slot: string): GearPiece {
  return {
    uid: "", itemId: 0, slot: null, setId: null, armorSetId: null, rarity: null, star: 0, name: null, classLimit: null,
    breakthrough: 0, reforgeCount: 0, enhanceLevel: 0, singularityLevel: 0, ascended: false, locked: false,
    equippedBy: null, main: [], subs: [],
  };
}

/** How many of the hero's empty slots (`options.emptySlots`) they fill today —
 *  each one a change of the build (the piece comes off). */
export function emptiedWornCount(req: Pick<SolveRequest, "inventory" | "heroUid" | "filters">): number {
  const empty = req.filters.options.emptySlots;
  if (!empty?.length) return 0;
  return req.inventory.gear.filter((g) => g.equippedBy === req.heroUid && g.slot != null && empty.includes(g.slot)).length;
}

export function prepareContext(req: SolveRequest): SolveContext {
  return { req, ...precomputeContext(req) };
}

/** Chunk-independent half of `prepareContext`. The orchestrator calls this
 *  once on the main thread and broadcasts the result via
 *  `SolveRequest.precomputed`, so the 8-worker fan-out doesn't repeat the
 *  same per-slot filter / reforge sim / gem-pool work N times. Workers fall
 *  back to running it themselves if `precomputed` is missing (e.g. a future
 *  caller that doesn't go through the orchestrator). */
export function precomputeContext(req: SolveRequest): PrecomputedSolveContext {
  const { game, filters, heroUid } = req;
  // Game rules read from the contract (gem slots, reforge budget, evolution
  // unlock levels) — once per solve, passed to every reader below.
  const rules = gameRulesOf(game);
  const hero = req.inventory.characters.find((c) => c.uid === heroUid);
  if (!hero) throw new Error(`hero ${heroUid} not found in inventory`);
  // The fused variant when Core Fusion is active — its own base, core passive,
  // dmgStat and best skill.
  const base = effectiveCharacter(hero, game.characters).def;
  const meta = base && ratedDef(base, filters.target);
  if (!meta?.ingredients || !game.codexCurve) throw new Error("hero missing ingredients/codexCurve");

  // The boss the solve builds for: its numbers, and the pieces with the lines
  // in force against it counted from here on. The Chaos pieces are left as they
  // are until one is picked: the pick reads their lines as the reco names them.
  const target = resolveTarget(game, filters.target, { ...meta, ...heroFightOf(game, hero, meta, req.userGeasLevels) }, req.teamMembers ?? null);
  const inv = target
    ? { ...req.inventory, gear: req.inventory.gear.map((g) => (isChaosSlot(g.slot) ? g : withTargetCounted(g, target))) }
    : req.inventory;

  const level = expToLevel(game.expCharacter, hero.exp);
  const lbKey = meta.star != null && hero.levelMaxStep > 0 ? `${meta.star}|${hero.levelMaxStep}` : null;
  const levelMaxModifier = lbKey ? (game.charLevelMax[lbKey]?.statModifierAfter100 ?? 0) : 0;
  const sheet = composeCharStats(meta.ingredients, game.codexCurve, {
    transStar: hero.stars,
    fusionLevel: hero.fusionLevel,
    level,
    levelMaxModifier,
    levelMaxStep: hero.levelMaxStep,
    evoUnlockLevel: rules.evoUnlockLevel,
    userGeasLevels: req.userGeasLevels,
    personalGift: personalGiftOf(game, hero),
    userSkillLevels: req.userSkills,
    ...(req.userCodexLevel != null ? { codexLevel: req.userCodexLevel } : {}),
  });
  const composed = { ...sheet, scaling: inFight(sheet.scaling, target) };

  // Slots the hero leaves empty (`options.emptySlots`): no EE, no Chaos piece
  // there, and a gear slot's pool is the empty piece alone (below).
  const emptySlots = new Set(filters.options.emptySlots ?? []);
  const ee = emptySlots.has("exclusive") ? null : inv.gear.find((g) => g.slot === "exclusive" && g.equippedBy === heroUid) ?? null;
  const wornChaos = inv.gear.filter((g) => isChaosSlot(g.slot) && g.equippedBy === heroUid);
  const heroClass = meta.cls ?? null;
  const dmgSec = dmgRatesOf(meta, hero.stars, ee);
  const launch = launchOf(launchBuffsOf(meta, hero.stars, ee, hero.fusionLevel), meta, target);
  const excludedSet = new Set(filters.excludedHeroes);

  // Set requirements arrive already expanded into explicit plans (the UI /
  // preset translator compiled the authoring shortcuts). The engine just
  // evaluates them; `excludedSets` is an orthogonal hard pool filter.
  const setPlans = filters.setPlans;
  const excludedSets = new Set<string>(filters.excludedSets);

  // Effect picks → split into required (filter pool) vs excluded (filter
  // pool too — they shouldn't appear at all). `required` is OR-list at the
  // slot level: a weapon must match ONE of the required icons.
  const requiredWeaponEffects = new Set(
    Object.entries(filters.weaponEffectPicks).filter(([, v]) => v === "required").map(([k]) => k),
  );
  const excludedWeaponEffects = new Set(
    Object.entries(filters.weaponEffectPicks).filter(([, v]) => v === "excluded").map(([k]) => k),
  );
  const requiredAccessoryEffects = new Set(
    Object.entries(filters.accessoryEffectPicks).filter(([, v]) => v === "required").map(([k]) => k),
  );
  const excludedAccessoryEffects = new Set(
    Object.entries(filters.accessoryEffectPicks).filter(([, v]) => v === "excluded").map(([k]) => k),
  );
  // Talisman: required/excluded filter in `allow` like the weapon ones;
  // preferred narrows the built pool below, only when it leaves something.
  // A pick on one star counts for its whole family, as the Unique gear panel
  // shows it (R-148: required over excluded when the stars disagree).
  const talismanEffectPicks = Object.entries(spreadFamilyPicks(filters.talismanEffectPicks ?? {}, talismanFamilies(game.equipment)));
  const requiredTalismanEffects = new Set(talismanEffectPicks.filter(([, v]) => v === "required").map(([k]) => k));
  const excludedTalismanEffects = new Set(talismanEffectPicks.filter(([, v]) => v === "excluded").map(([k]) => k));
  const preferredTalismanEffects = new Set(talismanEffectPicks.filter(([, v]) => v === "preferred").map(([k]) => k));
  // +15 passive picks per group (weapon / accessory / the four armor pieces):
  // the families excluded at any grade, and the required ones with their
  // minimum grade (OR inside a group). Only the pieces that already carry the
  // passive count — the ascended projection adds one after this filter.
  const passiveRules = Object.fromEntries(Object.entries(filters.passivePicks ?? {}).map(([group, picks]) => {
    const entries = Object.entries(picks ?? {});
    return [group, {
      excluded: new Set(entries.filter(([, p]) => p.state === "excluded").map(([family]) => family)),
      required: new Map(entries.filter(([, p]) => p.state === "required").map(([family, p]) => [family, p.minGrade])),
    }];
  }));

  // Quality gate — drop pieces whose rolled-substat quality is below the
  // chosen tier. `minQualityRank < 0` (unset / unknown) disables the check.
  // Talisman / EE return a null tier and are never gated.
  const minQualityRank = filters.minQuality
    ? QUALITY_TIERS.indexOf(filters.minQuality as QualityTier)
    : -1;

  const equippedScope = filters.options.equippedScope ?? "all";
  const heroPriority = req.heroPriority ?? {};
  // Account-global "never use" pieces (Inventory right-click → exclude). Built
  // once; checked first in `allow` so an excluded piece never enters any pool.
  const excludedPieces = new Set(req.excludedPieceUids ?? []);
  // Worklist reservations — a piece claimed by another hero's queued build is
  // treated as if EQUIPPED on that hero (its future state), so the scope/rank
  // rules below apply to reservations exactly like to real equipment. A claim
  // overrides the physical `equippedBy` (the claim is where the piece is going).
  const worklistClaims = req.worklistClaims ?? {};
  // In-game presets — when a preset is optimized, the pieces of every preset
  // not strictly lower priority than it. Built once; checked right after the exclusions.
  const presetBlocked = presetBlockedUids(req.presetHolds, req.targetPresetNum);
  // Team context — the Talisman main stats the members placed before took: a
  // Talisman with one of them is out of the pool (a Talisman's main applies to
  // the whole team and doesn't stack). Never written to the member's filters.
  const reservedTalismanMains = new Set(req.reservedTalismanMains ?? []);
  // "Only maxed" = NO extrapolation: the solve only uses pieces ALREADY at
  // their own ceiling in the reforge mode, taken as-is (the projection below
  // is skipped). The floor is each piece's ceiling (`meetsMaxedFloor` on
  // `pieceReforgePlan`), "or better" is fine — a +15R9 piece qualifies for a
  // +10R6 solve and is scored on its real, higher rolls:
  //   - off  → no gate (pieces in their current state, whatever the level);
  //   - a 6★ `unique` → the mode's state: +10R6 → enhance ≥ 10 AND ≥ 6
  //     reforges; +10R9 → ≥ 10 AND ≥ 9; +15R9 → ≥ 15 AND ≥ 9;
  //   - a piece that can't ascend → +10 AND its own budget (its star under
  //     6★, 6 for a 6★), in every mode.
  // Talisman is gated on enhance only (gems replace reforge there), capped at
  // its own +10 ceiling; the hero's own EE never goes through `allow`. Replaces the old flat `enhance < 15`
  // cut, which was mode-blind (it excluded +10 endgame gear from +10 solves).
  const reforgeMode = filters.options.reforgeMode ?? "disable";
  const maxedFloor = maxedFloorOf(filters.options.onlyMaxed, reforgeMode);
  // Pieces `allow` rejected for an excluded main, per engine slot — reported
  // in `poolSizes` so an emptied slot can name the cause.
  const mainExcludedDrops: Record<string, number> = {};
  // Pieces `allow` rejected for their +15 passive, per engine slot — same use.
  const passiveExcludedDrops: Record<string, number> = {};
  // Owner gate shared by `allow` and the Chaos candidates — see below.
  const ownerScope = { heroUid, equippedScope, heroPriority, excludedHeroes: excludedSet, worklistClaims };
  const ownerAllowed = ownerGate(ownerScope);
  // Per-slot filter helper. Returns true if the piece is allowed in this slot.
  const allow = (g: GearPiece, slot: string): boolean => {
    if (g.slot !== slot) return false;
    if (excludedPieces.has(g.uid)) return false;
    if (presetBlocked.has(g.uid)) return false;
    // Owned by ANOTHER hero — physically equipped OR reserved by a worklist
    // claim. Own + free gear is always in. The scope gates the rest: "none"
    // excludes all; "lower" keeps only gear on a strictly lower-priority hero
    // (so equal/higher heroes are never stripped); "all" keeps everything
    // (legacy). Excluded heroes are out regardless. The selected hero is exempt
    // from both checks — the picker lists every character so the user CAN tick
    // himself, but doing so must not drop his own equipped gear (invariant:
    // own gear is always in). The gem pool mirrors this via its own opts.
    if (!ownerAllowed(g)) return false;
    if (!meetsMaxedFloor(g, slot, maxedFloor, game.enhance.maxEnhanceLevel, rules)) return false;
    // Quality gate — only on slots that have a quality tier (null → keep).
    if (minQualityRank >= 0) {
      const tier = gearPieceQualityTier(g);
      if (tier && QUALITY_TIERS.indexOf(tier) < minQualityRank) return false;
    }
    if (heroClass && g.classLimit && g.classLimit !== heroClass) return false;
    // Main stat picks (per design slot — only weapon/accessory/talisman in UI).
    // An excluded main rejects the piece before the acceptables are checked;
    // so does, on the Talisman in team context, a main an earlier member's
    // Talisman took (counted with the excluded mains).
    const dslot = engineToDesign(slot);
    const mainPicks = filters.mainPicks[dslot] ?? {};
    const mainExcludes = filters.mainExcludes?.[dslot] ?? {};
    const hasPicks = Object.keys(mainPicks).length > 0;
    const hasExcludes = Object.keys(mainExcludes).length > 0;
    const hasTeamTaken = slot === "ooparts" && reservedTalismanMains.size > 0;
    if (hasPicks || hasExcludes || hasTeamTaken) {
      const stats = mainStatKeysOf(g);
      if ((hasExcludes && stats.some((s) => mainExcludes[s])) || (hasTeamTaken && stats.some((s) => reservedTalismanMains.has(s)))) {
        mainExcludedDrops[slot] = (mainExcludedDrops[slot] ?? 0) + 1;
        return false;
      }
      if (hasPicks && !stats.some((s) => mainPicks[s])) return false;
    }
    // Effect picks — weapon / accessory / talisman. Keyed on `setId` (the unique
    // UniqueOptionID effect identity), NOT `effectIcon` — distinct effects can
    // share an icon (the Recklessness family), which would make an icon filter
    // match the wrong variants.
    if (slot === "weapon" || slot === "accessory" || slot === "ooparts") {
      const def = game.equipment[String(g.itemId)];
      const effKey = def?.setId ?? null;
      const excludedEffects = slot === "weapon" ? excludedWeaponEffects : slot === "accessory" ? excludedAccessoryEffects : excludedTalismanEffects;
      const requiredEffects = slot === "weapon" ? requiredWeaponEffects : slot === "accessory" ? requiredAccessoryEffects : requiredTalismanEffects;
      if (effKey && excludedEffects.has(effKey)) return false;
      if (requiredEffects.size > 0 && (!effKey || !requiredEffects.has(effKey))) return false;
    }
    // +15 passive picks — an excluded family rejects the piece at any grade;
    // with a required family in the group, the piece must carry one of them at
    // its minimum grade or better (no passive, or an unreadable grade, fails).
    const passiveRule = passiveRules[passiveGroupOf(slot) ?? ""];
    if (passiveRule && (passiveRule.excluded.size > 0 || passiveRule.required.size > 0)) {
      const passive = passiveOfGearPiece(g);
      const min = passive ? passiveRule.required.get(passive.family) : undefined;
      const rejected = (passive != null && passiveRule.excluded.has(passive.family))
        || (passiveRule.required.size > 0 && (min == null || passive?.grade == null || !gradeAtLeast(passive.grade, min)));
      if (rejected) {
        passiveExcludedDrops[slot] = (passiveExcludedDrops[slot] ?? 0) + 1;
        return false;
      }
    }
    // Excluded sets — drop the piece outright.
    if (g.armorSetId && excludedSets.has(g.armorSetId)) return false;
    return true;
  };

  const grab = (slot: string): GearPiece[] => inv.gear.filter((g) => allow(g, slot));

  // Keep-current short-circuit: if the toggle is on AND the hero already
  // has a piece equipped in this slot, lock the pool to that single piece
  // (solver effectively just optimizes empty slots + Talisman + gems).
  // Locked slots are recorded so the set-prune below can't drop a forced
  // piece (the user explicitly pinned it; that pin wins over the set whitelist).
  const lockedSlots = new Set<string>();
  const grabRespectingKeep = (slot: string): GearPiece[] => {
    if (!filters.options.keepCurrent) return grab(slot);
    const cur = inv.gear.find((g) => g.slot === slot && g.equippedBy === heroUid);
    if (cur) { lockedSlots.add(slot); return [cur]; }
    return grab(slot);
  };

  const pools = {
    weapon: grabRespectingKeep("weapon"),
    helmet: grabRespectingKeep("helmet"),
    armor: grabRespectingKeep("armor"),
    gloves: grabRespectingKeep("gloves"),
    boots: grabRespectingKeep("boots"),
    accessory: grabRespectingKeep("accessory"),
    ooparts: grabRespectingKeep("ooparts"),
  };

  // Preferred talismans (a recommendation's advice): narrow the talisman pool
  // to them when at least one survived every `allow` filter; otherwise keep it
  // open, as without advice. A keep-current lock is left alone.
  if (preferredTalismanEffects.size > 0 && !lockedSlots.has("ooparts")) {
    const preferred = pools.ooparts.filter((g) => {
      const effKey = game.equipment[String(g.itemId)]?.setId ?? null;
      return effKey != null && preferredTalismanEffects.has(effKey);
    });
    if (preferred.length > 0) pools.ooparts = preferred;
  }

  // Empty slots: the slot's pool is the empty piece alone (`EMPTY_PIECE`, uid
  // "", no stat), locked like a keep-current pin so no later step touches it.
  for (const slot of ["weapon", "helmet", "armor", "gloves", "boots", "accessory", "ooparts"] as const) {
    if (!emptySlots.has(slot)) continue;
    pools[slot] = [emptyPieceOf(slot)];
    lockedSlots.add(slot);
  }

  // Set-based pool prune. When the set requirements fully constrain the armor
  // (e.g. `2pc A + 2pc B` or `4pc A` → no free armor slot), every out-of-set
  // armor piece is dead weight — drop it before the cartesian blows up. When a
  // requirement leaves free slots (`2pc A` alone), pieces of any set may fill
  // them, so nothing is prunable UNLESS the user disallows broken sets, in
  // which case only set-completing pieces (required + formable) survive.
  // `armorSetWhitelist` returns null when no prune applies; locked slots are
  // exempt so a keep-current pin is never elided.
  const allowBrokenSets = filters.options.allowBrokenSets ?? true;
  const ARMOR = ["helmet", "armor", "gloves", "boots"] as const;
  const formableSets = computeFormableSets(ARMOR.map((s) => pools[s]));
  const whitelist = armorSetWhitelist(setPlans, allowBrokenSets, formableSets);
  if (whitelist) {
    for (const slot of ARMOR) {
      if (lockedSlots.has(slot)) continue;
      pools[slot] = pools[slot].filter((g) => g.armorSetId != null && whitelist.has(g.armorSetId));
    }
  }

  // Equivalent pieces (`equivalents.ts`): one per class of pieces identical
  // but for their gems — the others become its alternatives, shown on the
  // build instead of N identical builds. On the real pieces, before the
  // reforge / Transistone projection (two pieces projected alike but reforged
  // apart today are not the same piece), the prune and the cartesian. A
  // keep-current lock is left alone.
  const equivalencePins = new Set(req.pinPieceUids ?? []);
  if (req.mode === "cp") for (const g of inv.gear) if (g.equippedBy === heroUid) equivalencePins.add(g.uid);
  const alternatives: Record<string, string[]> = {};
  for (const slot of ["weapon", "helmet", "armor", "gloves", "boots", "accessory", "ooparts"] as const) {
    if (lockedSlots.has(slot)) continue;
    const collapsed = collapseEquivalents(pools[slot], {
      heroUid,
      pinned: equivalencePins,
      ownerOf: (g) => worklistClaims[g.uid] ?? g.equippedBy,
      isLower: (a, b) => isLowerPriority(heroPriority, a, b),
    });
    pools[slot] = collapsed.pool;
    Object.assign(alternatives, collapsed.alternatives);
  }

  // Star metadata + skills for CP — hoisted above the reforge projection and
  // the prune: both can build a CP evaluator (also returned).
  const transRow = meta.ingredients.transcendByStar?.[String(hero.stars)] ?? null;
  const starMeta = {
    showUIStar: transRow?.showUIStar ?? 0,
    starPlus: transRow?.starPlus ?? 0,
    fused: hero.fusionCharId !== 0,
  };
  const skills = {
    first: req.userSkills.first,
    second: req.userSkills.second,
    ultimate: req.userSkills.ultimate,
    chainPassive: req.userSkills.chainPassive,
  };
  const prioritized = hasPriority(filters.priority);

  // Chaos reactor / module (client 1.4.23): picked once per solve
  // (`lib/chaos/chaosPick.ts`: the reco's lines and effects, else the
  // objective on the equipped build and the best module level), then in every
  // build like the EE. Candidates: `availableChaos` (the exclusions and the
  // owner scope of `allow`, the module's class); no "Maxed only" floor (a Chaos
  // piece has no enhancement). Keep-current keeps the worn ones.
  const chaosCandidates = availableChaos(inv.gear, {
    ...ownerScope, heroClass, excludedPieceUids: excludedPieces, presetHolds: req.presetHolds, targetPresetNum: req.targetPresetNum,
  }).filter((g) => !emptySlots.has(g.slot!));
  const wornNow = inv.gear.filter((g) => g.equippedBy === heroUid);
  const withoutReactor = wornNow.filter((g) => g.slot !== "chaosReactor");
  // Against a target, for a hero built for damage: the damage of the equipped
  // build with the candidate on.
  const dmgColumn = target && (req.column === "dmg" || req.column === "dmgs") ? req.column : null;
  const chaosDmg = dmgColumn ? (pieces: GearPiece[]) => computeCheapRatings(
    computeFinalStats(composed.noGearStats, composed.scaling, pieces.map((p) => withTargetCounted(p, target)), game),
    meta.dmgStat ?? "atk", dmgSec, meta.noCrit ?? false, 1, 1, target, launch,
  )[dmgColumn] : null;
  const chaosCpEval = makeCpEvaluator({ showUIStar: starMeta.showUIStar, starPlus: starMeta.starPlus, skills, ee, fused: starMeta.fused });
  const chaosTalisman = withoutReactor.find((g) => g.slot === "ooparts") ?? null;
  const picked = pickChaos({
    candidates: chaosCandidates,
    heroUid,
    prefs: filters.chaos,
    ...(chaosDmg ? { moduleObjective: (m, r) => chaosDmg([...wornNow.filter((g) => !isChaosSlot(g.slot)), ...(r ? [r] : []), m]) } : {}),
    reactorObjective: (r) => {
      if (chaosDmg) return chaosDmg([...withoutReactor, r]);
      const fs = computeFinalStats(composed.noGearStats, composed.scaling, [...withoutReactor, r], game);
      return req.mode !== "cp" && prioritized ? computeScore(fs, filters.priority) : chaosCpEval(fs, chaosTalisman);
    },
  });
  const chaos = (filters.options.keepCurrent
    ? [...wornChaos, ...picked.filter((p) => !wornChaos.some((w) => w.slot === p.slot))]
    : picked).filter((p) => !emptySlots.has(p.slot!)).map((p) => withTargetCounted(p, target));

  // Reforge simulation — if the user toggled "Use reforged stats", clone
  // each piece with its remaining reforge attempts greedily allocated to
  // the highest-priority substats. Happens BEFORE the combo-budget prune so it
  // ranks pieces by their best-case reforged value, not their current state.
  //
  // ooparts (Talisman) and exclusive (EE) are deliberately excluded —
  // their `subs` array is actually the gem-slot list (the parser stuffs
  // `SubOptionList[i]` resolved gems into `subs`), and gems aren't
  // reforgeable in-game (you swap them via the gem allocator instead).
  // Running `simulateReforges` on them would inflate gem values, which
  // surfaces as wrong CP/stats whenever the gem-override path is bypassed
  // (i.e. SOLVE mode without explicit priority — the fallback that reads
  // talisman subs directly). `simulateReforges` itself also rejects these
  // slots defensively in case a future caller forgets to filter here.
  // Skipped entirely under "Only maxed": the pool was floored to pieces already
  // AT the mode's investment state, and the whole point of the toggle is zero
  // extrapolation — pieces are scored on their real, captured rolls. Projecting
  // here would also DOWN-scale a +15 piece's mains to a +10 ceiling in the
  // +10R6/+10R9 modes ("or better" must keep its better rolls).
  //
  // Without a priority the ticks go by CP weight (`reforgeTickWeights`, the CP
  // one tick of each sub adds to the hero's current build) — the raw per-tick
  // value sent every tick to flat HP (180 a tick against 4 % for the rest).
  // The weights are returned with the context so the Builder's gear band
  // re-projects the same ticks.
  //
  // The Transistone potential (`rerollPotential`) is a projection too: it runs
  // here, with or without a reforge mode, and never under "Only maxed".
  let reforgeWeights: ReforgeTickWeights | null = null;
  const reroll = filters.options.rerollPotential ?? false;
  if ((reforgeMode !== "disable" || reroll) && !filters.options.onlyMaxed) {
    if (reforgeMode !== "disable" && !prioritized) {
      const equippedNow = inv.gear.filter((g) => g.equippedBy === heroUid);
      reforgeWeights = reforgeTickWeights(
        composed.noGearStats, composed.scaling, equippedNow, game,
        makeCpEvaluator({ showUIStar: starMeta.showUIStar, starPlus: starMeta.starPlus, skills, ee, fused: starMeta.fused }),
        equippedNow.find((g) => g.slot === "ooparts") ?? null,
      );
    }
    for (const slot of ["weapon", "helmet", "armor", "gloves", "boots", "accessory"] as const) {
      if (emptySlots.has(slot)) continue;
      pools[slot] = pools[slot].map((p) => projectPieceForReforge(p, game, reforgeMode, filters.priority, reforgeWeights ?? undefined, reroll));
    }
  }

  // Requested +15 passives counted: a piece whose conditional passive (vs an
  // element, within Dimensional Singularity…) is `required` in its group gets
  // it on the sheet — asking for "DS DMG+ ≥ A" is building for that content,
  // so its DMG+ / DMG- enters `dmgUp` / `dmgReduce`, the ratings, the stat
  // filters and the prune ranking below. The piece is cloned (`main` entry
  // `combatOnly: false`), never mutated; excluded, off and unconditional
  // families are left alone. Runs in every mode, "Only maxed" included: the
  // passive is a real roll, not a projection. With a target, one against another
  // element than the boss's only picks the pieces.
  for (const slot of ["weapon", "helmet", "armor", "gloves", "boots", "accessory"] as const) {
    const required = emptySlots.has(slot) ? null : requiredFamiliesOf(filters.passivePicks, passiveGroupOf(slot), target?.element, target?.mode === SINGULARITY_MODE);
    if (required) pools[slot] = pools[slot].map((p) => withRequestedPassiveCounted(p, required));
  }

  // Combo-budget per-slot prune (bounds ∏ poolSizes — see below). Needs a
  // ranking signal per slot:
  //   - explicit substat priority      → rank by it (SOLVE or SOLVE CP);
  //   - else SOLVE CP                   → rank by a CP-weighted proxy;
  //   - else SOLVE (Score) w/o priority → rank by raw roll magnitude (no
  //     objective, but the product still has to be bounded).
  //
  // Required-set protection: pieces belonging to a `req-2pc` / `req-4pc`
  // set are never elided by the prune, regardless of score. Without this
  // guard, a low-scoring set member could be dropped and `checkSetsFeasible`
  // would silently return 0 results (the user sees "no builds" without a clue
  // why). Protected pieces survive on top of the budget slice.
  // Gem pool — full inventory union (eligibility below, where it is scored).
  // Built here: the prune's Min check bounds the gems a Min may get from it.
  const gemPool = buildGemPool(inv, {
    heroUid,
    equippedScope,
    heroPriority,
    excludedHeroes: excludedSet,
    worklistClaims,
    ...(req.gemReservedPieceUids?.length ? { reservedPieceUids: new Set(req.gemReservedPieceUids) } : {}),
  });
  let debugKeeps: number[] | null = null;
  let debugRequiredSets: string[] | null = null;
  const rowPins = new Set(req.pinPieceUids ?? []);
  let pruned = false;
  if (filters.topPct < 100) {
    const requiredSetIds = planSetIds(setPlans);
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
    const SLOTS = ["weapon", "helmet", "armor", "gloves", "boots", "accessory", "ooparts"] as const;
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
    const minBounds = Object.entries(filters.statFilters)
      .filter(([, b]) => b?.min != null)
      .map(([k, b]) => ({ key: k, min: b!.min!, score: priorityScoreOf({ [k]: 1 }) }));
    // SOLVE CP pins the currently-equipped piece of each slot so the current
    // build is always reachable → the solver can never return a lower CP than
    // the hero already has, even when the piece doesn't rank in the budget's
    // top-K — with or without a priority (the ranking differs, not the
    // guarantee).
    const equipped = req.mode === "cp" ? inv.gear.filter((g) => g.equippedBy === heroUid) : [];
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
      const refOf = (slot: (typeof SLOTS)[number]) => pools[slot].find((g) => refUids.has(g.uid)) ?? inv.gear.find((g) => g.slot === slot && refUids.has(g.uid));
      const refPieces = SLOTS.map((slot) => ({ slot, piece: refOf(slot) }));
      const fixed = [...(ee ? [ee] : []), ...chaos];
      objectives = capSlots.map((slot) => {
        const others = [...refPieces.flatMap((r) => (r.slot !== slot && r.piece ? [r.piece] : [])), ...fixed];
        // Memoized: a slot is ranked again once a floor scorer is engaged.
        const memo = new Map<GearPiece, number>();
        return (p: GearPiece): number => {
          let v = memo.get(p);
          if (v === undefined) {
            const fs = computeFinalStats(composed.noGearStats, composed.scaling, others.concat(p), game, refGems);
            v = computeCheapRatings(fs, meta.dmgStat ?? "atk", dmgSec, meta.noCrit ?? false, 1, 1, target, launch)[column];
            memo.set(p, v);
          }
          return v;
        };
      });
    } else if (prioritized) {
      // Explicit substat priority (SOLVE or SOLVE CP) — rank each slot by the
      // per-roll priority score. The build score is largely additive over
      // per-piece scores, so the highest-scoring pieces per slot make the best
      // builds; the budget just drops the long tail of weak combos.
      const scoreOf = priorityScoreOf(filters.priority);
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
    pruned = capSlots.some((slot, i) => kept[i]!.length < pools[slot].length);
    capSlots.forEach((slot, i) => { pools[slot] = kept[i]!; });
  }

  // CP-mode dominance prune (structural combo-count reduction — see Phase 3).
  // CP is monotone in every gear stat, so a piece strictly dominated within its
  // slot's set / effect group can never produce a higher-CP build than its
  // dominator → drop it before the cartesian. Runs LAST (after the onlyMaxed /
  // set / reforge / top-% steps) so it compares the exact pool array the solver
  // iterates — the monotonicity proof is over the composed bucket numbers, so it
  // holds whatever produced them: captured stats (reforgeMode "disable"), the
  // ceiling projection ("classic"/"ascended"), with or without onlyMaxed. The
  // mode only changes WHICH pieces survive, never the prune's correctness.
  //
  // Disabled when a constraint could make a strictly-lower-stat build uniquely
  // feasible (else dropping the dominated piece would under-return):
  //   - a stat MAX bound — a weaker piece may be the only one under the cap;
  //   - ANY rating / cp / upg bound — the cheap ratings aren't guaranteed
  //     monotone in the stats, and `upg` keys off the equipped-piece identity,
  //     not the stat vector; neither is ordered by stat dominance.
  // Stat MIN bounds stay optimized (the dominator meets them whenever the
  // dominated does). Talisman / EE are never pruned: their gems come from the
  // global allocation and the per-combo crit-cap reroute breaks per-piece
  // monotonicity.
  const noStatMax = !Object.values(filters.statFilters).some((b) => b?.max != null);
  const noRatingBound = !Object.values(filters.ratingFilters).some((b) => b && (b.min != null || b.max != null));
  if (req.mode === "cp" && noStatMax && noRatingBound) {
    const effKeyOf = (g: GearPiece): string => game.equipment[String(g.itemId)]?.setId ?? "—";
    const setKeyOf = (g: GearPiece): string => armorSetKeyOf(g, game.sets);
    // The pinned pieces of a cell's bound stay (a dominator added by the
    // bound's floor slice would otherwise replace the row's piece).
    const keepRowPins = (before: GearPiece[], after: GearPiece[]): GearPiece[] =>
      rowPins.size === 0 || after.length === before.length
        ? after
        : after.concat(before.filter((p) => rowPins.has(p.uid) && !after.includes(p)));
    for (const slot of ["weapon", "accessory"] as const) {
      if (!lockedSlots.has(slot)) pools[slot] = keepRowPins(pools[slot], pruneDominatedForCp(pools[slot], effKeyOf));
    }
    for (const slot of ["helmet", "armor", "gloves", "boots"] as const) {
      if (!lockedSlots.has(slot)) pools[slot] = keepRowPins(pools[slot], pruneDominatedForCp(pools[slot], setKeyOf));
    }
  }

  // Debug (gs.debug.solver) — diagnose "solver CP < my current build". Logs the
  // CP OUR engine computes for the hero's currently-equipped build (socketed
  // gems, no override) and whether each current piece survived the prune. If
  // curCp ≈ the in-game number but the solve returns less → recall (a pinned
  // piece should now prevent that); if curCp itself is below the in-game number
  // → a compose/CP-calc gap to chase (gems / talisman / EE), not the search.
  let debugCurCp: number | null = null;
  if (debugEnabled("solver") && req.mode === "cp") {
    const eq = inv.gear.filter((g) => g.equippedBy === heroUid);
    const oo = eq.find((g) => g.slot === "ooparts") ?? null;
    const cpEvalDbg = makeCpEvaluator({
      showUIStar: starMeta.showUIStar, starPlus: starMeta.starPlus, skills, ee, fused: starMeta.fused,
    });
    debugCurCp = eq.length
      ? cpEvalDbg(computeFinalStats(composed.noGearStats, composed.scaling, eq, game), oo)
      : null;
    const survival = (["weapon", "helmet", "armor", "gloves", "boots", "accessory", "ooparts"] as const).map((s) => {
      const cur = eq.find((g) => g.slot === s) ?? null;
      return { slot: s, uid: cur?.uid ?? null, inPool: cur ? pools[s].some((p) => p.uid === cur.uid) : null, kept: pools[s].length };
    });
    debug("solver", "cp-current-build", { heroUid, curCp: debugCurCp, survival });
  }

  // Total counts for the footer (pre-filter) — count any piece in the slot,
  // ignoring filters, so the user sees "26/152" semantics.
  const countAll = (slot: string): number => inv.gear.reduce((n, g) => n + (g.slot === slot ? 1 : 0), 0);
  const poolSizes: PoolSizes = {
    weapon:    { hit: pools.weapon.length,    of: countAll("weapon") },
    helmet:    { hit: pools.helmet.length,    of: countAll("helmet") },
    armor:     { hit: pools.armor.length,     of: countAll("armor") },
    gloves:    { hit: pools.gloves.length,    of: countAll("gloves") },
    boots:     { hit: pools.boots.length,     of: countAll("boots") },
    accessory: { hit: pools.accessory.length, of: countAll("accessory") },
    talisman:  { hit: pools.ooparts.length,   of: countAll("ooparts") },
    exclusive: { hit: ee ? 1 : 0,             of: countAll("exclusive") },
  };
  // Only the variable-main slots can carry a main exclusion.
  if (mainExcludedDrops.weapon) poolSizes.weapon!.mainExcluded = mainExcludedDrops.weapon;
  if (mainExcludedDrops.accessory) poolSizes.accessory!.mainExcluded = mainExcludedDrops.accessory;
  if (mainExcludedDrops.ooparts) poolSizes.talisman!.mainExcluded = mainExcludedDrops.ooparts;
  // +15 passives: weapon, accessory and the four armor slots.
  for (const slot of ["weapon", "accessory", "helmet", "armor", "gloves", "boots"] as const) {
    if (passiveExcludedDrops[slot]) poolSizes[slot]!.passiveExcluded = passiveExcludedDrops[slot];
  }

  // Gem pool — full inventory union, scored once. Scoring depends on
  // `priority`; when uniformly zero, scores collapse to 0 and the
  // allocator yields `null` → solver falls back to the Talisman/EE's
  // own socketed subs (good for SOLVE mode without explicit intent).
  //
  // SOLVE CP mode without a user priority scores gems by their CP WEIGHT
  // (`cpStatWeights`), not raw magnitude. Ranking by `value / norm` made the
  // allocator grab high-magnitude dmg-reduce / flat gems that barely move CP,
  // so a CP solve could return LESS CP than the equipped build (its good gems
  // swapped for big-number low-CP ones). The CP weights are evaluated at the
  // hero's current build, so the picked gems actually maximize CP. The CP
  // weights are linear, though (one ROLL_NORM bump each, ATK% weighed on a flat
  // ATK bump), so the allocation itself then goes by marginal CP on that same
  // equipped build (`allocateGemsByCp`, see below). An explicit user priority
  // still wins; SOLVE Score without a priority keeps the old fallback (scores
  // collapse to 0 → socketed gems preserved).
  //
  // Gem pool eligibility mirrors `allow()` for pieces: gear on other heroes
  // honors the same equipped scope (own + free always in; "lower" only takes
  // gems off strictly-lower-priority heroes; "none" excludes all others) and
  // excluded heroes. Otherwise the solver could recommend gems that require
  // unequipping a Talisman/EE on a hero the user just opted out of / outranks.
  // The in-game presets don't gate it: the gems of a Talisman a
  // better-ranked preset keeps stay on offer — a preset holds pieces, not gems
  // (`presetBlocked` gates the piece pool only, in `allow()`). In team context
  // the gems of the pieces retained by the team's other members are out,
  // whoever wears them (`gemReservedPieceUids`).
  //
  // Once the priority is served, the slots it leaves free take the zero-score
  // gems by the `dmg` gain they bring the hero (`gemDmgGains`, weighed once on
  // the equipped build), never a stat under a `max` bound — see `scoreGemPool`.
  // (`gemPool` itself is built before the combo-budget prune, which bounds the
  // gems a Min may get.)
  const equipped = inv.gear.filter((g) => g.equippedBy === heroUid);
  // SOLVE CP without a priority: the reference composition the gems are weighed
  // on (the equipped build, its CP evaluator and Talisman).
  const cpRef = !prioritized && req.mode === "cp"
    ? {
        cpEval: makeCpEvaluator({ showUIStar: starMeta.showUIStar, starPlus: starMeta.starPlus, skills, ee, fused: starMeta.fused }),
        talisman: equipped.find((g) => g.slot === "ooparts") ?? null,
      }
    : null;
  const gemPriority = cpRef
    ? cpStatWeights(computeFinalStats(composed.noGearStats, composed.scaling, equipped, game), cpRef.cpEval, cpRef.talisman)
    : filters.priority;
  const dmgStat = meta.dmgStat ?? "atk";
  const noCrit = meta.noCrit ?? false;
  const scoredGems = scoreGemPool(gemPool, gemPriority, game, {
    fillGain: gemDmgGains(
      composed.noGearStats, composed.scaling, inv.gear.filter((g) => g.equippedBy === heroUid), game,
      dmgStat, dmgSec, noCrit, target, launch,
    ),
    noFill: new Set(Object.entries(filters.statFilters).filter(([, b]) => b?.max != null).map(([k]) => k)),
  });
  const eeSlotCount = gemSlotsOf(ee, rules);
  // Allocate the gems once per talismanSlots variant — the base count and one
  // per unlock tier of the rules (4 and 5 today) cover every talisman in the
  // inventory. One allocator call gives
  // both the displayed split and the pre-aggregated delta. A `null` delta
  // signals "no positive-scoring gems for this variant" so the solver passes
  // `undefined` to computeFinalStats (current subs path). SOLVE CP without a
  // priority picks them by marginal CP on the equipped build — once per solve,
  // not per combo.
  const gemDeltaByTalismanSlots = new Map<number, GemOverride | null>();
  const gemAllocByTalismanSlots = new Map<number, { talisman: number[]; ee: number[] }>();
  const talismanGemRule = rules.gemSlots.ooparts;
  const talismanVariants = [talismanGemRule.base];
  for (const u of talismanGemRule.unlocks) talismanVariants.push(talismanVariants[talismanVariants.length - 1]! + u.slots);
  // An empty Talisman slot has no gem slot: the EE's gems only.
  if (emptySlots.has("ooparts")) talismanVariants.unshift(0);
  for (const ts of talismanVariants) {
    const { alloc, delta } = cpRef
      ? allocateGemsByCp(scoredGems, ts, eeSlotCount, (d) =>
          cpRef.cpEval(computeFinalStats(composed.noGearStats, composed.scaling, equipped, game, d), cpRef.talisman))
      : allocateGems(scoredGems, ts, eeSlotCount);
    gemDeltaByTalismanSlots.set(ts, delta);
    gemAllocByTalismanSlots.set(ts, alloc);
  }

  return {
    baseline: composed.noGearStats,
    scaling: composed.scaling,
    ee,
    chaos,
    pools,
    poolSizes,
    scoredGems,
    gemDeltaByTalismanSlots,
    gemAllocByTalismanSlots,
    skills,
    starMeta,
    dmgStat,
    dmgSec,
    noCrit,
    skillFactor: dmgSkillFactor(meta.bestSkill),
    turnFactor: turnSkillFactor(meta.rotation, meta.bestSkill),
    target,
    launch,
    setPlans,
    excludedSets,
    allowBrokenSets,
    excludedWeaponEffects,
    excludedAccessoryEffects,
    reforgeTickWeights: reforgeWeights,
    pruned,
    alternatives,
    debugCurCp,
    debugKeeps,
    debugRequiredSets,
  };
}

/** Sets reachable as a 2pc from the armor pools — present in ≥2 distinct armor
 *  slots (you take at most one piece per slot, so a set living in a single slot
 *  can never form a bonus). Drives the "no broken sets" free-slot whitelist. */
function computeFormableSets(armorPools: GearPiece[][]): Set<string> {
  const slotCount = new Map<string, number>();
  for (const pool of armorPools) {
    const seen = new Set<string>();
    for (const g of pool) {
      if (g.armorSetId && !seen.has(g.armorSetId)) {
        seen.add(g.armorSetId);
        slotCount.set(g.armorSetId, (slotCount.get(g.armorSetId) ?? 0) + 1);
      }
    }
  }
  const formable = new Set<string>();
  for (const [id, n] of slotCount) if (n >= 2) formable.add(id);
  return formable;
}

/** Reforge budget for a piece, from the contract `enhance.json › reforge`
 *  (fallback: DEFAULT_RULES): N reforges for a 1★→6★ piece (`countByStar`, = its
 *  star), with a 6★ ascended (Singularity) piece getting `ascendedBonus` more
 *  (+3 → 9 total). The bonus is exclusive to 6★ Singularity items; lower-star
 *  ascension doesn't exist (ascension is a 6★-only mechanic). `ascended`
 *  defaults to the piece's own state; the reforge projection passes the state
 *  it projects to (`pieceReforgePlan`). Exported so non-solver surfaces (the
 *  Builds advice, the gear cards) read the same budget instead of re-deriving it. */
export function maxReforgesOf(piece: GearPiece, ascended = piece.ascended, rules: GameRules = DEFAULT_RULES): number {
  const star = piece.star ?? 0;
  const count = rules.reforge.countByStar[star] ?? star;
  return star === 6 && ascended ? count + rules.reforge.ascendedBonus : count;
}

/** Key of a sub in `ReforgeTickWeights`: stat + flat/percent, since the same
 *  stat can roll either way (`spd`, `eff`, `effRes`) and lands in a different
 *  CalcFinalStat bucket. */
export function reforgeTickKey(stat: string, percent: boolean): string {
  return percent ? `${stat}%` : stat;
}

/** CP added per unit of a sub's value (keyed by `reforgeTickKey`), when there
 *  is no priority to steer the reforge projection. */
export type ReforgeTickWeights = Record<string, number>;

/** Per-unit CP weight of every rollable sub: ΔCP of adding one ROLL_NORM-sized
 *  roll of it to the hero's CURRENT build (the `cpStatWeights` approach,
 *  routed like a real sub so % rolls go through the hero's base), divided by
 *  that norm, clamped ≥ 0. A stat already at its CP cap (CRC 100 %) weighs ~0. */
export function reforgeTickWeights(
  baseline: FinalStatsBaseline,
  scaling: ScalingMap,
  equipped: GearPiece[],
  game: GameData,
  cpEval: (s: FinalStats, oo: GearPiece | null) => number,
  ooparts: GearPiece | null,
): ReforgeTickWeights {
  const cp0 = cpEval(computeFinalStats(baseline, scaling, equipped, game), ooparts);
  const out: ReforgeTickWeights = {};
  for (const [stat, norm] of Object.entries(ROLL_NORMS)) {
    for (const percent of [false, true]) {
      const stats = computeFinalStatsPlusRoll(baseline, scaling, equipped, game, { stat, value: norm, percent });
      out[reforgeTickKey(stat, percent)] = Math.max(0, cpEval(stats, ooparts) - cp0) / norm;
    }
  }
  return out;
}

/** Predict the maximum-rolled state of a piece by distributing its
 *  remaining reforge attempts (`star − reforgeCount`) across substats:
 *  greedy by `weight × per-tick value`, respecting the per-sub LV6 cap
 *  and the total budget. Returns a CLONE — caller's original piece is
 *  untouched.
 *
 *  The weight is the user priority of the sub's stat. When the priority is
 *  uniformly zero it is `tickWeights` (CP per unit, `reforgeTickWeights`), or
 *  without them the sub's per-roll norm (`1 / ROLL_NORMS`): a tick is then
 *  worth its share of a max roll. Ties go to the larger normalized tick. The
 *  raw per-tick value is never compared across stats — 180 flat HP against
 *  4 % would always win.
 *
 *  REJECTS Talisman / EE pieces — their `subs` array is the gem-slot list
 *  (the parser stores resolved gems there, not rolled substats), and gems
 *  aren't reforgeable in-game (you swap them via the gem allocator). The
 *  caller in `prepareContext` already filters these slots out; this check
 *  is defense-in-depth so a future caller can't silently inflate gem values.
 *
 *  This is intentionally a HEURISTIC — the real game lets you re-roll
 *  individual ticks (orange) but we assume monotonic additions only. Good
 *  enough for "what's the best this piece can become?" previews. */
export function simulateReforges(
  piece: GearPiece,
  priority: Record<string, number>,
  maxReforgesOverride?: number,
  tickWeights?: ReforgeTickWeights,
  rules: GameRules = DEFAULT_RULES,
): GearPiece {
  if (piece.slot === "ooparts" || piece.slot === "exclusive") return piece;
  // `maxReforgesOverride` lets the reforge-mode preview impose the budget of the
  // state it projects to (`pieceReforgePlan`: the mode's, capped by the piece's
  // own — a 6★ that ascends goes to 9 though it isn't ascended yet).
  const maxReforges = maxReforgesOverride ?? maxReforgesOf(piece, piece.ascended, rules);
  const remaining = Math.max(0, maxReforges - piece.reforgeCount);
  if (remaining === 0 || piece.subs.length === 0) return piece;
  const prioritized = hasPriority(priority);
  const subs: RolledStat[] = piece.subs.map((s) => ({ ...s }));
  // Pre-compute per-sub scoring data; mutated in the loop as ticks accumulate.
  const meta = subs.map((s) => {
    const perTick = (s.ticks && s.ticks > 0) ? s.value / s.ticks : s.value;
    const norm = ROLL_NORMS[s.stat] ?? 100;
    const w = prioritized
      ? priority[STAT_TO_PRIORITY[s.stat] ?? s.stat] ?? 0
      : tickWeights
        ? tickWeights[reforgeTickKey(s.stat, s.percent)] ?? 0
        : 1 / norm;
    return { weighted: w * perTick, normTick: perTick / norm, perTick };
  });
  for (let i = 0; i < remaining; i++) {
    let bestIdx = -1;
    let bestW = -Infinity;
    let bestN = -Infinity;
    for (let j = 0; j < subs.length; j++) {
      const s = subs[j]!;
      // Per-sub tick cap: contract `enhance.json › reforge` (fallback:
      // DEFAULT_RULES) — LV6, beyond which the reforge UI accepts no tick.
      if ((s.ticks ?? 0) >= rules.reforge.maxTicksPerSub) continue;
      const m = meta[j]!;
      // Primary: weighted value. Secondary: normalized tick (subs the weight
      // can't separate, e.g. all at 0 CP once the useful ones are capped).
      if (m.weighted > bestW || (m.weighted === bestW && m.normTick > bestN)) {
        bestIdx = j; bestW = m.weighted; bestN = m.normTick;
      }
    }
    if (bestIdx === -1) break; // every sub capped
    const target = subs[bestIdx]!;
    const m = meta[bestIdx]!;
    target.value += m.perTick;
    target.ticks = (target.ticks ?? 0) + 1;
    target.reforgeTicks = (target.reforgeTicks ?? 0) + 1;
  }
  // Bump reforgeCount to the projected investment ceiling so the displayed
  // quality denominator matches (max = 14 base ticks + reforgeCount). Otherwise
  // the projection adds reforge ticks the captured count doesn't know about and
  // quality reads as an impossible >100% (e.g. 19/14). Some subs may cap at LV6
  // before the budget is spent, so `current` can still be < max (e.g. 19/23).
  return { ...piece, subs, reforgeCount: maxReforges };
}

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
const COMBO_BUDGET = 8_000_000;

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
function togetherScorer(floors: ReadonlyArray<{ score: (p: GearPiece) => number }>, pool: readonly GearPiece[]): (p: GearPiece) => number {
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

/** CP weight per user priority key = ΔCP from adding one ROLL_NORM-sized bump of
 *  that stat to a reference build (clamped ≥0). Lets SOLVE CP score gems by their
 *  CP impact instead of raw magnitude: without it the allocator grabs big-number
 *  dmg-reduce / flat gems that barely move CP over the atk / crit / pen gems that
 *  actually drive it (observed: a CP solve returning LESS CP than the equipped
 *  build because its gems were swapped for high-magnitude low-CP ones). Evaluated
 *  at `cur` so a stat already at its CP cap (e.g. CRC ~100%) gets ~0 weight on its
 *  own. Keyed by user priority keys so it drops straight into `scoreGemPool`. */
export function cpStatWeights(
  cur: FinalStats,
  cpEval: (s: FinalStats, oo: GearPiece | null) => number,
  ooparts: GearPiece | null,
): Record<string, number> {
  const cp0 = cpEval(cur, ooparts);
  const d = (patch: Partial<FinalStats>): number => Math.max(0, cpEval({ ...cur, ...patch }, ooparts) - cp0);
  return {
    atk: d({ atk: cur.atk + ROLL_NORMS.atk! }),
    def: d({ def: cur.def + ROLL_NORMS.def! }),
    hp:  d({ hp:  cur.hp  + ROLL_NORMS.hp! }),
    spd: d({ spd: cur.spd + ROLL_NORMS.spd! }),
    critRate: d({ critRate: cur.critRate + ROLL_NORMS.critRate! }),
    critDmg: d({ critDmg: cur.critDmg + ROLL_NORMS.critDmg! }),
    pen: d({ pen: cur.pen + ROLL_NORMS.pen! }),
    dmgUp: d({ dmgUp: cur.dmgUp + ROLL_NORMS.dmgUp! }),
    dmgReduce: d({ dmgReduce: cur.dmgReduce + ROLL_NORMS.dmgReduce! }),
    critDmgReduce: d({ critDmgReduce: cur.critDmgReduce + ROLL_NORMS.critDmgReduce! }),
    eff: d({ eff: cur.eff + ROLL_NORMS.eff! }),
    effRes: d({ effRes: cur.effRes + ROLL_NORMS.effRes! }),
  };
}

/** Relative `dmg` gain of one extra gem on the hero's CURRENT build — the
 *  filler key of `scoreGemPool` (`ScoreGemOptions.fillGain`). The damage model
 *  is `computeCheapRatings(…).dmg` (`dmgStat`, `dmgSec`, `noCrit`), the one the
 *  Builder's "DMG per 1 %" panel reads (`dmgTickGains`); the gem is routed like
 *  a sub (`computeFinalStatsPlusRoll`), as `reforgeTickWeights` does for CP. A
 *  stat outside the model gains 0, so does CHC at the cap, and CHC/CHD for a
 *  `noCrit` hero. */
export function gemDmgGains(
  baseline: FinalStatsBaseline,
  scaling: ScalingMap,
  equipped: GearPiece[],
  game: GameData,
  dmgStat: "atk" | "def" | "hp",
  dmgSec: readonly DmgRate[] | undefined,
  noCrit: boolean,
  target: DamageTarget | null = null,
  launch?: Launch,
): (stat: string, value: number, percent: boolean) => number {
  let dmg0: number | null = null;
  return (stat, value, percent) => {
    dmg0 ??= computeCheapRatings(computeFinalStats(baseline, scaling, equipped, game), dmgStat, dmgSec, noCrit, 1, 1, target, launch).dmg;
    if (dmg0 <= 0) return 0;
    const stats = computeFinalStatsPlusRoll(baseline, scaling, equipped, game, { stat, value, percent });
    return (computeCheapRatings(stats, dmgStat, dmgSec, noCrit, 1, 1, target, launch).dmg - dmg0) / dmg0;
  };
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
    const fair = Math.max(1, Math.floor(remaining ** (1 / slotsLeft)));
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

/* ─────────────────────────────────────────────────────────────────────────
 * Phase 4-6 — solveChunk
 * Cartesian enumeration over the chunk-partitioned outer loops, with
 * incremental set tracking for branch-and-prune. Each surviving combo runs
 * the gem sub-solver, composes finalStats, computes ratings, applies
 * stat/rating filters, and pushes into a fixed-size top-K min-heap.
 * ───────────────────────────────────────────────────────────────────────── */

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
function variantSignature(b: SolveBuild): string {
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

/** One heap per rating column. */
const columnHeaps = (k: number): Record<(typeof RATING_COLUMNS)[number], TopKHeap> => {
  const of = (by: RankKey) => new TopKHeap(k, by, TALISMAN_VARIANTS_KEPT);
  return { hps: of("hps"), ehp: of("ehp"), ehps: of("ehps"), dmg: of("dmg"), dmgs: of("dmgs") };
};

export interface SolveChunkResult {
  builds: SolveBuild[];
  /** The best builds of each rating column (`RATING_COLUMNS`) that aren't in
   *  `builds`, in no order; empty in SOLVE CP. See `mergeResults`. */
  columnBuilds: SolveBuild[];
  permutations: number;
  searched: number;
  /** Complete armor loadouts that met the set plans but were rejected only by
   *  "Allow broken sets" off (a set left incomplete). With `permutations` 0
   *  it tells the Builder why the solve came back empty though no slot is. */
  brokenSetsRejected: number;
}

/** Shared zero-ratings placeholder for the SOLVE-CP deferred-ratings path.
 *  Never inspected (the defer flag guarantees no rating-keyed filter reads it)
 *  and overwritten by `finalizeBuilds` for the top-N, so a single shared frozen
 *  instance is safe across every combo. */
const PLACEHOLDER_RATINGS: CheapRatings = Object.freeze({
  hps: 0, ehp: 0, ehps: 0, dmg: 0, dmgs: 0, mcd: 0, mcds: 0, dmgh: 0,
});

export interface SolveChunkOptions {
  /** Called whenever a combo is visited (before any pruning). Returns
   *  `false` to abort the loop (e.g. cancelled by the orchestrator). */
  shouldContinue?: () => boolean;
  /** Called whenever counters meaningfully change for progress reporting.
   *  The worker debounces this into ~100ms postMessage cadence. */
  onTick?: (permutations: number, searched: number) => void;
  /** Optional yield-to-event-loop hook. Without it, `solveChunk` runs
   *  fully synchronously and the worker's `cancel` message stays queued
   *  until the loop completes (mid-solve cancel doesn't interrupt).
   *  Workers pass a MessageChannel-based yield (~0.1ms per yield) so the
   *  message queue drains at every tick boundary. After awaiting, the
   *  tick re-checks `shouldContinue` to honor a cancel that arrived
   *  during the drain. */
  yieldToEvents?: () => Promise<void>;
  /** Per-N work units (leaf combos + boots-depth armor nodes) to invoke
   *  onTick / shouldContinue / yield. Counting boots nodes too keeps Cancel
   *  responsive in heavily-pruned subtrees where few combos reach the leaf. */
  tickEvery?: number;
  /** Entries `ServedGemMemo` keeps (default: this chunk's share, `gemMemoLimitOf`). Changes the
   *  memory and the speed, never the builds. */
  gemMemoLimit?: number;
}

/** Enumerate the chunk-partitioned cartesian, scoring + filtering each
 *  surviving combo into the top-K heap. Async to allow periodic yielding
 *  to the worker's event loop — without that, the synchronous loop would
 *  block message processing and Cancel wouldn't fire until the chunk
 *  completes. */
export async function solveChunk(
  ctx: SolveContext,
  chunkIndex: number,
  chunkCount: number,
  topK: number,
  options: SolveChunkOptions = {},
): Promise<SolveChunkResult> {
  const { req, pools, baseline, scaling, ee, chaos, gemDeltaByTalismanSlots, gemAllocByTalismanSlots,
          scoredGems, setPlans, allowBrokenSets, skills, starMeta, dmgStat, dmgSec, noCrit, skillFactor, turnFactor, target, launch } = ctx;
  const { mode, filters, game } = req;
  const rules = gameRulesOf(game);
  // EE gem-slot count is constant per solve (same EE piece across every combo).
  const eeSlots = gemSlotsOf(ee, rules);
  const heap = new TopKHeap(topK, mode, TALISMAN_VARIANTS_KEPT);
  // SOLVE CP has no rating in the loop (`deferRatings`): CP alone ranks it.
  const columns = mode === "cp" ? null : columnHeaps(Math.min(topK, COLUMN_KEPT));
  const tickEvery = options.tickEvery ?? 4096;

  // Crit-cap gem strategy: when the user prioritized critRate AND the pool holds
  // crit gems, the per-combo allocation REACHES the 100% CHC cap first (crit
  // gems), then fills by priority. Gated here once per solve so non-crit
  // builds never enter the slow path. `critRate` is the canonical priority key
  // (post stat-key unification — priority/FinalStats share the engine names).
  const hasCritGems = scoredGems.some((g) => g.stat === "critRate" && g.score > 0);
  const wantCritCap = (filters.priority.critRate ?? 0) > 0 && hasCritGems;

  // Memo for the per-combo cap-aware gem allocations. Both allocators are
  // pure in (scored pool, slot counts, preGemCrc); the pool and EE slot count
  // are solve constants and talismanSlots ∈ {4,5}, so the result depends only
  // on (talismanSlots, preGemCrc) — and preGemCrc (a round1'd composed CHC
  // minus a per-variant constant) takes a handful of distinct values across
  // millions of combos. Without this, every wantCritCap combo re-ran the
  // allocator (fresh arrays + a full pool walk) just to rebuild an allocation
  // it had already produced. Key = raw preGemCrc + a variant offset (floats
  // compare exactly in a Map; the offset is far above any reachable CHC so
  // the 4/5-slot variants can't collide). The two allocators never share a
  // solve (`wantCritCap` is constant per run), so one cache serves both.
  // `isDefault`: the allocation is the solve's default one, nothing to recompose.
  const capAllocCache = new Map<number, GemAllocation & { isDefault: boolean }>();

  // Partition — the flattened index of the outer loops (weapon × helmet, one
  // level deeper while that leaves fewer than PARTITION_BALANCE_FACTOR units
  // per chunk; see `partitionDepthOf`). Unit `u` belongs to chunk
  // `u % chunkCount`: the chunks walk disjoint subtrees, so nothing below the
  // partition level is done twice and the counters sum to the mono-chunk ones.
  const { weapon: weapons, helmet: helmets, armor: armors, gloves: glovesPool, boots: bootsPool, accessory: accessories, ooparts: talismans } = pools;
  /** What each talisman of the pool gets by default (its slots, the gems). */
  const talismanGems = talismans.map((t) => {
    const slots = gemSlotsOf(t, rules);
    return { slots, delta: gemDeltaByTalismanSlots.get(slots) ?? null, alloc: gemAllocByTalismanSlots.get(slots) ?? { talisman: [], ee: [] } };
  });
  const partitionDepth = partitionDepthOf(
    [weapons.length, helmets.length, armors.length, glovesPool.length, bootsPool.length], chunkCount);
  const mine = (unit: number): boolean => chunkCount <= 1 || unit % chunkCount === chunkIndex;

  // Set counts incrementally tracked as we descend the armor slots.
  const setCount = new Map<string, number>();

  // Hoist the `pieces` array — same slot order every combo, mutated in
  // place to avoid 10M+ allocations through the inner loop. Length is
  // fixed (7 without EE, 8 with) and EE sits at index 7 forever.
  const piecesLen = ee ? 8 : 7;
  const pieces: GearPiece[] = new Array(piecesLen);
  if (ee) pieces[7] = ee;

  // Typed buckets (`BucketArray`, see composeBuild.ts). Every piece's
  // contribution is resolved once into (index, value) pairs, then one running
  // bucket per depth: `prefix[d]` = the pieces of depths 0..d folded in slot
  // order, a clone of `prefix[d - 1]` plus the piece of depth d — so an
  // accessory node adds one piece instead of re-summing six. The talisman loop
  // starts each combo from `prefix[5]` and tops up with the talisman, the EE,
  // the gem delta and the set bonuses: the order of `computeFinalStatsFromPrefix`,
  // hence the same sheet bit for bit. Talisman and EE carry two variants: with
  // their socketed gems (no override) and without (an override replaces them).
  const addsOfPool = (pool: GearPiece[]): BucketAdds[] => pool.map((p) => pieceBucketAdds(p, false));
  const weaponAdds = addsOfPool(weapons), helmetAdds = addsOfPool(helmets), armorAdds = addsOfPool(armors);
  const glovesAdds = addsOfPool(glovesPool), bootsAdds = addsOfPool(bootsPool), accessoryAdds = addsOfPool(accessories);
  const talismanAdds = talismans.map((p) => [pieceBucketAdds(p, false), pieceBucketAdds(p, true)] as const);
  const eeAdds = ee ? [pieceBucketAdds(ee, false), pieceBucketAdds(ee, true)] as const : null;
  // The solve's Chaos pieces, the same in every combo (no gem slot).
  const chaosAdds = chaos.map((p) => pieceBucketAdds(p, false));
  const prefix = Array.from({ length: 6 }, () => new Float64Array(BUCKET_ARRAY_LENGTH));
  const prefixAcc = prefix[5]!;
  const comboBuckets = new Float64Array(BUCKET_ARRAY_LENGTH);
  // Allocations serving the stat minimums, and the adds of the gem deltas
  // (bounded, see `servedGemMemo.ts`).
  const gemMemo = new ServedGemMemo(options.gemMemoLimit ?? gemMemoLimitOf(chunkCount));
  // The armor pieces of the current loadout — set bonuses depend on them
  // alone (only helmet / armor / gloves / boots carry an `armorSetId`), so they
  // are computed once per boots node, not per accessory.
  const armorQuad: GearPiece[] = new Array(4);
  // Loop state the composer reads: the talisman index and the set bonuses.
  let curTalisman = 0;
  let curSetAdds: BucketAdds = setBonusBucketAdds([]);
  // Team context: the main stats of the Talismans the other members retain
  // (`req.teamTalismanBuffs`), resolved once per Talisman of the pool into
  // what they add over its own main (`teamBuffBucketAdds`: per stat,
  // max(team, own) on the sheet — a Talisman main doesn't stack). Applied
  // last by `fillCombo`, so every sheet of the loop counts them — bounds,
  // Score, ratings, the crit-cap gem logic —, but the CP (`cpOf`).
  const teamBuffs = req.teamTalismanBuffs ?? [];
  const teamTopUps = teamBuffs.length > 0 ? talismans.map((t) => teamBuffBucketAdds(teamBuffs, t)) : null;
  // Revenge, Patience, Swiftness (`lostHpSetBuffs`): never in the sheet the
  // loop scores and filters (the plain one, as the game's). Their buffs at
  // 50 % HP, resolved once per boots node, give an admitted build its
  // `halfHp` stats, the Optimizer's « @50% » columns.
  let curHalfHpAdds: BucketAdds | null;
  // The sheet of the loop isn't the CP's (team buffs): the CP recomposes the
  // combo without them (`cpOf`).
  const cpBuckets = teamTopUps ? new Float64Array(BUCKET_ARRAY_LENGTH) : null;
  /** Fill `arr` for the current combo with gem `delta` (`null` / `undefined`
   *  = no override: the talisman's and EE's socketed gems), without the team
   *  buffs. */
  const fillOwn = (arr: Float64Array, delta: GemOverride | null | undefined): void => {
    arr.set(prefixAcc);
    const variant = delta ? 1 : 0;
    applyBucketAdds(arr, talismanAdds[curTalisman]![variant]);
    if (eeAdds) applyBucketAdds(arr, eeAdds[variant]);
    for (const a of chaosAdds) applyBucketAdds(arr, a);
    if (delta) applyBucketAdds(arr, gemMemo.addsOf(delta));
    applyBucketAdds(arr, curSetAdds);
  };
  /** Fill `comboBuckets` for the current combo with gem `delta`, the team
   *  buffs included. */
  const fillCombo = (delta: GemOverride | null | undefined): void => {
    fillOwn(comboBuckets, delta);
    if (teamTopUps) applyBucketAdds(comboBuckets, teamTopUps[curTalisman]!);
  };
  /** The current combo's sheet with gem `delta`. */
  const composeCombo = (delta: GemOverride | null | undefined): FinalStats => {
    fillCombo(delta);
    return finalStatsFromBucketArray(baseline, scaling, comboBuckets);
  };
  /** The stats the lost-HP sets of the current combo change at 50 % HP
   *  (`SolveBuild.halfHp`): its sheet `fs` (gem `delta`) plus their buffs. */
  const halfHpOf = (fs: FinalStats, delta: GemOverride | null | undefined, adds: BucketAdds): SolveBuild["halfHp"] | null => {
    fillCombo(delta);
    applyBucketAdds(comboBuckets, adds);
    const half = finalStatsFromBucketArray(baseline, scaling, comboBuckets);
    const out: NonNullable<SolveBuild["halfHp"]> = {};
    for (const k of ["atk", "def", "spd"] as const) if (half[k] !== fs[k]) out[k] = half[k];
    return Object.keys(out).length > 0 ? out : null;
  };
  /** The in-game CP of the current combo, `fs` being its sheet with gem
   *  `delta`. The client's `CalcBattlePower` reads the hero's own sheet,
   *  without the other members' Talisman buffs: in team context the combo is
   *  recomposed without them (same additions, same order: the CP a plain solve gives). */
  const cpOf = (fs: FinalStats, delta: GemOverride | null | undefined, talisman: GearPiece): number => {
    if (!cpBuckets) return cpEval(fs, talisman);
    fillOwn(cpBuckets, delta);
    return cpEval(finalStatsFromBucketArray(baseline, scaling, cpBuckets), talisman);
  };

  // Pre-extracted rating-filter specs (avoid `for...in` on `filters.ratingFilters`
  // per combo — typically 0-3 specs).
  const statFilterSpecs = compileFilterSpecs(filters.statFilters);
  // Stat filter minimums are served before the priority (slow path, entered
  // only once a combo fails `passesSpecs`). The gem allocation follows the
  // priority alone: with `atk ≥ 12 000` and a priority elsewhere, the hero's
  // socketed ATK gems gave way to the priority's gems and every combo fell
  // under the bound. A combo that misses a minimum with gems applied is
  // re-allocated by `allocateGemsServingMins` (the gems of the stats short on
  // the gemless sheet first, then the usual rule), recomposed when that
  // allocation differs and retested; failing that, retested with the pieces'
  // socketed gems, kept with an empty allocation ("keep the piece's gems").
  // SOLVE CP without a priority keeps its CP allocation and gets only the
  // socketed fallback.
  const hasMinSpec = statFilterSpecs.some((sp) => sp.min > -Infinity);
  // SOLVE CP without a priority: the gems were allocated by marginal CP
  // (`allocateGemsByCp`, see `precomputeContext`).
  const cpGemAlloc = mode === "cp" && !hasPriority(filters.priority);
  const serveMinsByAlloc = !cpGemAlloc;
  const gemGain = (g: ScoredGem): number => rollGainOnSheet(scaling, STAT_TO_PRIORITY[g.stat] ?? g.stat, g.value, g.percent);
  // `gemMemo` holds the serving allocations — a trie of integer keys: the variant and
  // pre-gem CHC (`capAllocCache`'s key), then one level per minimum missed on
  // the gemless sheet (`spec index × 2^21 + shortfall` in the stat's unit,
  // rounded up). One minimum takes few distinct shortfalls, so most combos
  // find their allocation made; several multiply them, hence the bound.
  // `FinalStats` axes of the min bounds, and whether a gem delta feeds one of
  // them (`STAT_TO_PRIORITY`, as `allocateGemsServingMins` maps a gem to a
  // bound) — else the gemless sheet has the same values there as `fs`.
  const minSpecKeys = new Set(statFilterSpecs.filter((sp) => sp.min > -Infinity).map((sp) => sp.key));
  const touchesMinAxis = (d: GemOverride): boolean => {
    for (const k in d.flat) if (minSpecKeys.has(STAT_TO_PRIORITY[k] ?? k)) return true;
    for (const k in d.pct) if (minSpecKeys.has(STAT_TO_PRIORITY[k] ?? k)) return true;
    return false;
  };
  const serveMinFilters = (
    fs: FinalStats,
    talismanSlots: number,
    preGemCrc: number,
    appliedDelta: GemOverride,
  ): { fs: FinalStats; alloc: { talisman: number[]; ee: number[] }; delta: GemOverride | undefined } | null => {
    const fsRec = fs as unknown as Record<string, number>;
    // Only a `max` bound failed: the gems that serve it are out of scope.
    let missed = false;
    for (let i = 0; i < statFilterSpecs.length; i++) {
      const sp = statFilterSpecs[i]!;
      const v = fsRec[sp.key];
      if (typeof v === "number" && v < sp.min) { missed = true; break; }
    }
    if (!missed) return null;
    if (serveMinsByAlloc) {
      // The serving allocation starts from no gem at all, so the shortfalls are
      // measured on the sheet WITHOUT gems. Measured with the applied gems, a
      // stat they already fed came out short by their worth (one ATK gem in
      // the priority's allocation, a bound needing four: three placed, the
      // bound still missed); a bound met only thanks to them is served too.
      // Same sheet as `fs` when the applied delta touches no bound's axis.
      const bare = touchesMinAxis(appliedDelta)
        ? composeCombo(NO_GEMS) as unknown as Record<string, number>
        : fsRec;
      let node = gemMemo.root(talismanSlots * 1_000_000 + preGemCrc);
      for (let i = 0; i < statFilterSpecs.length; i++) {
        const sp = statFilterSpecs[i]!;
        const v = bare[sp.key];
        if (typeof v !== "number" || !(v < sp.min)) continue;
        node = gemMemo.child(node, i * SHORTFALL_KEY_STRIDE + shortfallSteps(sp.key, sp.min - v));
      }
      if (!node.alloc) {
        // Largest shortfall in proportion of its bound first.
        const mins: Array<GemMinNeed & { ratio: number }> = [];
        for (const sp of statFilterSpecs) {
          const v = bare[sp.key];
          if (typeof v !== "number" || !(v < sp.min)) continue;
          const shortfall = shortfallSteps(sp.key, sp.min - v) * shortfallUnit(sp.key);
          mins.push({ stat: sp.key, shortfall, gainOf: gemGain, ratio: shortfall / (Math.abs(sp.min) || 1) });
        }
        mins.sort((a, b) => b.ratio - a.ratio);
        node.alloc = allocateGemsServingMins(scoredGems, talismanSlots, eeSlots, mins, preGemCrc, wantCritCap);
      }
      const served = node.alloc;
      if (served.delta && !gemDeltaEquals(served.delta, appliedDelta)) {
        const servedFs = composeCombo(served.delta);
        if (passesSpecs(servedFs, statFilterSpecs)) return { fs: servedFs, alloc: served.alloc, delta: served.delta };
      }
    }
    const socketed = composeCombo(undefined);
    return passesSpecs(socketed, statFilterSpecs) ? { fs: socketed, alloc: { talisman: [], ee: [] }, delta: undefined } : null;
  };
  const ratingFilterSpecs = compileFilterSpecs(filters.ratingFilters);
  // CP filter is separate so we can skip it cheaply in SOLVE mode when no CP
  // filter is set (CP is null there until finalize). When a CP filter IS set
  // we apply it in the loop even in score mode (see the hot-loop note): a
  // filter deferred to finalize evicts valid builds that ranked just outside
  // the top-K-by-score heap, silently under-returning the result set.
  const cpFilter = filters.ratingFilters.cp;
  // In SOLVE CP the heap orders by CP, not by the cheap ratings, so the ratings
  // are only needed for the top-N display + any rating-BAND filter. When no
  // rating-band filter is set (score-only specs don't count — Score derives
  // from FinalStats, not the ratings), defer the 8 ratings products to
  // `finalizeBuilds` (top-N only), mirroring how SOLVE defers CP. Removes the
  // per-combo ratings pass across millions of CP combos.
  const deferRatings = mode === "cp" && !ratingFilterSpecs.some((sp) => sp.key !== "score");
  // CP hot-loop evaluator — captures the constant star/skill/EE/fusion bonuses
  // ONCE so each combo's CP is just the stat-dependent math (no per-combo
  // `CpArgs` allocation, no constant re-derivation). Bit-identical to
  // `calcBattlePower` (see cp.ts `makeCpEvaluator`).
  const cpEval = makeCpEvaluator({
    showUIStar: starMeta.showUIStar,
    starPlus: starMeta.starPlus,
    skills,
    ee,
    fused: starMeta.fused,
  });
  // Upg filter has the same recall hazard: it can't be a hot-loop FilterSpec
  // (it needs the hero's current loadout), but deferring it to finalize drops
  // heap survivors a posteriori, evicting valid builds that ranked just
  // outside top-K. So when an upg filter is set we resolve the equipped set
  // up front and apply the filter IN the loop, before the build competes for
  // a heap slot.
  const upgFilter = filters.ratingFilters.upg;
  const equippedUids = new Set<string>();
  if (upgFilter) {
    for (const g of req.inventory.gear) {
      if (g.equippedBy === req.heroUid) equippedUids.add(g.uid);
    }
  }
  const emptiedWorn = emptiedWornCount(req);

  // Required-set feasibility at each armor depth — used for mid-tree prune.
  // At depth D (D armor slots iterated), remaining = 4 - D. The subtree is
  // pruned only when NO plan is still reachable (OR semantics). At remaining 0
  // (boots leaf) this is exactly the build-valid test (a plan needing 0 more
  // pieces is fully satisfied). See setPlans.ts `setsFeasible`.
  // Armor slots a piece fills — fewer when some are left empty.
  const filledArmorSlots = 4 - ["helmet", "armor", "gloves", "boots"].filter((sl) => req.filters.options.emptySlots?.includes(sl)).length;
  const checkSetsFeasible = (remainingSlots: number): boolean => {
    if (!setsFeasible(setPlans, setCount, remainingSlots)) return false;
    // "No broken sets" is a leaf-only constraint: a singleton at mid-depth may
    // still pair up in a later armor slot, so we only reject the complete
    // 4-armor loadout (remainingSlots === 0) where the tally is final.
    if (!allowBrokenSets && remainingSlots === 0 && !allSetsComplete(setCount, filledArmorSlots)) {
      brokenSetsRejected++;
      return false;
    }
    return true;
  };

  let brokenSetsRejected = 0;
  let permutations = 0;
  let searched = 0;
  // Tick heartbeat — incremented at every talisman leaf AND every boots-depth
  // node. The leaf-only counter starved the message queue when the armor
  // cartesian was massively rejected below boots (set feasibility / no-broken-
  // sets): an N⁴ armor walk with no surviving leaf never ticked, so a Cancel
  // could sit unprocessed for seconds. Boots-depth counting bounds the gap
  // between ticks by the (much smaller) N³ helmet×armor×gloves product.
  let steps = 0;
  let aborted = false;

  const tick = async (): Promise<boolean> => {
    options.onTick?.(permutations, searched);
    if (options.shouldContinue && !options.shouldContinue()) {
      aborted = true;
      return false;
    }
    if (options.yieldToEvents) {
      await options.yieldToEvents();
      // Re-check after the drain — cancel may have fired during the yield.
      if (options.shouldContinue && !options.shouldContinue()) {
        aborted = true;
        return false;
      }
    }
    return true;
  };

  for (let wi = 0; wi < weapons.length; wi++) {
    if (aborted) break;
    const weapon = weapons[wi]!;
    pieces[0] = weapon;
    prefix[0]!.fill(0);
    applyBucketAdds(prefix[0]!, weaponAdds[wi]!);
    for (let hi = 0; hi < helmets.length; hi++) {
      if (aborted) break;
      const u1 = wi * helmets.length + hi;
      if (partitionDepth === 2 && !mine(u1)) continue;
      const helmet = helmets[hi]!;
      if (helmet.armorSetId) incSet(setCount, helmet.armorSetId);
      // After helmet (depth 1): 3 armor slots remaining.
      if (!checkSetsFeasible(3)) {
        if (helmet.armorSetId) decSet(setCount, helmet.armorSetId);
        continue;
      }
      pieces[1] = helmet;
      armorQuad[0] = helmet;
      prefix[1]!.set(prefix[0]!);
      applyBucketAdds(prefix[1]!, helmetAdds[hi]!);
      for (let ai = 0; ai < armors.length; ai++) {
        if (aborted) break;
        const u2 = u1 * armors.length + ai;
        if (partitionDepth === 3 && !mine(u2)) continue;
        const armor = armors[ai]!;
        if (armor.armorSetId) incSet(setCount, armor.armorSetId);
        if (!checkSetsFeasible(2)) {
          if (armor.armorSetId) decSet(setCount, armor.armorSetId);
          continue;
        }
        pieces[2] = armor;
        armorQuad[1] = armor;
        prefix[2]!.set(prefix[1]!);
        applyBucketAdds(prefix[2]!, armorAdds[ai]!);
        for (let gi = 0; gi < glovesPool.length; gi++) {
          if (aborted) break;
          const u3 = u2 * glovesPool.length + gi;
          if (partitionDepth === 4 && !mine(u3)) continue;
          const gloves = glovesPool[gi]!;
          if (gloves.armorSetId) incSet(setCount, gloves.armorSetId);
          if (!checkSetsFeasible(1)) {
            if (gloves.armorSetId) decSet(setCount, gloves.armorSetId);
            continue;
          }
          pieces[3] = gloves;
          armorQuad[2] = gloves;
          prefix[3]!.set(prefix[2]!);
          applyBucketAdds(prefix[3]!, glovesAdds[gi]!);
          for (let bi = 0; bi < bootsPool.length; bi++) {
            if (aborted) break;
            if (partitionDepth === 5 && !mine(u3 * bootsPool.length + bi)) continue;
            const boots = bootsPool[bi]!;
            // Heartbeat at boots depth (see `steps`) — placed BEFORE incSet so
            // a break here leaves the set tally consistent (gloves' decSet
            // still runs on the way out).
            if (++steps % tickEvery === 0 && !(await tick())) break;
            if (boots.armorSetId) incSet(setCount, boots.armorSetId);
            if (!checkSetsFeasible(0)) {
              if (boots.armorSetId) decSet(setCount, boots.armorSetId);
              continue;
            }
            pieces[4] = boots;
            armorQuad[3] = boots;
            prefix[4]!.set(prefix[3]!);
            applyBucketAdds(prefix[4]!, bootsAdds[bi]!);
            // Set bonuses depend only on the armor pieces' `armorSetId`, so
            // they're invariant across the accessory and talisman loops:
            // computed and resolved ONCE per boots node. Same pieces in the
            // same order as a per-combo recompute, same output.
            curSetAdds = setBonusBucketAdds(computeSetBonuses(armorQuad, game?.sets ?? null));
            curHalfHpAdds = lostHpSetBuffs(armorQuad, game?.sets ?? null, SIMULATED_HP_FRACTION).length > 0
              ? lostHpBucketAdds(armorQuad, game?.sets ?? null, SIMULATED_HP_FRACTION)
              : null;
            for (let ci = 0; ci < accessories.length; ci++) {
              if (aborted) break;
              pieces[5] = accessories[ci]!;
              // Prefix buckets — the 6 invariant pieces (weapon..accessory):
              // the boots bucket plus the accessory, cloned per combo by
              // `fillCombo`.
              prefixAcc.set(prefix[4]!);
              applyBucketAdds(prefixAcc, accessoryAdds[ci]!);
              for (let ti = 0; ti < talismans.length; ti++) {
                const talisman = talismans[ti]!;
                permutations++;
                if (++steps % tickEvery === 0 && !(await tick())) break;
                pieces[6] = talisman;
                curTalisman = ti;

                // Pre-aggregated gem delta lookup — O(1), no per-combo
                // gem resolve. `null` delta = no priority set → no override,
                // talisman+EE pieces contribute their currently-socketed
                // gems via their `subs` (correct in-game-equivalent stats).
                const { slots: talismanSlots, delta: gemDelta, alloc } = talismanGems[ti]!;
                let gemAlloc = alloc;
                let appliedDelta = gemDelta;

                // Gem cap handling (slow path). The precomputed default delta is
                // CHC-blind, so it neither guarantees the crit cap nor avoids
                // overshooting it. The pre-gem CHC for THIS combo is the
                // composed CHC minus the default gem crc contribution — on the
                // UNBOUNDED CHC: the sheet's is clamped at 100. Crit rate is
                // purely additive (no scaling compounding), so it is read on
                // the buckets filled with the default gems (`critRateUncappedOf`,
                // the sheet's own expression) and the sheet is composed ONCE,
                // with the allocation that wins below.
                fillCombo(gemDelta);
                const defaultCrcGem = gemDelta?.pct?.critRate ?? 0;
                const crcUncapped = critRateUncappedOf(baseline, comboBuckets);
                // The sheet of the winning allocation, when it isn't the default
                // one still sitting in `comboBuckets`.
                let fs: FinalStats | null = null;
                // The gem delta `fs` was composed with (the CP recomposes it
                // without the team buffs, `cpOf`).
                let fsDelta: GemOverride | null | undefined = gemDelta;
                // CP of the current `fs`, when the CP-alloc arbitration below
                // already computed it (reset whenever `fs` changes after it).
                let knownCp: number | null = null;
                if (wantCritCap) {
                  // User prioritized crc → REACH the 100% cap with crit gems
                  // first, then fill the rest by priority. Recompose only when
                  // the cap-aware allocation actually differs from the default
                  // greedy (it often won't, when crit gems already rank high).
                  const preGemCrc = crcUncapped - defaultCrcGem;
                  const cacheKey = talismanSlots * 1_000_000 + preGemCrc;
                  let reached = capAllocCache.get(cacheKey);
                  if (!reached) {
                    const a = allocateGemsReachingCap(scoredGems, talismanSlots, eeSlots, preGemCrc);
                    reached = { ...a, isDefault: gemDeltaEquals(a.delta, gemDelta) };
                    capAllocCache.set(cacheKey, reached);
                  }
                  if (!reached.isDefault) {
                    fs = composeCombo(reached.delta ?? undefined);
                    fsDelta = reached.delta ?? undefined;
                    gemAlloc = reached.alloc;
                    appliedDelta = reached.delta;
                  }
                } else if (crcUncapped > CRC_OVERSHOOT_CEIL && defaultCrcGem > 0) {
                  // No crc priority (e.g. SOLVE CP raw-gem fallback): just avoid
                  // overshoot. `crcUncapped > 102` ⟺ ≥1 crit gem landed past the cap;
                  // reallocate this combo's pre-gem CHC so wasted crit gems
                  // become useful non-crit ones. Untriggered combos pay nothing.
                  const preGemCrc = crcUncapped - defaultCrcGem;
                  const cacheKey = talismanSlots * 1_000_000 + preGemCrc;
                  let capped = capAllocCache.get(cacheKey);
                  if (!capped) {
                    const a = allocateGemsCapped(scoredGems, talismanSlots, eeSlots, preGemCrc);
                    capped = { ...a, isDefault: gemDeltaEquals(a.delta, gemDelta) };
                    capAllocCache.set(cacheKey, capped);
                  }
                  // Mirror the cap-reaching path: when the capped allocation
                  // lands on the exact same delta as the default greedy, the
                  // recompose would be a bit-identical no-op — skip it.
                  if (!capped.isDefault) {
                    // SOLVE CP without a priority: the default allocation is the
                    // marginal-CP one (`allocateGemsByCp`), the capped one walks
                    // the linear CP-weight order — it can lose CP (Astei: up to
                    // 14 324 on one build). Keep whichever composes to the
                    // higher CP (a tie keeps the default) — the only case that
                    // composes both sheets.
                    let keepDefault = false;
                    if (cpGemAlloc) {
                      const defaultFs = finalStatsFromBucketArray(baseline, scaling, comboBuckets);
                      const cappedFs = composeCombo(capped.delta ?? undefined);
                      const defaultCp = cpOf(defaultFs, gemDelta, talisman);
                      const cappedCp = cpOf(cappedFs, capped.delta ?? undefined, talisman);
                      keepDefault = cappedCp <= defaultCp;
                      knownCp = keepDefault ? defaultCp : cappedCp;
                      fs = keepDefault ? defaultFs : cappedFs;
                    }
                    if (!keepDefault) {
                      fs ??= composeCombo(capped.delta ?? undefined);
                      fsDelta = capped.delta ?? undefined;
                      gemAlloc = capped.alloc;
                      appliedDelta = capped.delta;
                    }
                  }
                }
                if (!fs) fs = finalStatsFromBucketArray(baseline, scaling, comboBuckets);

                if (!passesSpecs(fs, statFilterSpecs)) {
                  // A missed minimum with gems applied: serve it (see
                  // `serveMinFilters`), else drop the combo as before.
                  if (!appliedDelta || !hasMinSpec) continue;
                  const served = serveMinFilters(fs, talismanSlots, crcUncapped - defaultCrcGem, appliedDelta);
                  if (!served) continue;
                  fs = served.fs;
                  fsDelta = served.delta;
                  gemAlloc = served.alloc;
                  knownCp = null;
                }

                // Ratings deferred in SOLVE CP with no rating-band filter — the
                // placeholder rides the heap and `finalizeBuilds` computes the
                // real ratings for the top-N only. `passesRatingSpecs` only ever
                // reads `score` here when deferred (the defer flag guarantees no
                // rating-keyed spec), so the zero placeholder is never inspected.
                const ratings = deferRatings ? PLACEHOLDER_RATINGS : computeCheapRatings(fs, dmgStat, dmgSec, noCrit, skillFactor, turnFactor, target, launch);
                const score = computeScore(fs, filters.priority);

                if (!passesRatingSpecs(ratings, score, ratingFilterSpecs)) continue;

                // CP: hot-path in SOLVE CP (it's the sort key). In SOLVE mode
                // it's normally deferred to finalize (only needed for the
                // top-N display), BUT when a CP filter is active we must
                // compute + apply it here — deferring the filter to finalize
                // would let the heap fill with top-K-by-score builds and then
                // drop the ones failing CP, evicting CP-passing builds that
                // ranked just outside top-K (recall loss / under-return).
                let cp: number | null = null;
                if (mode === "cp" || cpFilter) {
                  cp = knownCp ?? cpOf(fs, fsDelta, talisman);
                  if (cpFilter && !inMinMax(cp, cpFilter)) continue;
                }

                // Upg filter applied in-loop (see equippedUids note above) so
                // the heap only holds builds that satisfy it — finalize still
                // recomputes upg for display, but the constraint is enforced
                // here so valid builds aren't evicted by soon-to-be-dropped
                // higher-ranked ones.
                if (upgFilter) {
                  let upg = emptiedWorn;
                  for (let i = 0; i < piecesLen; i++) {
                    const uid = pieces[i]!.uid;
                    if (uid && !equippedUids.has(uid)) upg++;
                  }
                  if (!inMinMax(upg, upgFilter)) continue;
                }

                searched++;
                // Ranked too low for every heap — the common case once they
                // are full, decided before anything is allocated (`push`
                // settles the ties).
                if ((mode === "cp" ? cp! : score) < heap.floor && !(columns
                  && (ratings.hps >= columns.hps.floor || ratings.ehp >= columns.ehp.floor || ratings.ehps >= columns.ehps.floor
                    || ratings.dmg >= columns.dmg.floor || ratings.dmgs >= columns.dmgs.floor))) continue;
                // Snapshot pieces UIDs into a fresh array — heap holds the
                // survivor and we can't keep mutating `pieces` shared ref.
                const pieceUids = ee
                  ? [pieces[0]!.uid, pieces[1]!.uid, pieces[2]!.uid, pieces[3]!.uid,
                     pieces[4]!.uid, pieces[5]!.uid, ee.uid, pieces[6]!.uid]
                  : [pieces[0]!.uid, pieces[1]!.uid, pieces[2]!.uid, pieces[3]!.uid,
                     pieces[4]!.uid, pieces[5]!.uid, pieces[6]!.uid];
                // Team context, SOLVE: `finalizeBuilds` can't rebuild the CP
                // from the stored sheet (it counts the team buffs),
                // so the CP of a build that can enter a heap is computed here.
                if (cp === null && cpBuckets) cp = cpOf(fs, fsDelta, talisman);
                const halfHp = curHalfHpAdds ? halfHpOf(fs, fsDelta, curHalfHpAdds) : null;
                const build: SolveBuild = {
                  pieceUids,
                  gemAllocation: gemAlloc,
                  finalStats: fs,
                  ratings,
                  score,
                  cp,
                  upg: 0, // filled by finalizeBuilds (after top-N selection)
                  ...(halfHp ? { halfHp } : {}),
                };
                heap.push(build);
                if (columns) for (const by of RATING_COLUMNS) columns[by].push(build);
              }
            }
            if (boots.armorSetId) decSet(setCount, boots.armorSetId);
          }
          if (gloves.armorSetId) decSet(setCount, gloves.armorSetId);
        }
        if (armor.armorSetId) decSet(setCount, armor.armorSetId);
      }
      if (helmet.armorSetId) decSet(setCount, helmet.armorSetId);
    }
  }

  // Final tick so the orchestrator sees the last increments.
  options.onTick?.(permutations, searched);
  const builds = heap.toSorted();
  const top = new Set(builds);
  const columnBuilds = columns ? [...new Set(RATING_COLUMNS.flatMap((by) => columns[by].toSorted()))].filter((b) => !top.has(b)) : [];
  return { builds, columnBuilds, permutations, searched, brokenSetsRejected };
}

/** Builds of each chunk whose gems are picked again for `SolveRequest.column`. */
const COLUMN_GEMS_KEPT = 20;

/** A chunk's `columnBuilds`, its best builds of the column the hero is judged
 *  on with the gems that raise it (`withColumnGems`), within the solve's
 *  filters. One already there is replaced; one of `builds` stays as it is too,
 *  and with a CP bound every one does: the CP is only checked afterwards
 *  (`finalizeBuilds`), other gems can take the build out of it. */
export function withGemsForColumn(ctx: SolveContext, { builds, columnBuilds }: Pick<SolveChunkResult, "builds" | "columnBuilds">): SolveBuild[] {
  const column = ctx.req.column;
  if (!column) return columnBuilds;
  const best = new TopKHeap(COLUMN_GEMS_KEPT, column, TALISMAN_VARIANTS_KEPT);
  for (const list of [builds, columnBuilds]) for (const b of list) best.push(b);
  const accepts = filterCheck(ctx);
  const out = new Set(columnBuilds);
  for (const b of best.toSorted()) {
    const g = withColumnGems(ctx, b, column, accepts);
    if (!g) continue;
    if (!ctx.req.filters.ratingFilters.cp) out.delete(b);
    out.add(g);
  }
  return [...out];
}

/** Whether a build is within the solve's stat and rating bounds (CP and
 *  upg aside: `finalizeBuilds`). */
function filterCheck(ctx: SolveContext): (b: SolveBuild) => boolean {
  const stats = compileFilterSpecs(ctx.req.filters.statFilters);
  const ratings = compileFilterSpecs(ctx.req.filters.ratingFilters);
  return (b) => passesSpecs(b.finalStats, stats) && passesRatingSpecs(b.ratings, b.score, ratings);
}

/** The first build of each piece combination: a solve's two searches
 *  (`SolveArgs.column`) meet on the combinations their pools share. The one
 *  with its gems picked for a column counts apart (`gemsFor`). */
function distinctBuilds(builds: readonly SolveBuild[], seen: Set<string>): SolveBuild[] {
  return builds.filter((b) => {
    const sig = buildSig(b);
    return !seen.has(sig) && seen.add(sig) != null;
  });
}

/** The rows of a solve from its chunks' results: the top `topN` by its
 *  objective, plus the `COLUMN_KEPT` best of each rating column (`columnBuilds`
 *  empty: none, SOLVE CP) — all in the objective's order. Talisman variants
 *  are collapsed before each cut (`collapseTalismanVariants`): the merged heap
 *  is routinely one gear combo × dozens of near-identical talismans (gems are a
 *  global allocation), which would fill the whole top-N with noise. Keeping
 *  the best few per 6-gear signature surfaces genuinely different builds. */
export function mergeResults(allBuilds: readonly SolveBuild[], allColumnBuilds: readonly SolveBuild[], mode: SolveMode, topN: number): SolveBuild[] {
  const seen = new Set<string>();
  const builds = distinctBuilds(allBuilds, seen);
  const columnBuilds = distinctBuilds(allColumnBuilds, seen);
  const out = new Set(collapseTalismanVariants([...builds].sort((a, b) => compareBuilds(a, b, mode)), TALISMAN_VARIANTS_KEPT).slice(0, topN));
  if (mode === "cp") return [...out];
  const columns = columnHeaps(COLUMN_KEPT);
  for (const list of [builds, columnBuilds]) for (const b of list) for (const by of RATING_COLUMNS) columns[by].push(b);
  for (const by of RATING_COLUMNS) for (const b of columns[by].toSorted()) out.add(b);
  return [...out].sort((a, b) => compareBuilds(a, b, mode));
}

/** Collapse talisman/gem near-duplicates in a SORTED build list: keep at most
 *  `k` builds per 6-gear signature (`variantSignature`). Without this, the
 *  top-N is routinely the same armor/weapon/accessory combo × dozens of
 *  near-identical talismans (gems are a global allocation, so talisman variants
 *  differ almost only by their main) — drowning genuinely different builds out
 *  of the result table. Keeping the best `k` per signature still shows the top
 *  talisman alternatives while freeing the tail for other gear combos. The list
 *  must already be sorted by the active objective (the kept ones are the best).
 *  Each worker's heap already applies the same cap (`TopKHeap`) and a
 *  signature never spans two chunks (the partition stops at boots,
 *  `partitionDepthOf`); this pass keeps the merge right whatever the split.
 *  Pure; exported for tests — the orchestrator applies it before the top-N slice. */
export function collapseTalismanVariants(builds: SolveBuild[], k: number): SolveBuild[] {
  if (k <= 0 || builds.length === 0) return builds;
  const perSig = new Map<string, number>();
  const out: SolveBuild[] = [];
  for (const b of builds) {
    const sig = variantSignature(b);
    const n = perSig.get(sig) ?? 0;
    if (n >= k) continue;
    perSig.set(sig, n + 1);
    out.push(b);
  }
  return out;
}

/** Post-process the top-K from `solveChunk`:
 *  - SOLVE mode, no CP filter : compute CP for each surviving build for the
 *    UI's CP column (skipped in the hot loop for cost). When a CP filter IS
 *    active the build already carries its CP (computed + filtered in-loop),
 *    so the re-check below is an idempotent no-op.
 *  - All modes : compute `upg` (slot swap count vs current loadout) for
 *    display — the upg filter, when set, is already enforced in-loop, so the
 *    re-check is likewise a no-op (the recall hazard of an a-posteriori CP/upg
 *    filter is handled by enforcing both in `solveChunk`, not here). */
export function finalizeBuilds(ctx: SolveContext, builds: SolveBuild[], mode: SolveMode): SolveBuild[] {
  const { req, ee, skills, starMeta, dmgStat, dmgSec, noCrit, skillFactor, turnFactor, target, launch } = ctx;
  const byUid = new Map<string, GearPiece>();
  for (const g of req.inventory.gear) byUid.set(g.uid, g);
  // SOLVE CP deferred the cheap ratings (heap orders by CP, ratings only feed
  // the display), so compute the real ratings here for the surviving top-N.
  // Mirror the exact defer condition from `solveChunk` (no rating-band filter).
  const ratingsDeferred =
    mode === "cp" && !compileFilterSpecs(req.filters.ratingFilters).some((sp) => sp.key !== "score");
  // Hero's currently-equipped piece UIDs — denominator for the upgrade-count
  // metric. Fresh-roster heroes will see all 8 slots count as "new".
  const emptySlots = [...(req.filters.options.emptySlots ?? [])];
  const emptiedWorn = emptiedWornCount(req);
  const equippedUids = new Set<string>();
  for (const g of req.inventory.gear) {
    if (g.equippedBy === req.heroUid) equippedUids.add(g.uid);
  }
  // CP and upg both compiled out of the hot-loop FilterSpecs — they can't
  // be applied during enumeration (cp is null in SOLVE mode, upg needs the
  // hero's current loadout). We apply them here once we have both values.
  const cpFilter = req.filters.ratingFilters.cp;
  const upgFilter = req.filters.ratingFilters.upg;
  const chaosUids = ctx.chaos.map((p) => p.uid);
  const isCrit = (id: number) => isCritGem(id, req.game);
  const removeCost = (id: number) => gemRemoveCost(id, req.game.gems);
  const out: SolveBuild[] = [];
  for (const b of builds) {
    let cp = b.cp;
    // In team context the stored sheet counts the team buffs, the CP
    // doesn't: `solveChunk` already computed it for every
    // build of its heap.
    if (cp == null && mode !== "cp" && !req.teamTalismanBuffs?.length) {
      // Talisman is always last in `pieceUids` (engine writes it there).
      const talisman = byUid.get(b.pieceUids[b.pieceUids.length - 1] ?? "") ?? null;
      cp = calcBattlePower({
        stats: b.finalStats,
        showUIStar: starMeta.showUIStar,
        starPlus: starMeta.starPlus,
        skills,
        ee,
        ooparts: talisman,
        fused: starMeta.fused,
      });
    }
    if (cp != null && cpFilter && !inMinMax(cp, cpFilter)) continue;
    // An empty slot the hero fills today is a change too (the piece comes off).
    let upg = emptiedWorn;
    for (let i = 0; i < b.pieceUids.length; i++) {
      const uid = b.pieceUids[i]!;
      if (uid && !equippedUids.has(uid)) upg++;
    }
    if (upgFilter && !inMinMax(upg, upgFilter)) continue;
    const ratings = ratingsDeferred ? computeCheapRatings(b.finalStats, dmgStat, dmgSec, noCrit, skillFactor, turnFactor, target, launch) : b.ratings;
    const alts = alternativesOfBuild(b.pieceUids, ctx.alternatives ?? {});
    // Where each gem goes, once the builds are ranked: the split changes nothing
    // they were ranked on.
    const gemAllocation = placeGems(b.gemAllocation, { talisman: byUid.get(b.pieceUids[b.pieceUids.length - 1] ?? "")?.gemSlots, ee: ee?.gemSlots }, isCrit, removeCost);
    out.push({ ...b, gemAllocation, cp, upg, ratings, chaosUids, ...(alts ? { alternatives: alts } : {}), ...(emptySlots.length ? { emptySlots } : {}) });
  }
  return out;
}

/** The pool slots in `SolveBuild.pieceUids` order: the six gear slots, the
 *  hero's EE when the solve had one (`SolveContext.ee`, not a pool), the
 *  Talisman last. */
const GEAR_SLOTS = ["weapon", "helmet", "armor", "gloves", "boots", "accessory"] as const;

/** The builds of an earlier solve, scored again on `req`'s inventory (the
 *  Optimizer's rows after a piece moved, levelled or left in game): the same
 *  precompute as a solve (pools, reforge projection, gems, set plans), with
 *  every build's pieces pinned through the prunes, then each build searched
 *  alone (its pieces, one per slot: the gem allocation and the Talisman
 *  variant chosen again) and finalized (CP, upg). A build one of whose pieces
 *  isn't in its pool any more (sold, dissolved, now claimed or filtered out),
 *  whose EE changed or that no longer meets the solve's bounds is dropped.
 *  A row with gems for a column that no longer gain anything is the row with
 *  the priority's gems: listed once. Returned sorted by `req.mode`. Throws as `prepareContext` does. */
export async function reevaluateBuilds(req: SolveRequest, builds: readonly SolveBuild[]): Promise<SolveBuild[]> {
  const pins = new Set<string>(req.pinPieceUids ?? []);
  for (const b of builds) for (const u of b.pieceUids) if (u) pins.add(u);
  const ctx = prepareContext({ ...req, pinPieceUids: [...pins] });
  const out: SolveBuild[] = [];
  for (const b of builds) {
    if (b.pieceUids.length !== (ctx.ee ? 8 : 7) || (ctx.ee && b.pieceUids[6] !== ctx.ee.uid)) continue;
    const pools = { ...ctx.pools };
    const bySlot: Array<[keyof typeof pools, string]> = [
      ...GEAR_SLOTS.map((slot, i) => [slot, b.pieceUids[i]!] as [keyof typeof pools, string]),
      ["ooparts", b.pieceUids[b.pieceUids.length - 1]!],
    ];
    let whole = true;
    for (const [slot, uid] of bySlot) {
      const piece = ctx.pools[slot].find((p) => p.uid === uid);
      if (!piece) { whole = false; break; }
      pools[slot] = [piece];
    }
    if (!whole) continue;
    const { builds: found } = await solveChunk({ ...ctx, pools }, 0, 1, 1, { tickEvery: Number.MAX_SAFE_INTEGER });
    const best = [...found].sort((x, y) => compareBuilds(x, y, req.mode))[0];
    if (best) out.push((b.gemsFor && withColumnGems(ctx, best, b.gemsFor, filterCheck(ctx))) || best);
  }
  return finalizeBuilds(ctx, distinctBuilds(out, new Set()), req.mode).sort((x, y) => compareBuilds(x, y, req.mode));
}

/* ─────────────────────────────────────────────────────────────────────────
 * Helpers — set tracking, partitioning, filter predicates
 * ───────────────────────────────────────────────────────────────────────── */

function incSet(map: Map<string, number>, id: string): void {
  map.set(id, (map.get(id) ?? 0) + 1);
}
function decSet(map: Map<string, number>, id: string): void {
  const n = (map.get(id) ?? 1) - 1;
  if (n <= 0) map.delete(id);
  else map.set(id, n);
}

/** Minimum partition units per chunk. Chunks get ⌈U/W⌉ or ⌊U/W⌋ units of the
 *  flattened outer index, so at U ≥ 4W the unit-count imbalance between
 *  workers is ≤ 25% (and the strided assignment spreads the costly units). */
const PARTITION_BALANCE_FACTOR = 4;

/** Depth of the outer loops whose flattened index is partitioned across the
 *  chunks: 2 (weapon × helmet), one level deeper (armor, gloves, boots) while
 *  that index has fewer than `PARTITION_BALANCE_FACTOR` units per chunk.
 *  Partitioning there — never below boots — keeps every hoisted per-node
 *  work (the running buckets, the set bonuses per boots node, the accessory
 *  prefix) done once: each unit's subtree is walked by one chunk only. The
 *  old split of the largest pool capped the useful chunks at its size
 *  (10 to 12 pieces at Top % 60) and, on the talisman axis, made every worker
 *  re-walk the whole weapon..accessory tree. `sizes` = weapon, helmet, armor,
 *  gloves, boots pool sizes. */
export function partitionDepthOf(sizes: readonly number[], chunkCount: number): number {
  let units = (sizes[0] ?? 0) * (sizes[1] ?? 0);
  let depth = 2;
  while (depth < 5 && units < chunkCount * PARTITION_BALANCE_FACTOR) {
    units *= sizes[depth] ?? 0;
    depth++;
  }
  return depth;
}

/** Most chunks a solve can keep busy: the units of the deepest partition
 *  (weapon × helmet × armor × gloves × boots). The orchestrator caps its
 *  fan-out to it — any extra chunk would get no unit. */
export function maxPartitionChunks(sizes: readonly number[]): number {
  let units = 1;
  for (let i = 0; i < 5; i++) units *= sizes[i] ?? 0;
  return units;
}

/** Compiled filter spec — flat array form so the hot path iterates without
 *  `for...in` or object property lookups. Only entries with at least one
 *  bound survive — empty ranges (no min, no max) are dropped at compile. */
interface FilterSpec {
  key: string;
  min: number;
  max: number;
}

function compileFilterSpecs(filters: Record<string, { min?: number; max?: number }>): FilterSpec[] {
  const out: FilterSpec[] = [];
  for (const key in filters) {
    const f = filters[key];
    if (!f) continue;
    const hasMin = f.min != null;
    const hasMax = f.max != null;
    if (!hasMin && !hasMax) continue;
    // CP and upg are handled separately by the caller — neither fits a
    // compiled hot-loop spec (`cp` is expensive and mode-dependent, `upg`
    // needs the hero's equipped loadout), but when set BOTH are applied
    // in-loop before the heap push (see solveChunk), not just at finalize.
    if (key === "cp" || key === "upg") continue;
    out.push({ key, min: hasMin ? f.min! : -Infinity, max: hasMax ? f.max! : Infinity });
  }
  return out;
}

/** A compiled filter key that resolves to no field on FinalStats / ratings is
 *  a silent no-op — the UI and engine key sets have drifted (e.g. UI emits
 *  `critRate` while FinalStats exposes `crc`). Warn ONCE per key so a real
 *  mismatch surfaces in the console instead of "the filter just does nothing".
 *  Guarded by the Set so the hot loop never pays for a known key. */
const warnedFilterKeys = new Set<string>();
function warnUnknownFilterKey(key: string, kind: "stat" | "rating"): void {
  if (warnedFilterKeys.has(key)) return;
  warnedFilterKeys.add(key);
  console.warn(`[solver] unknown ${kind} filter key "${key}" — filter ignored (UI/engine key mismatch?)`);
}

/** An empty gem override: composes the Talisman / EE without any gem (their
 *  socketed ones skipped) — the sheet `serveMinFilters` measures shortfalls on. */
const NO_GEMS: GemOverride = { flat: {}, pct: {} };

/** Key stride of one missed minimum in `ServedGemMemo`: spec index × stride +
 *  shortfall steps (clamped below the stride). */
const SHORTFALL_KEY_STRIDE = 2 ** 21;

/** Rounding unit of a stat filter shortfall: 10 on ATK / DEF / HP, 0.1 on the
 *  percent stats (their display step), 1 elsewhere. */
function shortfallUnit(key: string): number {
  if (key === "atk" || key === "def" || key === "hp") return 10;
  return PERCENT_STATS.has(key) ? 0.1 : 1;
}

/** A shortfall in whole units of its stat, rounded UP (the allocation then
 *  covers a little more, never less). The epsilon absorbs float noise
 *  (`0.3 / 0.1` = 3.0000000000000004). */
function shortfallSteps(key: string, shortfall: number): number {
  return Math.min(SHORTFALL_KEY_STRIDE - 1, Math.ceil(shortfall / shortfallUnit(key) - 1e-9));
}

function passesSpecs(fs: FinalStats, specs: FilterSpec[]): boolean {
  if (specs.length === 0) return true;
  const fsRec = fs as unknown as Record<string, number>;
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i]!;
    const v = fsRec[s.key];
    if (typeof v !== "number") { warnUnknownFilterKey(s.key, "stat"); continue; }
    if (v < s.min || v > s.max) return false;
  }
  return true;
}

function passesRatingSpecs(ratings: CheapRatings, score: number, specs: FilterSpec[]): boolean {
  if (specs.length === 0) return true;
  const rRec = ratings as unknown as Record<string, number>;
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i]!;
    const v = s.key === "score" ? score : rRec[s.key];
    if (v == null) { warnUnknownFilterKey(s.key, "rating"); continue; }
    if (v < s.min || v > s.max) return false;
  }
  return true;
}

/** Shared `min ≤ v ≤ max` predicate for the CP and upg filters which are
 *  applied at finalize-time (not via the in-loop FilterSpec path). */
function inMinMax(v: number, f: { min?: number; max?: number } | undefined): boolean {
  if (!f) return true;
  if (f.min != null && v < f.min) return false;
  if (f.max != null && v > f.max) return false;
  return true;
}
