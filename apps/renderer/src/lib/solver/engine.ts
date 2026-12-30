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
import { resolveStat, type GameData, type GearPiece } from "@gear-solver/core";
import { effectiveCharacter, gameRulesOf, isChaosSlot } from "@gear-solver/core";
import { composeHero } from "../composeHero.js";
import {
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
  type GemOverride,
  type ScalingMap,
} from "../composeBuild.js";
import { sheetBuffsOf } from "./givenBuffs.js";
import { SINGULARITY_MODE, ratedDef, heroFightOf, inFight, resolveTarget, withTargetCounted, type DamageTarget } from "./target.js";
import { availableChaos, moduleEffectMissed, pickChaos, reactorForMins } from "../chaos/chaosPick.js";
import { alternativesOfBuild, collapseEquivalents } from "./equivalents.js";
import { calcBattlePower, makeCpEvaluator } from "./cp.js";
import { debug, debugEnabled } from "../log.js";
import { isLowerPriority } from "../storage/heroPriority.js";
import { passiveGroupOf, requiredFamiliesOf, withRequestedPassiveCounted } from "../singularityPassives.js";
import { allocateGems, allocateGemsByCp, allocateGemsCapped, allocateGemsReachingCap, allocateGemsServingMins, buildGemPool, critGemWasted, pickOrder, smallestCritGem, gemDeltaEquals, gemDeltaOf, gemRemoveCost, gemSlotsOf, isCritGem, isLowGem, lowGemsOn, placeGems, scoreGemPool, withGems, type GemAllocation, type GemMinNeed, type ScoredGem, withoutGems } from "./gems.js";
import { computeCheapRatings, computeScore, ROLL_NORMS, STAT_TO_PRIORITY, type CheapRatings } from "./ratings.js";
import { buildSig } from "./buildSlots.js";
import { withColumnGems } from "./columnGems.js";
import { heldGemIds, heldGemsAgainst } from "../presets/presetGemHolds.js";
import { dmgRatesOf, type DmgRate } from "../dmgRate.js";
import { dmgSkillFactor, turnSkillFactor } from "../dmgSkill.js";
import { steeringPriority, type ColumnRef, type PoolSizes, type SetPlan, type SolveBuild, type SolveMode, type SolveRequest } from "./types.js";
import { allSetsComplete, armorSetWhitelist, setsFeasible } from "./setPlans.js";
import { gemMemoLimitOf, ServedGemMemo } from "./servedGemMemo.js";
import { hasPriority } from "../heroPriority/weights.js";
import { projectPieceForReforge, type ReforgeTickWeights, reforgeTickWeights } from "./reforgeProjection.js";
import { pruneToBudget } from "./comboBudget.js";
import { openPoolOf, poolAdmission } from "./poolAdmission.js";
import { RATING_COLUMNS, COLUMN_KEPT, compareBuilds, TALISMAN_VARIANTS_KEPT, TopKHeap, variantSignature, columnHeaps } from "./topK.js";
import { armorSetKeyOf, pruneDominatedForCp } from "./poolPrune.js";
export { priorityScoreOf, magnitudeScoreOf, keepTopN, keepTopUnion, type GemRoll, sheetUpperBound, allocateComboBudget, armorSetKeyOf, pruneDominatedForCp } from "./poolPrune.js";
export { RATING_COLUMNS, type RankKey, COLUMN_KEPT, compareBuilds, TALISMAN_VARIANTS_KEPT, TopKHeap } from "./topK.js";
export { type ReforgeMode, maxedFloorOf, meetsMaxedFloor, pieceReforgePlan, projectPieceForReforge, maxReforgesOf, reforgeTickKey, type ReforgeTickWeights, reforgeTickWeights, simulateReforges } from "./reforgeProjection.js";

/* ─────────────────────────────────────────────────────────────────────────
 * Phase 1+2 — prepareContext
 * Builds the precompute that's reused across every combo: hero baseline +
 * scaling, per-slot filtered pools (drop ineligible pieces), scored gem pool.
 * ───────────────────────────────────────────────────────────────────────── */

/** The gem sockets of a build at most, Talisman and EE. */
const gemSocketsOf = (rules: ReturnType<typeof gameRulesOf>): number =>
  (["ooparts", "exclusive"] as const).reduce((n, slot) => n + rules.gemSlots[slot].base + rules.gemSlots[slot].unlocks.reduce((m, u) => m + u.slots, 0), 0);

/** An EE with `gems` in it for good: among its main stats, which no gem of a
 *  solve replaces. */
const withGemsFixed = (ee: GearPiece, gems: readonly number[], game: GameData): GearPiece => ({
  ...ee, subs: [], gemSlots: [],
  main: [...ee.main, ...gems.flatMap((id) => (id ? resolveStat(id, 1, game.options) ?? [] : []))],
});

/** What a Talisman gets of the gem pool: `key` tells the pools apart (its
 *  sockets count for the shared one, from `KEPT_GEMS_KEY` up else). */
export interface KeptGems {
  key: number;
  scored: ScoredGem[];
  delta: GemOverride | null;
  alloc: { talisman: number[]; ee: number[] };
}
const KEPT_GEMS_KEY = 1_000;
type TalismanGems = KeptGems & { slots: number; critGem: number };

/** Everything `solveChunk` / `finalizeBuilds` need that doesn't depend on
 *  which chunk a worker is running. Computed once per solve (by the
 *  orchestrator on the main thread) and broadcast to every worker via
 *  `SolveRequestMsg.precomputed`, so the same per-slot filter / reforge sim
 *  / gem-pool work isn't re-done N times across the worker pool.
 *
 *  Structured-clone safe: only plain objects, arrays, `Map`s and `Set`s. */
