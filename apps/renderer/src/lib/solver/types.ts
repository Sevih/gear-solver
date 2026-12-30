/**
 * Solver contract — the message shapes exchanged between the BuilderScreen
 * (main thread) and the worker pool. Pure types, no runtime code.
 */
import type { DeclaredBuffs } from "./givenBuffs.js";
import type { TargetChoice, TargetHero } from "./target.js";
import type { ChaosPrefs } from "../chaos/chaosPrefs.js";
import type { GameData, Inventory, UserGeasLevels } from "@gear-solver/core";
import type { FinalStats, TeamBuff } from "../composeBuild.js";
import type { PrecomputedSolveContext, ReforgeMode } from "./engine.js";
import type { CheapRatings } from "./ratings.js";
import type { HeroPriority } from "../storage/heroPriority.js";
import type { ModuleMissed } from "../chaos/chaosPick.js";
import type { PresetHolds } from "../presets/presetHolds.js";
import type { SingularityGrade } from "../singularityPassives.js";

/** How much of the OTHER heroes' equipped gear the solver may pull into the
 *  candidate pool (the selected hero's own gear + free gear is always in):
 *   - `"none"`  — own + free only;
 *   - `"lower"` — also gear on heroes of STRICTLY lower priority (see
 *                 `heroPriority`) — never strips an equal/higher-priority hero;
 *   - `"all"`   — any equipped gear (legacy behavior). */
export type EquippedScope = "none" | "lower" | "all";

/** Sort objective for the solver:
 *  - `"score"` (SOLVE)    — Σ priority × normalized stat
 *  - `"cp"`    (SOLVE CP) — in-game CalcBattlePower
 */
export type SolveMode = "score" | "cp";

/** One set requirement inside a plan: the build must equip at least `count`
 *  pieces of `setId`. */
export interface SetCond {
  setId: string;
  count: number;
}

/** A single AND-clause: every cond must hold simultaneously (e.g. a fixed
 *  2pc + a 2pc from a pool → `[{A,2},{B,2}]`). */
export type SetPlan = SetCond[];

/** Effect chip state — same encoding as the Builder's reducer. */
export type EffectConstraint = "required" | "excluded";
/** Talisman effect state. `preferred` (set by a recommendation only) narrows
 *  the talisman pool to the preferred effects when the hero can use at least
 *  one of them, and leaves it open otherwise — never 0 builds because of it. */
export type TalismanEffectConstraint = EffectConstraint | "preferred";

/** Snapshot of every Builder filter the worker needs. The orchestrator
 *  serializes the SolverFilters reducer state into this shape (Sets become
 *  arrays for postMessage compatibility). */