export interface PrecomputedSolveContext {
  baseline: FinalStatsBaseline;
  scaling: ScalingMap;
  /** Hero's own EE — solver doesn't enumerate EE pieces, just gem-fills this. */
  ee: GearPiece | null;
  /** Its gems when a preset above holds it: they stay, counted in its main
   *  stats, and it takes none (`withGemsFixed`). */
  heldEeGems?: number[];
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
  /** Talisman uid → its own pool and default allocation, for the Talismans that
   *  hold gems too low to be proposed: those may stay on them (`lowGemsOn`). */
  keptGems?: Map<string, KeptGems>;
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
  /** When false, every armor piece must belong to a completed set (no
   *  singleton / null-set filler) — enforced at the boots leaf. The armor
   *  pools are also pre-pruned to set-admissible pieces (see `armorSetWhitelist`). */
  allowBrokenSets: boolean;
  /** Representative uid → the uids of its equivalent pieces
   *  (`equivalents.ts`), dropped from the pools; `finalizeBuilds` puts each
   *  build's share on `SolveBuild.alternatives`. */
  alternatives?: Record<string, string[]>;
  /** Per-tick CP weights the reforge projection used (nothing steers, projection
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

/** Build a SolveContext on the calling thread, for a run that doesn't go
 *  through the workers. Throws if the hero isn't found or compose ingredients
 *  are missing. */
export function prepareContext(req: SolveRequest): SolveContext {
  return { req, ...precomputeContext(req) };
}

/** Chunk-independent half of `prepareContext`. The orchestrator calls this
 *  once on the main thread and broadcasts the result via
 *  `SolveRequestMsg.precomputed`, so the 8-worker fan-out doesn't repeat the
 *  same per-slot filter / reforge sim / gem-pool work N times. */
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
  const target = resolveTarget(game, filters.target, { ...meta, ...heroFightOf(game, hero, meta, req.userGeasLevels) }, req.teamMembers ?? null, filters.buffs);
  const counted = target
    ? { ...req.inventory, gear: req.inventory.gear.map((g) => (isChaosSlot(g.slot) ? g : withTargetCounted(g, target))) }
    : req.inventory;
  // `options.noGems`: every Talisman and EE comes in with its sockets empty and
  // the bag's gems are left out, so the gem pool is empty and no fallback finds a gem on a piece.
  const inv = filters.options.noGems ? { ...counted, looseGems: undefined, gear: counted.gear.map(withoutGems) } : counted;

  const sheet = composeHero(hero, meta, game, req.userGeasLevels, req.userCodexLevel, req.userSkills)!;
  const composed = { ...sheet, scaling: inFight(sheet.scaling, target, filters.buffs) };
  // The sheet the damage and the Score of a pick are weighed on, before the
  // combos (which count the team's buffs): with the CHC declared.
  const chcDeclared = sheetBuffsOf(filters.buffs)[0]?.value ?? 0;
  const ratedBase = chcDeclared ? { ...composed.noGearStats, chc: composed.noGearStats.chc + chcDeclared } : composed.noGearStats;

  // Slots the hero leaves empty (`options.emptySlots`): no EE, no Chaos piece
  // there, and a gear slot's pool is the empty piece alone (below).
  const emptySlots = new Set(filters.options.emptySlots ?? []);
  const wornEe = emptySlots.has("exclusive") ? null : inv.gear.find((g) => g.slot === "exclusive" && g.equippedBy === heroUid) ?? null;
  // Aimed at a preset: what the presets above it hold (sevih, 30/12).
  const heldGems = req.targetPresetNum != null && req.presetHolds?.gems ? heldGemsAgainst(req.presetHolds.gems, req.presetHolds.rank, req.targetPresetNum) : null;
  const heldEeGems = wornEe ? req.heldEeGems ?? heldGems?.find((h) => h.uid === wornEe.uid)?.gems : undefined;
  const ee = wornEe && heldEeGems ? withGemsFixed(wornEe, heldEeGems, game) : wornEe;
  const wornChaos = inv.gear.filter((g) => isChaosSlot(g.slot) && g.equippedBy === heroUid);
  const heroClass = meta.cls ?? null;
  const dmgSec = dmgRatesOf(meta, hero.stars, ee);
  const launch = launchOf(launchBuffsOf(meta, hero.stars, ee, hero.fusionLevel), meta, target);

  // Set requirements arrive already expanded into explicit plans (the UI /
  // preset translator compiled the authoring shortcuts). The engine just
  // evaluates them.
  const setPlans = filters.setPlans;

  // Which pieces may enter a slot's pool (`poolAdmission.ts`), and what each
  // emptied slot was rejected for.
  const { allow, ownerScope, excludedPieces, preferredTalismanEffects, mainExcludedDrops, passiveExcludedDrops, otherMainDrops } = poolAdmission(req, heroClass, rules);
  const { equippedScope, heroPriority, excludedHeroes, worklistClaims } = ownerScope;
  const reforgeMode = filters.options.reforgeMode ?? "disable";

  // Locked slots (`openPoolOf`: kept as worn, or left empty) are recorded so the set-prune below can't drop a forced
  // piece (the user explicitly pinned it; that pin wins over the set whitelist).
  const lockedSlots = new Set<string>();
  const { onlyPieces } = req;
  const grab = (slot: string): GearPiece[] => {
    if (onlyPieces?.free) {
      lockedSlots.add(slot);
      return inv.gear.filter((g) => g.slot === slot && onlyPieces.uids.includes(g.uid));
    }
    const { pool, locked } = openPoolOf(req, allow, inv.gear, slot);
    if (locked) lockedSlots.add(slot);
    return onlyPieces ? pool.filter((g) => onlyPieces.uids.includes(g.uid)) : pool;
  };

  const pools = {
    weapon: grab("weapon"),
    helmet: grab("helmet"),
    armor: grab("armor"),
    gloves: grab("gloves"),
    boots: grab("boots"),
    accessory: grab("accessory"),
    ooparts: grab("ooparts"),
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

  // Gem pool — the bag and the full inventory union (eligibility below, where it is scored).
  // Built here: the prune's Min check bounds the gems a Min may get from it.
  // Aimed at a preset: every gem but those the presets above it hold, whatever
  // « Equipped items » says (sevih, 30/12).
  const gemsOut = new Set(req.gemReservedPieceUids ?? []);
  const heldIds = heldGems ? heldGemIds(heldGems, inv.gear, (g) => {
    const owner = worklistClaims[g.uid] ?? g.equippedBy;
    return owner !== heroUid ? gemsOut.has(g.uid) || (owner != null && excludedHeroes.has(owner)) : gemsOut.has(g.uid) && g.slot !== "exclusive";
  }) : [];
  const gemPool = buildGemPool(inv, {
    heroUid,
    equippedScope: heldGems ? "all" : equippedScope,
    heroPriority,
    excludedHeroes,
    worklistClaims,
    ...(gemsOut.size > 0 ? { reservedPieceUids: gemsOut } : {}),
    reservedIds: [...(req.gemReservedIds ?? []), ...heldIds],
    gems: game.gems,
  });
  // Too few of them to fill a build: the low gems of a Talisman count, and tell
  // it from its likes.
  const shortOfGems = [...gemPool.values()].reduce((n, c) => n + c, 0) < gemSocketsOf(rules);
  // Equivalent pieces (`equivalents.ts`): one per class of pieces identical
  // but for their gems — the others become its alternatives, shown on the
  // build instead of N identical builds. On the real pieces, before the
  // reforge / Transistone projection (two pieces projected alike but reforged
  // apart today are not the same piece), the prune and the cartesian. A
  // keep-current lock is left alone.
  const equivalencePins = new Set(req.pinPieceUids ?? []);
  if (req.mode === "cp") for (const g of inv.gear) if (g.equippedBy === heroUid) equivalencePins.add(g.uid);
  for (const uid of req.cpRef?.pieceUids ?? []) equivalencePins.add(uid);
  const alternatives: Record<string, string[]> = {};
  for (const slot of ["weapon", "helmet", "armor", "gloves", "boots", "accessory", "ooparts"] as const) {
    if (lockedSlots.has(slot)) continue;
    const collapsed = collapseEquivalents(pools[slot], {
      heroUid,
      pinned: equivalencePins,
      ownerOf: (g) => worklistClaims[g.uid] ?? g.equippedBy,
      isLower: (a, b) => isLowerPriority(heroPriority, a, b),
      ...(shortOfGems ? { staying: (g) => lowGemsOn(g, inv, game.gems) } : {}),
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
  const priority = steeringPriority(req.mode, filters.priority);
  const prioritized = hasPriority(priority);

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
      pools[slot] = pools[slot].map((p) => projectPieceForReforge(p, game, reforgeMode, priority, reforgeWeights ?? undefined, reroll));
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

  // The gems under level 6 of the hero's EE may stay there.
  const eeLow = heldEeGems ? [] : lowGemsOn(ee, inv, game.gems);
  // Chaos reactor / module (client 1.4.23): picked once per solve
  // (`lib/chaos/chaosPick.ts`: the reco's lines and effects, else the
  // objective on the equipped build and the best module level), then in every
  // build like the EE. Candidates: `availableChaos` (the exclusions and the
  // owner scope of `allow`, the module's class); no "Maxed only" floor (a Chaos
  // piece has no enhancement). Keep-current keeps the worn ones.
  const chaosCandidates = availableChaos(inv.gear, {
    ...ownerScope, heroClass, excludedPieceUids: excludedPieces, presetHolds: req.presetHolds, targetPresetNum: req.targetPresetNum,
  }).filter((g) => !emptySlots.has(g.slot!));
  // The outfit they are weighed on: the worn one, else SOLVE CP's reference
  // (`cpRef`) as the pools have it, with its gems.
  const { cpRef } = req;
  const refUids = cpRef && new Set([...cpRef.pieceUids, ...cpRef.chaosUids]);
  const pooled = new Map(Object.values(pools).flatMap((pool) => pool.map((p) => [p.uid, p] as const)));
  const refOutfit = (refUids
    ? inv.gear.filter((g) => refUids.has(g.uid)).map((g) => pooled.get(g.uid) ?? g)
    : inv.gear.filter((g) => g.equippedBy === heroUid)).map((g) => (ee && g.uid === ee.uid ? ee : g));
  const refGemIds = cpRef ? [...cpRef.gemAllocation.talisman, ...(heldEeGems ? [] : cpRef.gemAllocation.ee)].filter((id) => id) : [];
  const refGems = refGemIds.length > 0 ? gemDeltaOf(refGemIds, game) : undefined;
  const withoutReactor = refOutfit.filter((g) => g.slot !== "chaosReactor");
  // Against a target, for a hero built for damage: the damage of the equipped
  // build with the candidate on.
  const dmgColumn = target && (req.column === "dmg" || req.column === "dmgs") ? req.column : null;
  const chaosDmg = dmgColumn ? (pieces: GearPiece[]) => computeCheapRatings(
    computeFinalStats(ratedBase, composed.scaling, pieces.map((p) => withTargetCounted(p, target)), game),
    meta.dmgStat ?? "atk", dmgSec, meta.noCrit ?? false, 1, 1, target, launch,
  )[dmgColumn] : null;
  const chaosCpEval = makeCpEvaluator({ showUIStar: starMeta.showUIStar, starPlus: starMeta.starPlus, skills, ee, fused: starMeta.fused });
  const chaosTalisman = withoutReactor.find((g) => g.slot === "ooparts") ?? null;
  const { minReactor } = req;
  const picked = pickChaos({
    candidates: chaosCandidates,
    heroUid,
    prefs: filters.chaos,
    ...(minReactor ? { instead: (best, reactors) => (typeof minReactor === "object"
      ? reactors.find((r) => r.uid === minReactor.uid) ?? best
      : reactorForMins(minReactor, best, reactors, heroUid,
        Object.entries(filters.statFilters).flatMap(([key, b]) => (b?.min != null ? [{ key, min: b.min }] : [])),
        (r) => computeFinalStats(ratedBase, composed.scaling, [...withoutReactor, withTargetCounted(r, target)], game, refGems) as unknown as Record<string, number>)) } : {}),
    ...(chaosDmg ? { moduleObjective: (m, r) => chaosDmg([...refOutfit.filter((g) => !isChaosSlot(g.slot)), ...(r ? [r] : []), m]) } : {}),
    reactorObjective: (r) => {
      if (chaosDmg) return chaosDmg([...withoutReactor, r]);
      const fs = computeFinalStats(prioritized ? ratedBase : composed.noGearStats, composed.scaling, [...withoutReactor, r], game, refGems);
      return prioritized ? computeScore(fs, priority) : chaosCpEval(fs, chaosTalisman);
    },
  });
  const chaos = (filters.options.keepCurrent
    ? [...wornChaos, ...picked.filter((p) => !wornChaos.some((w) => w.slot === p.slot))]
    : picked).filter((p) => !emptySlots.has(p.slot!)).map((p) => withTargetCounted(p, target));

  const rowPins = new Set(req.pinPieceUids ?? []);
  const { pruned, debugKeeps, debugRequiredSets } = filters.topPct < 100
    ? pruneToBudget(req, {
        pools, lockedSlots, emptySlots, gear: inv.gear, rowPins, composed, ee, chaos, rules, target,
        // The low gems of each Talisman, though a build has one's only: the prune's
        // Min check is an upper bound.
        gemPool: withGems(gemPool, [...eeLow, ...pools.ooparts.flatMap((t) => lowGemsOn(t, inv, game.gems))]), launch, dmgSec,
        dmgStat: meta.dmgStat ?? "atk", noCrit: meta.noCrit ?? false, starMeta, skills,
      })
    : { pruned: false, debugKeeps: null, debugRequiredSets: null };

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
  // An emptied slot whose pieces only miss the main stat picked.
  for (const [slot, key] of [["weapon", "weapon"], ["accessory", "accessory"], ["ooparts", "talisman"]] as const) {
    if (otherMainDrops[slot] && poolSizes[key]!.hit === 0) poolSizes[key]!.otherMain = otherMainDrops[slot];
  }
  // +15 passives: weapon, accessory and the four armor slots.
  for (const slot of ["weapon", "accessory", "helmet", "armor", "gloves", "boots"] as const) {
    if (passiveExcludedDrops[slot]) poolSizes[slot]!.passiveExcluded = passiveExcludedDrops[slot];
  }

  // Gem pool — full inventory union, scored once. Scoring depends on
  // `priority`; when uniformly zero, scores collapse to 0 and the
  // allocator yields `null` → solver falls back to the Talisman/EE's
  // own socketed subs (good for SOLVE mode without explicit intent).
  //
  // SOLVE CP scores gems by their CP WEIGHT
  // (`cpStatWeights`), not raw magnitude. Ranking by `value / norm` made the
  // allocator grab high-magnitude dmg-reduce / flat gems that barely move CP,
  // so a CP solve could return LESS CP than the equipped build (its good gems
  // swapped for big-number low-CP ones). The CP weights are evaluated at the
  // hero's current build, so the picked gems actually maximize CP. The CP
  // weights are linear, though (one ROLL_NORM bump each, ATK% weighed on a flat
  // ATK bump), so the allocation itself then goes by marginal CP on that same
  // equipped build (`allocateGemsByCp`, see below), then, in the second search,
  // on the best build of the first (`cpRef`). SOLVE Score without a priority keeps the old fallback (scores
  // collapse to 0 → socketed gems preserved).
  //
  // Gem pool eligibility mirrors `allow()` for pieces: gear on other heroes
  // honors the same equipped scope (own + free always in; "lower" only takes
  // gems off strictly-lower-priority heroes; "none" excludes all others) and
  // excluded heroes. Otherwise the solver could recommend gems that require
  // unequipping a Talisman/EE on a hero the user just opted out of / outranks.
  // Aimed at a preset, the presets gate it instead of the equipped scope: the
  // gems those above it hold are out (`presetGemHolds.ts`). In team context
  // the gems of the pieces retained by the team's other members are out,
  // whoever wears them (`gemReservedPieceUids`); so are those of the
  // « Never use » pieces, the hero's own EE apart.
  //
  // Once the priority is served, the slots it leaves free take the zero-score
  // gems by the `dmg` gain they bring the hero (`gemDmgGains`, weighed once on
  // the equipped build), never a stat under a `max` bound — see `scoreGemPool`.
  // (`gemPool` itself is built before the combo-budget prune, which bounds the
  // gems a Min may get.)
  const equipped = cpRef ? [...refOutfit.filter((g) => !isChaosSlot(g.slot)), ...chaos] : refOutfit;
  // SOLVE CP: the reference composition the gems are weighed on (the equipped
  // build or `cpRef`), its CP evaluator and Talisman.
  const cpWeigh = req.mode === "cp"
    ? {
        cpEval: makeCpEvaluator({ showUIStar: starMeta.showUIStar, starPlus: starMeta.starPlus, skills, ee, fused: starMeta.fused }),
        talisman: equipped.find((g) => g.slot === "ooparts") ?? null,
      }
    : null;
  const gemPriority = cpWeigh
    ? cpStatWeights(computeFinalStats(composed.noGearStats, composed.scaling, equipped, game, refGems), cpWeigh.cpEval, cpWeigh.talisman)
    : priority;
  const dmgStat = meta.dmgStat ?? "atk";
  const noCrit = meta.noCrit ?? false;
  const eeSlotCount = heldEeGems ? 0 : gemSlotsOf(ee, rules);
  const scoreOptions = {
    sockets: gemSocketsOf(rules),
    fillGain: gemDmgGains(
      ratedBase, composed.scaling, equipped, game,
      dmgStat, dmgSec, noCrit, target, launch,
    ),
    noFill: new Set(Object.entries(filters.statFilters).filter(([, b]) => b?.max != null).map(([k]) => k)),
  };
  const scoredGems = scoreGemPool(withGems(gemPool, eeLow), gemPriority, game, scoreOptions);
  // Allocate the gems once per talismanSlots variant — the base count and one
  // per unlock tier of the rules (4 and 5 today) cover every talisman in the
  // inventory. One allocator call gives
  // both the displayed split and the pre-aggregated delta. A `null` delta
  // signals "no positive-scoring gems for this variant" so the solver passes
  // `undefined` to computeFinalStats (current subs path). SOLVE CP picks them
  // by marginal CP on its reference build — once per search, not per combo.
  const gemDeltaByTalismanSlots = new Map<number, GemOverride | null>();
  const gemAllocByTalismanSlots = new Map<number, { talisman: number[]; ee: number[] }>();
  const talismanGemRule = rules.gemSlots.ooparts;
  const talismanVariants = [talismanGemRule.base];
  for (const u of talismanGemRule.unlocks) talismanVariants.push(talismanVariants[talismanVariants.length - 1]! + u.slots);
  // An empty Talisman slot has no gem slot: the EE's gems only.
  if (emptySlots.has("ooparts")) talismanVariants.unshift(0);
  const defaultGems = (scored: ScoredGem[], ts: number): GemAllocation => (cpWeigh
    ? allocateGemsByCp(scored, ts, eeSlotCount, (d) =>
        cpWeigh.cpEval(computeFinalStats(composed.noGearStats, composed.scaling, equipped, game, d), cpWeigh.talisman))
    : allocateGems(scored, ts, eeSlotCount));
  // One pool per set of low gems the Talismans hold, most often none.
  const keptGems = new Map<string, KeptGems>();
  const keptBySet = new Map<string, KeptGems>();
  for (const t of pools.ooparts) {
    const low = lowGemsOn(t, inv, game.gems);
    if (low.length === 0) continue;
    const slots = gemSlotsOf(t, rules);
    const set = `${slots}|${[...low].sort((a, b) => a - b).join()}`;
    let kept = keptBySet.get(set);
    if (!kept) {
      const scored = scoreGemPool(withGems(gemPool, [...eeLow, ...low]), gemPriority, game, scoreOptions);
      const { alloc, delta } = defaultGems(scored, slots);
      keptBySet.set(set, kept = { key: KEPT_GEMS_KEY + keptBySet.size, scored, delta, alloc });
    }
    keptGems.set(t.uid, kept);
  }
  for (const ts of talismanVariants) {
    const { alloc, delta } = defaultGems(scoredGems, ts);
    gemDeltaByTalismanSlots.set(ts, delta);
    gemAllocByTalismanSlots.set(ts, alloc);
  }

  return {
    baseline: composed.noGearStats,
    scaling: composed.scaling,
    ee,
    ...(ee && heldEeGems ? { heldEeGems } : {}),
    chaos,
    pools,
    poolSizes,
    scoredGems,
    gemDeltaByTalismanSlots,
    gemAllocByTalismanSlots,
    ...(keptGems.size > 0 ? { keptGems } : {}),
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
    allowBrokenSets,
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

/* ─────────────────────────────────────────────────────────────────────────
 * Phase 4-6 — solveChunk
 * Cartesian enumeration over the chunk-partitioned outer loops, with
 * incremental set tracking for branch-and-prune. Each surviving combo runs
 * the gem sub-solver, composes finalStats, computes ratings, applies
 * stat/rating filters, and pushes into a fixed-size top-K min-heap.
 * ───────────────────────────────────────────────────────────────────────── */

export interface SolveChunkResult {
  builds: SolveBuild[];
  /** The best builds of each rating column (`RATING_COLUMNS`) that aren't in
   *  `builds`, in no order; empty in SOLVE CP. See `mergeResults`. */
  columnBuilds: SolveBuild[];
  /** The best builds of `SolveRequest.column` under its own Min with the
   *  priority's gems: the gems that raise it may meet it (`withGemsForColumn`). */
  nearBuilds: SolveBuild[];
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
  const eeSlots = ctx.heldEeGems ? 0 : gemSlotsOf(ee, rules);
  const heap = new TopKHeap(topK, mode, TALISMAN_VARIANTS_KEPT);
  // SOLVE CP has no rating in the loop (`deferRatings`): CP alone ranks it.
  const columns = mode === "cp" ? null : columnHeaps(Math.min(topK, COLUMN_KEPT), ctx.req.column ? { [ctx.req.column]: Math.min(topK, columnGemsKept(chunkCount)) } : {});
  const tickEvery = options.tickEvery ?? 4096;

  // Crit-cap gem strategy: when the user prioritized critRate AND the pool holds
  // crit gems, the per-combo allocation REACHES the 100% CHC cap first (crit
  // gems), then fills by priority. Gated here once per solve so non-crit
  // builds never enter the slow path. `critRate` is the canonical priority key
  // (post stat-key unification — priority/FinalStats share the engine names).
  const hasCritGems = [scoredGems, ...[...(ctx.keptGems?.values() ?? [])].map((k) => k.scored)].some((l) => l.some((g) => g.stat === "critRate" && g.score > 0));
  const wantCritCap = (steeringPriority(mode, filters.priority).critRate ?? 0) > 0 && hasCritGems;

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
  const talismanGems = talismans.map((t): TalismanGems => {
    const slots = gemSlotsOf(t, rules);
    const { key, scored, delta, alloc } = ctx.keptGems?.get(t.uid) ?? {
      key: slots, scored: scoredGems, delta: gemDeltaByTalismanSlots.get(slots) ?? null, alloc: gemAllocByTalismanSlots.get(slots) ?? { talisman: [], ee: [] },
    };
    return { slots, key, scored, delta, alloc, critGem: smallestCritGem(scored, alloc) };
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
  // SOLVE CP keeps whichever of the two is worth more CP.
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
  // Only a maximum missed: the gems of the stats past it are cut down to what
  // its room takes (in their usual order), the slots left go to the others.
  // `null` when the pieces alone are past it.
  const maxSpecs = statFilterSpecs.filter((sp) => sp.max < Infinity);
  const maxOrders = new Map<number, ScoredGem[]>();
  const maxMemo = new Map<string, GemAllocation>();
  const serveMaxFilters = (
    fsRec: Record<string, number>, { slots: talismanSlots, key, scored }: TalismanGems, preGemCrc: number, appliedDelta: GemOverride,
  ): { fs: FinalStats; alloc: { talisman: number[]; ee: number[] }; delta: GemOverride | undefined } | null => {
    const over = maxSpecs.filter((sp) => { const v = fsRec[sp.key]; return typeof v === "number" && v > sp.max; });
    const fedByGems = (key: string) => [appliedDelta.flat, appliedDelta.pct].some((d) => Object.keys(d).some((k) => (STAT_TO_PRIORITY[k] ?? k) === key));
    if (over.length === 0 || !over.every((sp) => fedByGems(sp.key))) return null;
    const bare = composeCombo(NO_GEMS) as unknown as Record<string, number>;
    if (over.some((sp) => bare[sp.key]! > sp.max)) return null;
    let order = maxOrders.get(key);
    if (!order) maxOrders.set(key, order = pickOrder(scored));
    const inOrder = order;
    /** How many gems of each stat past its maximum fit under it. */
    const fitting = over.map((sp) => {
      let room = sp.max - bare[sp.key]!;
      let n = 0;
      for (const g of inOrder) {
        if ((STAT_TO_PRIORITY[g.stat] ?? g.stat) !== sp.key) continue;
        room -= gemGain(g);
        if (room < 0) break;
        n++;
      }
      return Math.min(n, talismanSlots + eeSlots);
    });
    // The gain is an estimate, the sheet rounds: failing that, none of them.
    for (const kept of fitting.some((n) => n > 0) ? [fitting, fitting.map(() => 0)] : [fitting]) {
      const memoKey = `${key}|${preGemCrc}|${over.map((sp, i) => `${sp.key}:${kept[i]}`).join()}`;
      let a = maxMemo.get(memoKey);
      if (!a) {
        const left = new Map(over.map((sp, i) => [sp.key, kept[i]!]));
        const usable = inOrder.filter((g) => {
          const key = STAT_TO_PRIORITY[g.stat] ?? g.stat;
          const n = left.get(key);
          if (n === undefined) return true;
          if (n > 0) left.set(key, n - 1);
          return n > 0;
        });
        a = allocateGemsServingMins(usable, talismanSlots, eeSlots, [], preGemCrc, wantCritCap);
        maxMemo.set(memoKey, a);
      }
      const delta = a.delta ?? NO_GEMS;
      const fs = composeCombo(delta);
      if (passesSpecs(fs, statFilterSpecs)) return { fs, alloc: a.alloc, delta };
    }
    const socketed = composeCombo(undefined);
    return passesSpecs(socketed, statFilterSpecs) ? { fs: socketed, alloc: { talisman: [], ee: [] }, delta: undefined } : null;
  };
  const serveMinFilters = (
    fs: FinalStats,
    gemsOf: TalismanGems,
    preGemCrc: number,
    appliedDelta: GemOverride,
    talisman: GearPiece,
  ): { fs: FinalStats; alloc: { talisman: number[]; ee: number[] }; delta: GemOverride | undefined } | null => {
    const fsRec = fs as unknown as Record<string, number>;
    let missed = false;
    for (let i = 0; i < statFilterSpecs.length; i++) {
      const sp = statFilterSpecs[i]!;
      const v = fsRec[sp.key];
      if (typeof v === "number" && v < sp.min) { missed = true; break; }
    }
    if (!missed) return serveMaxFilters(fsRec, gemsOf, preGemCrc, appliedDelta);
    // The serving allocation starts from no gem at all, so the shortfalls are
    // measured on the sheet WITHOUT gems. Measured with the applied gems, a
    // stat they already fed came out short by their worth (one ATK gem in
    // the priority's allocation, a bound needing four: three placed, the
    // bound still missed); a bound met only thanks to them is served too.
    // Same sheet as `fs` when the applied delta touches no bound's axis.
    const bare = touchesMinAxis(appliedDelta)
      ? composeCombo(NO_GEMS) as unknown as Record<string, number>
      : fsRec;
    let node = gemMemo.root(gemsOf.key * 1_000_000 + preGemCrc);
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
      node.alloc = allocateGemsServingMins(gemsOf.scored, gemsOf.slots, eeSlots, mins, preGemCrc, wantCritCap);
    }
    const served = node.alloc;
    let byAlloc: { fs: FinalStats; alloc: { talisman: number[]; ee: number[] }; delta: GemOverride } | null = null;
    if (served.delta && !gemDeltaEquals(served.delta, appliedDelta)) {
      const servedFs = composeCombo(served.delta);
      if (passesSpecs(servedFs, statFilterSpecs)) byAlloc = { fs: servedFs, alloc: served.alloc, delta: served.delta };
    }
    if (byAlloc && mode !== "cp") return byAlloc;
    const socketed = composeCombo(undefined);
    if (!passesSpecs(socketed, statFilterSpecs)) return byAlloc;
    if (byAlloc && cpOf(byAlloc.fs, byAlloc.delta, talisman) >= cpOf(socketed, undefined, talisman)) return byAlloc;
    return { fs: socketed, alloc: { talisman: [], ee: [] }, delta: undefined };
  };
  // Minimums out of reach: at a boots node, then at an accessory, one sheet
  // with the most each bucket can still get (accessory, Talisman, gems, team
  // buffs). A minimum it misses is missed by every combo below, whatever their
  // gems: they are counted, not walked. The sheet never falls when a bucket
  // rises; `REACH_MARGIN` covers the rounding of another order of additions.
  const minSpecs = statFilterSpecs.filter((sp) => sp.min > -Infinity);
  const restBound = minSpecs.length > 0 ? talismanBound() : null;
  const accessoryBound = restBound && mostOf(accessoryAdds.map((a) => [a]));
  const boundBuckets = new Float64Array(BUCKET_ARRAY_LENGTH);
  const outOfReach = (from: Float64Array, ...bounds: Float64Array[]): boolean => {
    boundBuckets.set(from);
    applyBucketAdds(boundBuckets, curSetAdds);
    for (const b of bounds) for (let i = 0; i < b.length; i++) boundBuckets[i]! += b[i]!;
    const most = finalStatsFromBucketArray(baseline, scaling, boundBuckets) as unknown as Record<string, number>;
    return minSpecs.some((sp) => { const v = most[sp.key]; return typeof v === "number" && v + REACH_MARGIN < sp.min; });
  };
  /** The most each bucket gets from one of `options`, each a list of additions. */
  function mostOf(options: ReadonlyArray<readonly BucketAdds[]>): Float64Array {
    const most = new Float64Array(BUCKET_ARRAY_LENGTH).fill(options.length > 0 ? -Infinity : 0);
    for (const adds of options) {
      const one = new Float64Array(BUCKET_ARRAY_LENGTH);
      for (const a of adds) applyBucketAdds(one, a);
      for (let i = 0; i < one.length; i++) most[i] = Math.max(most[i]!, one[i]!);
    }
    return most;
  }
  /** The most a Talisman brings with the EE and the Chaos pieces: with their own
   *  gems, or with the best ones for each stat in every slot. */
  function talismanBound(): Float64Array {
    return mostOf(talismans.flatMap((_, ti) => {
      const { slots, scored, delta } = talismanGems[ti]!;
      const always = [...chaosAdds, ...(teamTopUps ? [teamTopUps[ti]!] : [])];
      const best: GemOverride = { flat: {}, pct: {} };
      const byStat = new Map<string, ScoredGem[]>();
      for (const g of scored) byStat.set(`${g.stat}|${g.percent}`, [...(byStat.get(`${g.stat}|${g.percent}`) ?? []), g]);
      for (const list of byStat.values()) {
        const { stat, percent } = list[0]!;
        const n = list.map((g) => g.value).sort((a, b) => b - a).slice(0, slots + eeSlots).reduce((sum, v) => sum + Math.max(0, v), 0);
        (percent ? best.pct : best.flat)[stat] = n;
      }
      const with1 = (gems: GemOverride) => [talismanAdds[ti]![1], ...(eeAdds ? [eeAdds[1]] : []), gemOverrideBucketAdds(gems), ...always];
      return [[talismanAdds[ti]![0], ...(eeAdds ? [eeAdds[0]] : []), ...always], with1(best), ...(delta ? [with1(delta)] : [])];
    }));
  }
  const ratingFilterSpecs = compileFilterSpecs(filters.ratingFilters);
  const nearColumn = columns && ctx.req.column && filters.ratingFilters[ctx.req.column]?.min != null ? ctx.req.column : null;
  const near = nearColumn && new TopKHeap(columnGemsKept(chunkCount), nearColumn, TALISMAN_VARIANTS_KEPT);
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
            if (restBound && outOfReach(prefix[4]!, accessoryBound!, restBound)) {
              permutations += accessories.length * talismans.length;
              if (boots.armorSetId) decSet(setCount, boots.armorSetId);
              continue;
            }
            for (let ci = 0; ci < accessories.length; ci++) {
              if (aborted) break;
              pieces[5] = accessories[ci]!;
              // Prefix buckets — the 6 invariant pieces (weapon..accessory):
              // the boots bucket plus the accessory, cloned per combo by
              // `fillCombo`.
              prefixAcc.set(prefix[4]!);
              applyBucketAdds(prefixAcc, accessoryAdds[ci]!);
              if (restBound && accessories.length > 1 && outOfReach(prefixAcc, restBound)) {
                permutations += talismans.length;
                continue;
              }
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
                const gemsOf = talismanGems[ti]!;
                const { slots: talismanSlots, key: gemsKey, scored, delta: gemDelta, alloc, critGem } = gemsOf;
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
                  const cacheKey = gemsKey * 1_000_000 + preGemCrc;
                  let reached = capAllocCache.get(cacheKey);
                  if (!reached) {
                    const a = allocateGemsReachingCap(scored, talismanSlots, eeSlots, preGemCrc);
                    reached = { ...a, isDefault: gemDeltaEquals(a.delta, gemDelta) };
                    capAllocCache.set(cacheKey, reached);
                  }
                  if (!reached.isDefault) {
                    fs = composeCombo(reached.delta ?? undefined);
                    fsDelta = reached.delta ?? undefined;
                    gemAlloc = reached.alloc;
                    appliedDelta = reached.delta;
                  }
                } else if (critGemWasted(crcUncapped, critGem)) {
                  // No crc priority (e.g. SOLVE CP raw-gem fallback): just avoid
                  // overshoot. `critGemWasted` ⟺ ≥1 crit gem landed past the cap;
                  // reallocate this combo's pre-gem CHC so wasted crit gems
                  // become useful non-crit ones. Untriggered combos pay nothing.
                  const preGemCrc = crcUncapped - defaultCrcGem;
                  const cacheKey = gemsKey * 1_000_000 + preGemCrc;
                  let capped = capAllocCache.get(cacheKey);
                  if (!capped) {
                    const a = allocateGemsCapped(scored, talismanSlots, eeSlots, preGemCrc);
                    capped = { ...a, isDefault: gemDeltaEquals(a.delta, gemDelta) };
                    capAllocCache.set(cacheKey, capped);
                  }
                  // Mirror the cap-reaching path: when the capped allocation
                  // lands on the exact same delta as the default greedy, the
                  // recompose would be a bit-identical no-op — skip it.
                  if (!capped.isDefault) {
                    // SOLVE CP: the default allocation is the
                    // marginal-CP one (`allocateGemsByCp`), the capped one walks
                    // the linear CP-weight order — it can lose CP (Astei: up to
                    // 14 324 on one build). Keep whichever composes to the
                    // higher CP (a tie keeps the default) — the only case that
                    // composes both sheets.
                    let keepDefault = false;
                    if (mode === "cp") {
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
                  // A bound missed with gems applied: serve it (see
                  // `serveMinFilters`), else drop the combo as before.
                  if (!appliedDelta) continue;
                  const served = serveMinFilters(fs, gemsOf, crcUncapped - defaultCrcGem, appliedDelta, talisman);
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

                if (!passesRatingSpecs(ratings, score, ratingFilterSpecs)) {
                  if (near && ratings[nearColumn!] >= near.floor && ratings[nearColumn!] < filters.ratingFilters[nearColumn!]!.min!) {
                    const uids = pieces.slice(0, 7).map((p) => p!.uid);
                    if (ee) uids.splice(6, 0, ee.uid);
                    near.push({ pieceUids: uids, gemAllocation: gemAlloc, finalStats: fs, ratings, score, cp: null, upg: 0 });
                  }
                  continue;
                }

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
  return { builds, columnBuilds, nearBuilds: near?.toSorted() ?? [], permutations, searched, brokenSetsRejected };
}

/** Builds of each chunk whose gems are picked again for `SolveRequest.column`.
 *  They rank here with the priority's gems, far from their order with the
 *  column's: at 20, the best outfit of a real account was missed, or not, with
 *  the number of workers (30/12: 551 334 EHP at 8, 634 388 at 16). As many in
 *  all with few chunks as with many (R-611): the number of workers counts much
 *  less, not nothing — `topK` bounds them, and one chunk may hold them all. */
export const columnGemsKept = (chunks: number): number => Math.max(400, Math.ceil(8000 / Math.max(1, chunks)));

/** A chunk's `columnBuilds`, its best builds of the column the hero is judged
 *  on with the gems that raise it (`withColumnGems`), within the solve's
 *  filters. One already there is replaced; one of `builds` stays as it is too,
 *  and with a CP bound every one does: the CP is only checked afterwards
 *  (`finalizeBuilds`), other gems can take the build out of it. Those under the
 *  column's Min join them when their gems meet it (`nearBuilds`). */
export function withGemsForColumn(ctx: SolveContext, { builds, columnBuilds, nearBuilds }: Pick<SolveChunkResult, "builds" | "columnBuilds" | "nearBuilds">): SolveBuild[] {
  const column = ctx.req.column;
  if (!column) return columnBuilds;
  const best = new TopKHeap(columnGemsKept(ctx.req.chunkCount), column, TALISMAN_VARIANTS_KEPT);
  for (const list of [builds, columnBuilds]) for (const b of list) best.push(b);
  const accepts = filterCheck(ctx);
  const out = new Set(columnBuilds);
  for (const b of best.toSorted()) {
    const g = withColumnGems(ctx, b, column, accepts);
    if (!g) continue;
    if (!ctx.req.filters.ratingFilters.cp) out.delete(b);
    out.add(g);
  }
  for (const b of nearBuilds) {
    const g = raisedToMin(ctx, b, column);
    if (g) out.add(g);
  }
  return [...out];
}

/** A build of `nearBuilds` with the gems that raise `column`, null when it
 *  still isn't within the solve's bounds. */
function raisedToMin(ctx: SolveContext, build: SolveBuild, column: ColumnRef["column"]): SolveBuild | null {
  const stats = compileFilterSpecs(ctx.req.filters.statFilters);
  const g = withColumnGems(ctx, build, column, (b) => passesSpecs(b.finalStats, stats));
  return g && filterCheck(ctx)(g) ? g : null;
}

/** Whether a build is within the solve's stat and rating bounds (CP and
 *  upg aside: `finalizeBuilds`). */
function filterCheck(ctx: SolveContext): (b: SolveBuild) => boolean {
  const stats = compileFilterSpecs(ctx.req.filters.statFilters);
  const ratings = compileFilterSpecs(ctx.req.filters.ratingFilters);
  return (b) => passesSpecs(b.finalStats, stats) && passesRatingSpecs(b.ratings, b.score, ratings);
}

/** The first build of each piece combination: a solve's two searches
 *  (`SolveArgs.column`, `CpRef`) meet on the combinations their pools share. The one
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
  // SOLVE CP's two searches give the same pieces other gems and Chaos pieces: the higher CP stays.
  const builds = distinctBuilds(mode === "cp" ? [...allBuilds].sort((a, b) => compareBuilds(a, b, mode)) : allBuilds, seen);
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
  const forced = req.minReactor && ctx.chaos.find((p) => p.slot === "chaosReactor");
  const minReactor = forced ? { uid: forced.uid } : null;
  const module = ctx.chaos.find((p) => p.slot === "chaosModule");
  const moduleMissed = (req.filters.options.keepCurrent && module?.equippedBy === req.heroUid) || req.filters.options.emptySlots?.includes("chaosModule")
    ? null : moduleEffectMissed(req.filters.chaos, module);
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
    const onTalisman = byUid.get(b.pieceUids[b.pieceUids.length - 1] ?? "")?.gemSlots;
    const placed = placeGems(b.gemAllocation, { talisman: onTalisman, ee: ee?.gemSlots }, isCrit, removeCost, (id) => !req.inventory.gemsAnyLevel && isLowGem(id, req.game.gems));
    // None proposed: the Talisman keeps its own beside an EE's that are planned.
    const gemAllocation = ctx.heldEeGems ? { talisman: placed.talisman.length > 0 ? placed.talisman : [...(onTalisman ?? [])], ee: [...ctx.heldEeGems] } : placed;
    out.push({ ...b, gemAllocation, cp, upg, ratings, chaosUids, ...(req.cpRef ? { cpRef: req.cpRef } : {}), ...(minReactor ? { minReactor } : {}), ...(moduleMissed ? { moduleMissed } : {}), ...(alts ? { alternatives: alts } : {}), ...(emptySlots.length ? { emptySlots } : {}), ...(req.filters.options.noGems ? { noGems: true as const } : {}) });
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
 *  the priority's gems: listed once. A build of SOLVE CP's second search is
 *  weighed on that search's reference again (`SolveBuild.cpRef`), one found with
 *  another reactor for the Mins keeps it (`SolveBuild.minReactor`). Returned sorted by `req.mode`. Throws as `prepareContext` does. */
export async function reevaluateBuilds(req: SolveRequest, builds: readonly SolveBuild[]): Promise<SolveBuild[]> {
  const pins = new Set<string>(req.pinPieceUids ?? []);
  for (const b of builds) for (const u of b.pieceUids) if (u) pins.add(u);
  const contexts = new Map<string, SolveContext>();
  const contextOf = ({ cpRef, minReactor }: SolveBuild): SolveContext => {
    const key = JSON.stringify([cpRef, minReactor]);
    let ctx = contexts.get(key);
    if (!ctx) contexts.set(key, ctx = prepareContext({ ...req, pinPieceUids: [...pins], ...(cpRef ? { cpRef } : {}), ...(minReactor ? { minReactor } : {}) }));
    return ctx;
  };
  const out: SolveBuild[] = [];
  for (const b of builds) {
    const ctx = contextOf(b);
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
    const { builds: found, nearBuilds } = await solveChunk({ ...ctx, pools }, 0, 1, 1, { tickEvery: Number.MAX_SAFE_INTEGER });
    const best = [...found].sort((x, y) => compareBuilds(x, y, req.mode))[0];
    const rated = best ? (b.gemsFor && withColumnGems(ctx, best, b.gemsFor, filterCheck(ctx))) || best
      : b.gemsFor && nearBuilds[0] ? raisedToMin(ctx, nearBuilds[0], b.gemsFor) : null;
    if (rated) out.push(...finalizeBuilds(ctx, [rated], req.mode));
  }
  return distinctBuilds(out, new Set()).sort((x, y) => compareBuilds(x, y, req.mode));
}

/** One build scored as `req`'s solve scores its own (its gems, Chaos pieces,
 *  target, buffs, projection), the pieces kept: the build pinned for Compare,
 *  after a solve with other filters. `outside`: those filters rule it out — a
 *  piece they leave out, a set, a bound; it is scored all the same. The EE is
 *  the one the hero wears. Null when a piece is gone from the inventory. */
export async function rateBuild(req: SolveRequest, build: SolveBuild): Promise<{ build: SolveBuild; outside: boolean } | null> {
  const ee = req.inventory.gear.find((g) => g.slot === "exclusive" && g.equippedBy === req.heroUid && !build.emptySlots?.includes("exclusive"));
  const pieceUids = [...build.pieceUids.slice(0, 6), ...(ee ? [ee.uid] : []), build.pieceUids[build.pieceUids.length - 1]!];
  const { cpRef: _cpRef, minReactor, gemsFor, ...rest } = build;
  const own: SolveBuild = { ...rest, pieceUids, ...(gemsFor && req.mode === "score" ? { gemsFor } : {}) };
  const { filters } = req;
  const open: SolveRequest["filters"] = {
    ...filters, setPlans: [], excludedSets: [],
    options: { ...filters.options, allowBrokenSets: true, emptySlots: [...(build.emptySlots ?? [])] },
  };
  const tries: Array<{ free: boolean; filters: SolveRequest["filters"]; build: SolveBuild }> = [
    { free: false, filters, build: own },
    ...(minReactor ? [{ free: false, filters, build: { ...own, minReactor } }] : []),
    // Its gems go to the minimums first, as long as they can be met.
    { free: true, filters: open, build: own },
    { free: true, filters: { ...open, statFilters: {}, ratingFilters: {} }, build: own },
  ];
  for (const t of tries) {
    const [rated] = await reevaluateBuilds({ ...req, filters: t.filters, onlyPieces: { uids: pieceUids, free: t.free } }, [t.build]);
    if (rated) return { build: rated, outside: t.free };
  }
  return null;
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

/** By how much a bound must miss a minimum to rule combos out, in the stat's unit. */
const REACH_MARGIN = 1;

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