export interface SolveFilters {
  options: {
    /** "Maxed only" = NO extrapolation: the reforge mode becomes an investment
     *  FLOOR (pieces already at that state or better), pieces are scored on
     *  their real captured rolls and the reforge projection is skipped. With
     *  reforgeMode "disable" there is no gate (any piece, as-is). See the
     *  mode-aware gate in `precomputeContext.allow()`. */
    onlyMaxed: boolean;
    /** Reforge-mode preview: "disable" (gear as captured) | "classic" (+10R6,
     *  6 ticks, no passive) | "ascended10" (+10R9 — +10R6's main stat with 3
     *  extra reforges, still no passive) | "ascended" (+15R9, 9 ticks + the +15
     *  Singularity passive). Replaces the old `useReforged` boolean. */
    reforgeMode: ReforgeMode;
    /** Which equipped gear (on OTHER heroes) may enter the pool — see
     *  `EquippedScope`. Replaces the old `includeEquippedOnOthers` boolean
     *  (true → "all", false → "none"); "lower" reads `heroPriority`. Absent →
     *  treated as "all" for back-compat with older payloads. */
    equippedScope?: EquippedScope;
    keepCurrent: boolean;
    /** When false, every armor piece in a build must belong to a completed set
     *  (no singleton / null-set filler) — and the armor pools are pre-pruned to
     *  set-admissible pieces. True (default) keeps the legacy behavior where a
     *  partial set requirement (e.g. a single 2pc) lets any piece fill the free
     *  slots. Absent → treated as true for back-compat with older payloads. */
    allowBrokenSets?: boolean;
    /** Project the Transistone potential (`lib/solver/reroll.ts`): one
     *  substat line of a 6★ Legendary climbs to stage 4 (to stage 3 when the
     *  piece already has a stage-4 line). Skipped under `onlyMaxed`, like the reforge projection. Absent →
     *  false (payloads from before the field). */
    rerollPotential?: boolean;
    /** Slots the hero must leave empty (sevih, 16/12): engine slot names
     *  (weapon … accessory, ooparts, exclusive, chaosReactor, chaosModule).
     *  Every build keeps them empty (`""` in `pieceUids`), the sets count on
     *  the other pieces. For heroes meant to die early in a fight, their gear
     *  better spent on the survivors. Absent → none. */
    emptySlots?: string[];
    /** Count no gem at all (sevih, 23/12): neither those socketed on the
     *  Talisman and the EE nor those of the inventory; both pieces stay.
     *  Absent → false. */
    noGems?: boolean;
  };
  /** Hero UIDs whose currently-equipped gear is locked out of the pool. */
  excludedHeroes: string[];
  /** Per-final-stat min/max bands (engine stat keys: atk, def, hp, …). */
  statFilters: Record<string, { min?: number; max?: number }>;
  /** Per-rating min/max bands (hps, ehp, ehps, dmg, dmgs, mcd, mcds, dmgh, cp, score, upg). */
  ratingFilters: Record<string, { min?: number; max?: number }>;
  /** Priority weights driving Score + the Top-% per-slot prune. */
  priority: Record<string, number>;
  /** Per-slot pool retention pct after priority scoring (5..100). */
  topPct: number;
  /** Per-slot OR-list of acceptable main stat engine keys. Empty inner = any. */
  mainPicks: Record<string, Record<string, boolean>>;
  /** Per-slot main stat engine keys ruled out: a piece carrying one of them is
   *  dropped before the acceptables are checked. Absent → none (payloads from
   *  before the field). */
  mainExcludes?: Record<string, Record<string, boolean>>;
  /** Set requirements as an OR-list of AND-plans: the build is valid iff AT
   *  LEAST ONE plan is fully satisfied. Empty = no set requirement. The UI /
   *  preset translator expands its authoring shortcuts (4pc-among-N, 2pc+2pc,
   *  fixed-2pc + mix) into this explicit form; the engine stays dumb. */
  setPlans: SetPlan[];
  /** Set ids hard-filtered out of the pool — orthogonal to `setPlans`. */
  excludedSets: string[];
  weaponEffectPicks: Record<string, EffectConstraint>;
  accessoryEffectPicks: Record<string, EffectConstraint>;
  /** Talisman effect picks, keyed on `setId` like the weapon/accessory ones.
   *  Absent → no talisman constraint (payloads from before the field). */
  talismanEffectPicks?: Record<string, TalismanEffectConstraint>;
  /** +15 passive picks per group ("weapon", "accessory", "armor" = the four
   *  armor pieces), keyed on the passive family (Singularity option name):
   *  `excluded` drops a piece carrying it at any grade; any `required` in a
   *  group keeps only the pieces carrying one of them at its `minGrade` or
   *  better (a piece without a passive fails). Absent → no passive constraint
   *  (payloads from before the field). */
  passivePicks?: Record<string, Record<string, { state: "required" | "excluded"; minGrade: SingularityGrade }>>;
  /** Minimum gear quality tier to admit into the pool (rollable-sub slots
   *  only; Talisman / EE have no quality and are always kept). Null = no
   *  quality gate. One of "poor" | "decent" | "good" | "excellent" |
   *  "perfect" — pieces below it are dropped before the cartesian loop. */
  minQuality: string | null;
  /** Chaos reactor / module preferences (a reco's `Reactor` / `Module`,
   *  `lib/chaos/chaosPrefs.ts`). Absent → none: the reactor by the solve's
   *  objective, the module of best level. */
  chaos?: ChaosPrefs;
  /** The boss the damage ratings score against. Absent → the reference enemy. */
  target?: TargetChoice;
  /** The buffs in force (`givenBuffs.ts`). */
  buffs?: DeclaredBuffs;
}

/** The reference of a search whose pieces are picked on a rating column. */
export interface ColumnRef {
  column: "dmg" | "dmgs" | "ehp" | "ehps";
  pieceUids: string[];
  /** Its gems; absent: those socketed. */
  gemAllocation?: { talisman: number[]; ee: number[] };
}

/** The outfit SOLVE CP weighs the gems and the Chaos pieces on in its second
 *  search: the best build of the first one, in place of the worn gear. */
export interface CpRef {
  pieceUids: string[];
  chaosUids: string[];
  gemAllocation: { talisman: number[]; ee: number[] };
}

/** The weights that steer a solve (pieces, reforge ticks, gems): none in SOLVE
 *  CP, whatever the hero's priority — it still scores the rows. */
export function steeringPriority(mode: SolveMode, priority: Record<string, number>): Record<string, number> {
  return mode === "cp" ? {} : priority;
}

/** Solve request — main thread → worker. Each worker in the pool gets one
 *  of these, differing only in `chunkIndex` (its partition of the first slot). */
export interface SolveRequest {
  type: "solve";
  /** Monotonic id per solve round (assigned by the orchestrator). The worker
   *  echoes it on every output so the orchestrator can drop stale messages
   *  from a superseded run. The worker also uses it internally to detect
   *  that its own coroutine has been replaced by a newer `solve`/`cancel`
   *  and bail out instead of posting. */
  solveId: number;
  mode: SolveMode;
  heroUid: string;
  inventory: Inventory;
  game: GameData;
  userGeasLevels: UserGeasLevels | null;
  userCodexLevel: number | null;
  /** Account-global hero priority ranks (charUid → unique int; absent =
   *  unranked = lowest). Read by `allow()` only when `options.equippedScope`
   *  is `"lower"` — gear on a strictly-lower-priority hero may be pooled. */
  heroPriority: HeroPriority;
  /** Account-global "never use" piece UIDs (Inventory right-click → exclude).
   *  Dropped from every slot pool in `allow()` before the cartesian. Absent =
   *  none excluded. Distinct from `filters.excludedHeroes` (per-hero gear). */
  excludedPieceUids?: string[];
  /** pieceUid → heroUid of the worklist entry claiming it (unapplied changes
   *  only — see `worklistClaims` in storage/worklist.ts). A claimed piece is
   *  treated as if EQUIPPED on the claiming hero, so the `equippedScope` +
   *  rank rules apply to worklist reservations exactly like to real equipment
   *  (solving hero B won't take what hero A's queued build reserved, unless
   *  the scope/rank would let B strip A anyway). Absent = no claims. */
  worklistClaims?: Record<string, string>;
  /** In-game presets' pieces with their ranks (`presetHolds`). With
   *  `targetPresetNum` set, the pieces of every preset not STRICTLY lower
   *  priority than the target are out of the piece pool (`presetBlockedUids`),
   *  the gems they hold out of the gem pool (`heldGemsAgainst`). Stacks
   *  with the rules above. Absent = no preset rule. */
  presetHolds?: PresetHolds;
  /** The preset being optimized ("Optimize preset →"), null/absent for a
   *  plain hero solve — then only the locks apply. */
  targetPresetNum?: number | null;
  /** Talisman / EE uids whose socketed gems stay out of the gem pool (never
   *  the piece pools) — the « Never use » pieces and, in team context, those of
   *  the builds retained by the team's other members (`reservedGemPieces`). Absent = none. */
  gemReservedPieceUids?: string[];
  /** Gems out of the pool wherever they sit, one id per copy — those the
   *  team's other builds take from a piece none of them wears
   *  (`reservedGemIds`). Absent = none. */
  gemReservedIds?: number[];
  /** The gems of the hero's EE when a preset above holds it (« Re-optimize
   *  presets »; aimed at a preset, read off `presetHolds`): they stay on it and
   *  count, the solve fills the Talisman only (R-607). */
  heldEeGems?: number[];
  /** Talisman main stat keys (`mainStatKeysOf`) out of the Talisman pool — in
   *  team context, the mains of the Talismans retained by the members placed
   *  before (`reservedTalismanMains`): a Talisman's main applies to the whole
   *  team and doesn't stack. Never the member's `mainExcludes`. Absent = none. */
  reservedTalismanMains?: string[];
  /** The main stats of the Talismans the team's OTHER members retain, one per
   *  stat key (the strongest, `teamTalismanBuffs`) — in team context, a fixed
   *  input of the member's solve: each combo's sheet takes, per stat,
   *  max(team, its own Talisman's) (`teamBuffTopUp`), so they move its stats,
   *  bounds and Score, never its CP (the in-game `CalcBattlePower` reads the
   *  hero's own sheet, without them) nor its pools. Absent = none. */
  teamTalismanBuffs?: TeamBuff[];
  /** Every member of the team, the hero included (a target's passives count
   *  them). Absent = unknown, a plain hero solve. */
  teamMembers?: TargetHero[];
  /** Pieces kept through the combo-budget prune (Top % < 100) and the SOLVE CP
   *  dominance prune whatever their rank — the pieces of the result row a
   *  "Min ≥ / Max ≤" was set from, on the solve that gesture launches only, so
   *  that row stays reachable under its own bound (a Min re-splits the prune's
   *  budget, `keepTopUnion`). Absent = no such pin (every other solve). */
  pinPieceUids?: string[];
  /** Set to rate one build (`rateBuild`): each slot's pool is its piece alone,
   *  if the filters let it in, or whatever they say of it (`free`). */
  onlyPieces?: { uids: string[]; free: boolean };
  /** Set on a solve's second search (`SolveArgs.column`): the combo-budget
   *  prune ranks each piece by the `column` rating of the `pieceUids` build
   *  with that piece in its slot, instead of its priority score. The build is
   *  the best of that column the first search found, or the equipped one. */
  columnRef?: ColumnRef;
  /** Set on SOLVE CP's second search, always run after the first
   *  (`SolverOrchestrator`): see `CpRef`. */
  cpRef?: CpRef;
  /** Set on the search run again after one that found nothing: every Min keeps
   *  its best pieces in each slot, and so do all the Mins together. */
  minRescue?: true;
  /** Set on a search run again because the Mins let no build through: the
   *  reactor to try (`reactorForMins`), or the one that search found builds with. */
  minReactor?: "worn" | "best" | { uid: string };
  /** The rating column the hero is judged on (`SolveArgs.column`): the best
   *  builds of it also get the gems that raise it (`columnGems.ts`). */
  column?: ColumnRef["column"];
  /** Captured per-character skill levels. `chainPassive` is the auto-leveled
   *  Skill_5 row (not user-controllable) but it contributes additively to
   *  CP via the `skillSum` term, so feeding 0 would under-report CP for any
   *  character with chainPassive > 0. */
  userSkills: { first: number; second: number; ultimate: number; chainPassive: number };
  filters: SolveFilters;
  /** Top-K builds the worker keeps in its local heap before sending up
   *  to the orchestrator for merge. Larger K = better recall but more bytes. */
  topK: number;
  /** This worker's slice of the partitioned first slot. */
  chunkIndex: number;
  /** Total workers in the pool (== chunkCount). */
  chunkCount: number;
}

/** Bumps the worker's generation counter — any in-flight `runSolve` whose
 *  captured generation no longer matches bails out instead of posting. */
export interface CancelMessage {
  type: "cancel";
}

/** One-shot "here is the constant data" message, broadcast to every worker
 *  when the pool is created or the captured game/inventory changes. The worker
 *  caches both and re-attaches them to each subsequent `SolveRequestMsg`, so
 *  the heavy `game` + `inventory` graphs are structured-cloned ONCE per worker
 *  lifetime instead of on every solve fan-out. */
export interface InitMessage {
  type: "init";
  /** Absent = unchanged: a move in game changes the inventory only, and the
   *  tables are the heavier half of the clone. */
  game?: GameData;
  inventory?: Inventory;
}

/** Per-solve message on the wire — the full `SolveRequest` minus the constant
 *  `game` + `inventory` (sent once via `InitMessage`, cached worker-side). The
 *  worker re-merges the cached pair before handing a complete `SolveRequest`
 *  to the engine, so engine signatures are unchanged. */
export interface SolveRequestMsg extends Omit<SolveRequest, "game" | "inventory"> {
  /** Shared precompute (per-slot filtered pools, baseline, scoredGems, …)
   *  built once by the orchestrator on the main thread and broadcast to
   *  every worker. */
  precomputed: PrecomputedSolveContext;
}

/** Pre-solve pool-size estimate — main thread → the orchestrator's dedicated
 *  estimate worker. Runs the exact `precomputeContext` a solve would (same
 *  filters + mode → same prunes, so the guard-rail numbers match what the
 *  solve will actually walk) but returns ONLY the per-slot pool sizes.
 *  Rides outside the solve lifecycle: matched by its own `estimateId`,
 *  never touches the worker's solve generation. Same lean shape as
 *  `SolveRequestMsg` (game/inventory cached via `InitMessage`). */
export interface EstimateRequestMsg {
  type: "estimate";
  /** Monotonic per-estimate id — the orchestrator keeps only the latest
   *  pending estimate and drops stale responses. */
  estimateId: number;
  mode: SolveMode;
  heroUid: string;
  userGeasLevels: UserGeasLevels | null;
  userCodexLevel: number | null;
  heroPriority: HeroPriority;
  excludedPieceUids?: string[];
  worklistClaims?: Record<string, string>;
  presetHolds?: PresetHolds;
  targetPresetNum?: number | null;
  gemReservedPieceUids?: string[];
  gemReservedIds?: number[];
  heldEeGems?: number[];
  reservedTalismanMains?: string[];
  userSkills: { first: number; second: number; ultimate: number; chainPassive: number };
  filters: SolveFilters;
}

/** Estimate response. `poolSizes` is null when the precompute threw (e.g. the
 *  hero is missing compose ingredients) — the Builder then hides the banner
 *  instead of surfacing an error for a background computation. */
export interface EstimateResultMsg {
  type: "estimate";
  estimateId: number;
  poolSizes: PoolSizes | null;
}

export type WorkerInput = SolveRequestMsg | CancelMessage | InitMessage | EstimateRequestMsg;

/** One ranked build returned by the solver. UIDs only — main thread looks
 *  up the full piece data from its inventory map for the table + bottom band. */
export interface SolveBuild {
  /** Piece UIDs in the engine's slot order: weapon, helmet, armor, gloves,
   *  boots, accessory, exclusive, ooparts (the talisman last — `variantSignature`).
   *  8 with an EE in the solve, 7 without one: read a slot through
   *  `engineSlotUids` / `buildSlotUid` (`buildSlots.ts`), never by index.
   *  Display order is separate: the bottom band keys pieces by slot and lays
   *  them out by `HERO_GRID`. */
  pieceUids: string[];
  /** Gem allocation the build was scored with — OptionIDs in slot order
   *  (length up to 5 each), 0 = empty. Surfaced so the UI can show the
   *  user "to reach this build, socket these gems here". */
  gemAllocation: { talisman: number[]; ee: number[] };
  /** The gems were picked for this rating column, not by the priority
   *  (`columnGems.ts`): the same pieces can also be listed with the latter. */
  gemsFor?: ColumnRef["column"];
  finalStats: FinalStats;
  ratings: CheapRatings;
  /** SOLVE-mode score (Σ priority × normalized stat). */
  score: number;
  /** In-game Combat Power. Computed for the top-N only in SOLVE mode (lazy),
   *  always in SOLVE CP mode (since it's the sort key). Null when skipped. */
  cp: number | null;
  /** Number of slots whose `pieceUid` differs from what's currently equipped
   *  on the target hero — "how many physical swaps to reach this build".
   *  0 = the build IS the current loadout (only the gem reallocation might
   *  differ). Filled in by `finalizeBuilds` on the top-N. */
  upg: number;
  /** The Chaos reactor / module the build was scored with (reactor first),
   *  the same for every build of a solve (`precomputeContext`, `chaosPick.ts`);
   *  outside `pieceUids` and `upg`. Filled in by `finalizeBuilds`; absent on
   *  builds saved before the field. */
  chaosUids?: string[];
  /** What the build's gems and Chaos pieces were weighed on, when it comes from
   *  SOLVE CP's second search: `reevaluateBuilds` weighs them there again.
   *  Filled in by `finalizeBuilds`. */
  cpRef?: CpRef;
  /** The reactor a search tried for the Mins (`SolveRequest.minReactor`). */
  minReactor?: { uid: string };
  /** The module effects asked for aren't there (`moduleEffectMissed`), unless
   *  the slot is left empty or « Keep current » keeps the worn module. */
  moduleMissed?: ModuleMissed;
  /** Piece uid → the uids of the pieces equivalent to it (same stats for the
   *  build, `equivalents.ts`) that the solve left out in its favor, only for
   *  the pieces that have some. Filled in by `finalizeBuilds`. */
  alternatives?: Record<string, string[]>;
  /** Slots the build leaves empty (`options.emptySlots` of its solve): `""`
   *  in `pieceUids` for a gear slot, no EE / Chaos piece. Equip and the
   *  Worklist take off what the hero wears there (`takeOffsOf`). Filled in by
   *  `finalizeBuilds`, absent when none. */
  emptySlots?: string[];
  /** Solved without any gem (`options.noGems`): stats, Score and CP are the
   *  gear's alone. Filled in by `finalizeBuilds`, absent otherwise. */
  noGems?: true;
  /** The stats Revenge (ATK), Patience (DEF) and Swiftness (SPD) change with
   *  the hero at 50 % HP, only those: the build's sheet with their combat buff
   *  at that HP (`lostHpSetBuffs`). Never in `finalStats`, the Score, the
   *  bounds nor the CP (the game's sheet, sevih 18/12); the Optimizer shows
   *  them in « @50% » columns. Absent without such a set. */
  halfHp?: { atk?: number; def?: number; spd?: number };
}

/** Per-slot pool stats for the footer. Sent once at the start of each solve
 *  (after pre-filter, before the cartesian loop). */
/** Per-slot pool counts. `otherMain` = in an emptied slot, the pieces that
 *  only miss the main stats picked. `mainExcluded` = pieces that passed every earlier
 *  gate but carried an excluded main stat, `passiveExcluded` = pieces dropped
 *  by the +15 passive picks — name the cause when a slot comes back empty. */
export type PoolSizes = Record<string, { hit: number; of: number; mainExcluded?: number; passiveExcluded?: number; otherMain?: number }>;

/** Streaming progress — workers send this every ~100ms. Counters are
 *  CUMULATIVE per worker (not deltas) so the orchestrator can drop stale
 *  messages without double-counting. */
export interface SolveProgress {
  type: "progress";
  /** Echoed from the originating `SolveRequest` for stale-message filtering. */
  solveId: number;
  /** Cumulative permutations explored by this worker so far. */
  permutations: number;
  /** Cumulative permutations that survived all filters and got scored. */
  searched: number;
}

/** Final result message — fires once per worker when its chunk completes. */
export interface SolveResult {
  type: "result";
  solveId: number;
  builds: SolveBuild[];
  /** See `SolveChunkResult.columnBuilds`. */
  columnBuilds: SolveBuild[];
  permutations: number;
  searched: number;
  /** See `SolveChunkResult.brokenSetsRejected`. */
  brokenSetsRejected: number;
}

/** Why a completed solve came back empty when the per-slot pools don't say
 *  it (no slot at 0): `"brokenSets"` = every armor loadout was rejected by
 *  "Allow broken sets" off; `"filters"` = the search went to its end and no
 *  build passes the filters. */
export type SolveEmptyCause = "brokenSets" | "filters";

export interface SolveError {
  type: "error";
  solveId: number;
  message: string;
}

export type WorkerOutput = SolveProgress | SolveResult | SolveError | EstimateResultMsg;
