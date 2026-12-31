/**
 * Solver orchestrator — owns the pool of Web Workers, partitions the
 * first-slot pool across them, fans out the SolveRequest, merges per-worker
 * top-K heaps into the final ranked list, and streams aggregate progress
 * (P / S counters) back to the BuilderScreen.
 *
 * Workers are kept alive between solves (init cost = transferring the
 * inventory + game-data graph isn't trivial). A new solve() supersedes any
 * in-flight one via cancel() first.
 */
import type { TargetHero } from "./target.js";
import type { GameData, Inventory, UserGeasLevels } from "@gear-solver/core";
import SolverWorker from "../../workers/solver.worker.ts?worker";
import { ownEe } from "../heroes/ownEe.js";
import { debug, debugEnabled } from "../log.js";
import { availableCores, readSetting, settingDefault, WORKER_COUNT_CEILING } from "../settings.js";
import type { TeamBuff } from "../composeBuild.js";
import type { HeroPriority } from "../storage/heroPriority.js";
import type { PresetHolds } from "../presets/presetHolds.js";
import { hasPriority } from "../heroPriority/weights.js";
import { heroCannotCrit, withScorePriority } from "./noCrit.js";
import { compareBuilds } from "./topK.js";
import { maxPartitionChunks, mergeResults, precomputeContext, rateBuild, reevaluateBuilds, type PrecomputedSolveContext, type ReforgeTickWeights } from "./engine.js";
import { pickByRule } from "./pickRule.js";
import type {
  ColumnRef,
  EquippedScope,
  EstimateRequestMsg,
  InitMessage,
  PoolSizes,
  SolveBuild,
  SolveEmptyCause,
  SolveFilters,
  SolveMode,
  SolveRequest,
  SolveRequestMsg,
  WorkerOutput,
} from "./types.js";

/** One-solve diagnostic snapshot — populated only when `gs.debug.solver` is on,
 *  surfaced to the UI via `onResult` so the "Copy debug info" (Settings › Advanced) button can
 *  copy it as JSON. Splits the wall-clock into `precomputeMs` (main-thread pool
 *  build) vs `searchMs` (worker cartesian) so a slow solve is attributable at a
 *  glance instead of guessed at from a single total. */
export interface SolveDebugInfo {
  hero: string;
  mode: SolveMode;
  /** Top-% slider value — drives the CP combo budget / priority prune. */
  topPct: number;
  /** Whether an explicit per-stat priority was set (selects the prune ranking:
   *  priority → priorityScoreOf; else a CP proxy in CP mode or raw roll
   *  magnitude in Score mode — the combo budget bounds all three). */
  hasPriority: boolean;
  equippedScope: EquippedScope;
  workers: number;
  /** Workers actually dispatched (≤ pool, capped by the partition units). */
  chunks: number;
  /** Partition units (weapon × helmet × armor × gloves × boots pools,
   *  `maxPartitionChunks`) — the parallelism ceiling for this solve. The key
   *  keeps its name from when it was the largest pool's size. */
  maxPoolHit: number;
  poolSizes: PoolSizes;
  /** Main-thread precompute time (compose + per-slot prune + gem scoring). */
  precomputeMs: number;
  /** Worker cartesian time (fan-out → all workers merged). */
  searchMs: number;
  /** Full wall-clock incl. init broadcast + precompute + search. */
  totalMs: number;
  permutations: number;
  searched: number;
  merged: number;
  returned: number;
  topCp: number | null;
  topScore: number | null;
  /** CP of the currently-equipped build (CP mode only) — compare to topCp. */
  curCp: number | null;
  /** Combo-budget keep-counts per slot (weapon, helmet, armor, gloves, boots,
   *  accessory, ooparts), or null at topPct=100. Proves the budget prune ran and
   *  shows whether each slot was trimmed vs its pre-prune pool. */
  keeps: number[] | null;
  /** Required-set ids the prune preserves — a big list explains an armor pool
   *  that stays full despite a small keep-count (keepTopN re-adds set members). */
  requiredSets: string[] | null;
  perWorker: Array<{ w: number; perm: number; searched: number }>;
}

/** The one worker-count rule, shared by the Settings input and
 *  `resolveWorkerCount`: [1, min(cores, ceiling)] — the bounds of the
 *  `workerCount` entry of `lib/settings.ts`. More workers than logical cores
 *  only adds contention. `cores` defaults to `hardwareConcurrency` (4 when
 *  unavailable). */
export function clampWorkerCount(n: number, cores: number = availableCores()): number {
  return Math.max(1, Math.min(n, cores, WORKER_COUNT_CEILING));
}

/** Resolve how many solver workers to spawn. Default = `hardwareConcurrency - 1`
 *  (use every logical core but one, kept free for the main thread / UI). A valid
 *  manual override wins, through `clampWorkerCount` (a persisted count above
 *  the cores is brought back to the cores).
 *
 *  `override` lets a React caller pass the live setting value directly (for a
 *  reactive read-out) instead of going through localStorage: pass `undefined`
 *  (default) to read the persisted `gs.solver.workerCount` (`readSetting`), a
 *  number to force a manual count, or `null` to force the auto default. The
 *  non-React orchestrator always uses the localStorage path. */
export function resolveWorkerCount(override?: number | null): number {
  const cores = availableCores();
  const ov = override !== undefined ? override : readSetting("workerCount");
  if (ov != null && Number.isFinite(ov) && ov >= 1) return clampWorkerCount(Math.trunc(ov), cores);
  return clampWorkerCount(cores - 1, cores);
}

export interface OrchestratorCallbacks {
  /** `retry`: no build under the Mins so far, another search is running for
   *  them (`startRescue`): a solve can take several times as long (R-528). */
  onProgress(p: { permutations: number; searched: number; poolSizes?: PoolSizes; retry?: boolean }): void;
  /** `durationMs` = FULL wall-clock from solve() entry to this flush (whole
   *  milliseconds, incl. precompute), so the footer ⏱ reflects what the user
   *  actually waited — not just the worker search. `debug` is the per-solve
   *  diagnostic snapshot, present only when `gs.debug.solver` is on.
   *  `reforgeTickWeights` = the no-priority reforge weights the precompute
   *  projected with (null when unused) — the gear band re-projects with them.
   *  `emptyCause` explains an empty result the pool sizes can't (null
   *  otherwise, and on a user cancel). */
  onResult(
    builds: SolveBuild[], durationMs: number, debug: SolveDebugInfo | undefined,
    reforgeTickWeights: ReforgeTickWeights | null, emptyCause: SolveEmptyCause | null,
  ): void;
  /** The solve failed (precompute throw, worker crash or `error` message).
   *  No `onResult` follows: the other workers' builds are dropped, never shown
   *  as if they were the whole search. */
  onError(message: string): void;
  /** A further search of the solve failed: `onResult` just gave the builds of
   *  those before it. */
  onPartial?(message: string): void;
}

/** Args for the pre-solve pool-size estimate — a solve minus the result-set
 *  knobs (no topK/topN: nothing is searched, only the precompute runs). */
export type EstimateArgs = Omit<SolveArgs, "topK" | "topN">;

/** Minimum interval between `onProgress` emissions. Workers each post ~every
 *  100ms, so a 30-worker pool pushed up to ~300 React state updates/s through
 *  the callback — the aggregate is throttled here instead (≤ ~10 renders/s;
 *  the counters are cumulative so dropped intermediates lose nothing, and
 *  `flush()` emits the exact final totals). */
const PROGRESS_EMIT_MS = 100;

export interface SolveArgs {
  mode: SolveMode;
  heroUid: string;
  inventory: Inventory;
  game: GameData;
  userGeasLevels: UserGeasLevels | null;
  userCodexLevel: number | null;
  /** Account-global hero priority ranks (for the "≤ lower priority" scope). */
  heroPriority: HeroPriority;
  /** Account-global "never use" piece UIDs — dropped from every slot pool. */
  excludedPieceUids?: string[];
  /** Worklist reservations (pieceUid → claiming heroUid) — a claimed piece is
   *  treated as equipped on the claiming hero for the scope/rank rules. */
  worklistClaims?: Record<string, string>;
  /** In-game presets' pieces and ranks, and the preset being optimized
   *  (null for a hero solve) — see `presetBlockedUids`. */
  presetHolds?: PresetHolds;
  targetPresetNum?: number | null;
  /** Talisman / EE uids whose gems stay out of the gem pool (team context). */
  gemReservedPieceUids?: string[];
  gemReservedIds?: number[];
  /** The gems the hero's EE keeps, a preset above holding it (`SolveRequest.heldEeGems`). */
  heldEeGems?: number[];
  /** Talisman main stats out of the Talisman pool (team context: the earlier
   *  members' Talisman mains). */
  reservedTalismanMains?: string[];
  /** The other members' Talisman mains the stats count (team context;
   *  `SolveRequest.teamTalismanBuffs`). Solve only. */
  teamTalismanBuffs?: TeamBuff[];
  /** The team's members (`SolveRequest.teamMembers`). */
  teamMembers?: TargetHero[];
  userSkills: { first: number; second: number; ultimate: number; chainPassive: number };
  filters: SolveFilters;
  /** Per-worker local top-K (orchestrator merges → returns top-N). Default: `settingDefault("topK")`. */
  topK?: number;
  /** Final ranked list size returned to the UI. Default: `settingDefault("topN")`. */
  topN?: number;
  /** Pieces kept through the prunes — the row a cell's "Min ≥ / Max ≤" was
   *  set from (`SolveRequest.pinPieceUids`). */
  pinPieceUids?: string[];
  /** A SOLVE whose combo budget left pieces out searches twice: the pieces
   *  ranked by priority, then by this rating column (`SolveRequest.columnRef`),
   *  the results merged (sevih, 20/12). Absent = one search. */
  column?: ColumnRef["column"];
  /** SOLVE CP without its second search: enough to rank many heroes
   *  (« Suggest supporters »). */
  oneSearch?: boolean;
}

/** The per-solve wire payload of `args`, sans the constant game + inventory
 *  (cached worker-side via `init`) and the chunk fields. */
function leanSeedOf(args: SolveArgs, solveId: number, topK: number): Omit<SolveRequestMsg, "chunkIndex" | "chunkCount" | "precomputed"> {
  return {
    type: "solve",
    solveId,
    mode: args.mode,
    heroUid: args.heroUid,
    userGeasLevels: args.userGeasLevels,
    userCodexLevel: args.userCodexLevel,
    heroPriority: args.heroPriority,
    excludedPieceUids: args.excludedPieceUids,
    worklistClaims: args.worklistClaims,
    presetHolds: args.presetHolds,
    targetPresetNum: args.targetPresetNum,
    ...(args.gemReservedPieceUids?.length ? { gemReservedPieceUids: args.gemReservedPieceUids } : {}),
    ...(args.gemReservedIds?.length ? { gemReservedIds: args.gemReservedIds } : {}),
    ...(args.heldEeGems ? { heldEeGems: args.heldEeGems } : {}),
    ...(args.reservedTalismanMains?.length ? { reservedTalismanMains: args.reservedTalismanMains } : {}),
    ...(args.teamTalismanBuffs?.length ? { teamTalismanBuffs: args.teamTalismanBuffs } : {}),
    ...(args.teamMembers ? { teamMembers: args.teamMembers } : {}),
    userSkills: args.userSkills,
    filters: withScorePriority(args.filters, heroCannotCrit(args.game, args.inventory.characters, args.heroUid)),
    ...(args.mode === "score" && args.column ? { column: args.column } : {}),
    ...(args.pinPieceUids?.length ? { pinPieceUids: args.pinPieceUids } : {}),
    topK,
  };
}

/** The whole of a solve as one request, for a run without the workers. */
function lonelyRequest(args: SolveArgs): SolveRequest {
  return { ...leanSeedOf(args, -1, 1), game: args.game, inventory: args.inventory, chunkIndex: 0, chunkCount: 1 };
}

/** The `init` that brings a worker holding `held` up to date: what changed only. */
function initMessage(next: { game: GameData; inventory: Inventory }, held: { game: GameData | null; inventory: Inventory | null }): InitMessage {
  return {
    type: "init",
    ...(next.game !== held.game ? { game: next.game } : {}),
    ...(next.inventory !== held.inventory ? { inventory: next.inventory } : {}),
  };
}

/** The partition units of a search (`maxPartitionChunks`): a slot the
 *  precompute doesn't report caps nothing. */
function maxPoolHitOf(ps: PoolSizes): number {
  return maxPartitionChunks([
    ps.weapon?.hit ?? 1, ps.helmet?.hit ?? 1, ps.armor?.hit ?? 1, ps.gloves?.hit ?? 1, ps.boots?.hit ?? 1,
  ]);
}

const reactorOf = (c: PrecomputedSolveContext): string | undefined => c.chaos.find((p) => p.slot === "chaosReactor")?.uid;

export class SolverOrchestrator {
  private workers: Worker[] = [];
  private cb: OrchestratorCallbacks;
  /** Per-worker latest cumulative counters. Avoids double-counting when a
   *  progress message and the final result both carry overlapping totals. */
  private stats: Array<{ permutations: number; searched: number }> = [];
  private buf: SolveBuild[] = [];
  /** The finished workers' `columnBuilds` (see `SolveChunkResult`). */
  private columnBuf: SolveBuild[] = [];
  /** Σ of the finished workers' `brokenSetsRejected` (see `SolveEmptyCause`). */
  private brokenSetsRejected = 0;
  /** What the second search (SOLVE CP's, else `SolveArgs.column`) needs, until
   *  it starts: null on a solve without one. */
  private second: { args: SolveArgs; column: ColumnRef["column"] | "cp"; topK: number; first: PrecomputedSolveContext } | null = null;
  /** What the searches run again for the Mins need, and those still to try:
   *  the pieces the budget left out (`SolveRequest.minRescue`), then another
   *  reactor (`minReactor`). Null without a Min. */
  private rescue: { args: SolveArgs; topK: number; first: PrecomputedSolveContext; tries: Array<"pieces" | "worn" | "best">; reactors: Set<string | undefined> } | null = null;
  /** What the last of them ran with: the second search keeps the same pieces
   *  for the Mins, and the same reactor. */
  private rescued: Pick<SolveRequest, "minRescue" | "minReactor"> = {};
  /** Totals of the searches already done, once another one runs. */
  private before = { permutations: 0, searched: 0 };
  /** A search of `startRescue` is running. */
  private retrying = false;
  private workersDone = 0;
  /** Number of workers actually dispatched this solve. Can be < the pool size
   *  when the partitioned pool has fewer items than workers — posting to more
   *  workers than there are items just hands the surplus empty slices. The
   *  flush gate compares against THIS, not `workers.length`, or it would wait
   *  forever for results from workers that were never sent a chunk. */
  private activeChunks = 0;
  private active = false;
  private mode: SolveMode = "score";
  private topN = settingDefault("topN");
  /** Pool sizes — from the main-thread precompute (`solve()`); a worker's
   *  first progress event only fills them when no precompute ran. */
  private poolSizes: PoolSizes | undefined;
  private reforgeTickWeights: ReforgeTickWeights | null = null;
  /** Monotonically incremented per `solve()`. Echoed by workers on every
   *  output; messages tagged with a stale solveId are dropped. Without this,
   *  a stale `result` from a superseded run would slip into the new `buf`
   *  and trip `flush()` prematurely with mixed builds + half-zero stats. */
  private solveId = 0;
  /** Identity of the game / inventory currently cached in the worker pool via
   *  `init`. When a solve arrives with a different reference (first solve, or a
   *  re-capture swapped the inventory), we re-broadcast `init` before fanning
   *  out — otherwise the big constant graphs would ride along every solve. */
  private initedGame: GameData | null = null;
  private initedInventory: Inventory | null = null;
  /** Wall-clock (performance.now) at solve() entry — paired with flush() so the
   *  footer ⏱ shows the FULL solve time (incl. precompute), not just search. */
  private startedAt = 0;
  /** Wall-clock at fan-out (post-precompute) — flush() subtracts it for the
   *  worker-only `searchMs` split in the debug snapshot. */
  private fanoutAt = 0;
  /** Per-solve diagnostic, built across solve()/flush(); null unless debug on. */
  private debugInfo: SolveDebugInfo | null = null;
  /** Wall-clock of the last `onProgress` emission — the per-worker progress
   *  messages are aggregated then throttled to `PROGRESS_EMIT_MS` here. */
  private lastProgressAt = 0;
  /** Dedicated worker for the pre-solve pool-size estimate — separate from the
   *  solve pool so a debounced estimate at hero-pick time doesn't force the
   *  whole pool (and W structured-clones of game+inventory) into existence
   *  before the first solve. Lazily created; owns its own init identity. */
  private estimateWorker: Worker | null = null;
  private estInitedGame: GameData | null = null;
  private estInitedInventory: Inventory | null = null;
  /** Latest pending estimate — a newer request supersedes (stale responses
   *  are dropped by id), and a solve() clears it. */
  private pendingEstimate: { id: number; cb: (poolSizes: PoolSizes | null) => void } | null = null;
  private estimateId = 0;
  /** A worker of the pool crashed: the next solve makes a new pool. */
  private crashed = false;
  /** What the searches finished so far found, kept if a later one fails. */
  private settled: { buf: SolveBuild[]; columnBuf: SolveBuild[] } | null = null;

  constructor(cb: OrchestratorCallbacks) {
    this.cb = cb;
  }

  /** Lazily spin up the pool. Sized by `resolveWorkerCount()` — defaults to
   *  (hardwareConcurrency - 1) so the search uses every core but one (left for
   *  the main thread / UI), overridable via `gs.solver.workerCount`. The old
   *  hard cap of 8 left high-core machines mostly idle (8 workers / 32 threads
   *  = 25% CPU); the per-solve postMessage/clone overhead is amortized over a
   *  multi-second solve, so scaling with the machine is the right default. */
  private ensurePool(): void {
    const n = resolveWorkerCount();
    if (this.workers.length === n && !this.crashed) return;
    this.crashed = false;
    // The cores the app may use changed since (« Processor cores »), or a
    // worker crashed and may never answer again: new pool.
    for (const w of this.workers) w.terminate();
    this.workers = [];
    // Fresh workers hold no cached data — force an `init` re-broadcast on the
    // upcoming solve (the identity check below would otherwise skip it if the
    // game/inventory refs happen to match a previous pool's).
    this.initedGame = null;
    this.initedInventory = null;
    debug("solver", "pool", { workers: n, hardwareConcurrency: navigator.hardwareConcurrency });
    for (let i = 0; i < n; i++) {
      const w = new SolverWorker();
      const idx = i;
      w.onmessage = (e: MessageEvent<WorkerOutput>) => this.handle(idx, e.data);
      // DOM-level crash (script error, OOM) — unlike the structured `error`
      // messages, an ErrorEvent carries no solveId, so gate on `active`: a
      // late crash from a superseded/idle run must not raise a banner over the
      // current results. During an active solve, also stop it (`fail`): a dead
      // worker never posts its `result`, so `workersDone` would never reach
      // `activeChunks` and the UI would wait forever.
      w.onerror = (e: ErrorEvent) => {
        this.crashed = true;
        if (!this.active) return;
        this.fail(`worker ${idx}: ${e.message}`);
      };
      this.workers.push(w);
    }
  }

  /** Kick off a new solve. Supersedes any in-flight run by bumping the
   *  `solveId` — any output still in flight from the previous run will fail
   *  the id check in `handle()` and be dropped. */
  solve(args: SolveArgs): void {
    if (this.active) this.cancelInternal();
    // A solve supersedes any pending estimate — its live poolSizes take over,
    // and a late estimate response must not overwrite them.
    this.pendingEstimate = null;
    this.ensurePool();
    // One-shot `init`: ship the constant game + inventory to every worker only
    // when they changed (first solve, or a re-capture swapped the inventory).
    // After this, each solve's fan-out carries only the lean per-solve payload
    // (filters + precompute), not the heavy graphs — the big win for high
    // worker counts where N clones of `game` would otherwise dominate fan-out.
    if (this.initedGame !== args.game || this.initedInventory !== args.inventory) {
      const init = initMessage(args, { game: this.initedGame, inventory: this.initedInventory });
      for (const w of this.workers) w.postMessage(init);
      this.initedGame = args.game;
      this.initedInventory = args.inventory;
    }
    this.solveId++;
    this.active = true;
    // Start the clock at entry so ⏱ counts precompute too (the main-thread pool
    // build can be a real chunk of the wait on a big inventory).
    this.startedAt = performance.now();
    this.mode = args.mode;
    this.topN = args.topN ?? settingDefault("topN");
    this.buf = [];
    this.columnBuf = [];
    this.brokenSetsRejected = 0;
    this.second = null;
    this.settled = null;
    this.rescue = null;
    this.rescued = {};
    this.before = { permutations: 0, searched: 0 };
    this.retrying = false;
    this.stats = [];
    this.poolSizes = undefined;
    this.reforgeTickWeights = null;
    const topK = args.topK ?? settingDefault("topK");
    // Build the precompute ONCE on the main thread — broadcast to every
    // worker via `precomputed`. Without this, each worker repeats the same
    // composeCharStats + per-slot filter + simulateReforges + combo-budget prune +
    // buildGemPool work (8× CPU on a 7-worker pool). The orchestrator pays
    // one structured-clone cost when postMessage'ing the bundle to each
    // worker; the engine work skipped is much heavier than the clone.
    //
    // `leanSeed` is the per-solve wire payload sans the constant game +
    // inventory (cached worker-side via `init`) and sans the chunk fields
    // (filled per-worker in the fan-out). The main-thread `precomputeContext`
    // still needs the full request, so we splice game/inventory back in just
    // for that call — `chunkCount` there is a placeholder it ignores.
    const leanSeed = leanSeedOf(args, this.solveId, topK);
    let precomputed;
    const preStart = performance.now();
    try {
      const seedReq: SolveRequest = {
        ...leanSeed,
        game: args.game,
        inventory: args.inventory,
        chunkIndex: 0,
        chunkCount: this.workers.length,
      };
      precomputed = precomputeContext(seedReq);
    } catch (err) {
      this.active = false;
      this.cb.onError(err instanceof Error ? err.message : String(err));
      return;
    }
    const precomputeMs = Math.round(performance.now() - preStart);
    // Surface pool sizes to the UI immediately — no need to wait for the
    // first worker progress event (saves the perceptible "blank footer"
    // window at solve start).
    this.poolSizes = precomputed.poolSizes;
    this.reforgeTickWeights = precomputed.reforgeTickWeights;
    this.emitProgress();
    if (args.mode === "cp") {
      if (!args.oneSearch) this.second = { args, column: "cp", topK, first: precomputed };
    } else if (args.column && precomputed.pruned) {
      this.second = { args, column: args.column, topK, first: precomputed };
    }
    if (Object.values(args.filters.statFilters).some((b) => b?.min != null)) {
      this.rescue = { args, topK, first: precomputed, tries: [...(precomputed.pruned ? ["pieces" as const] : []), "worn", "best"], reactors: new Set([reactorOf(precomputed)]) };
    }
    // Cap the worker count to the partition units. `solveChunk` splits the
    // flattened weapon × helmet (× armor × gloves × boots when that is too
    // few units) index across the chunks (`partitionDepthOf`), so at most
    // `maxPartitionChunks` workers get work — an extra one would burn a
    // postMessage + precompute clone for nothing. A slot the precompute
    // doesn't report caps nothing.
    const maxPoolHit = maxPoolHitOf(precomputed.poolSizes);
    const chunkCount = this.chunkCountOf(maxPoolHit);
    this.fanoutAt = performance.now();
    // Seed the per-solve diagnostic with the fan-out-time facts (the rest is
    // filled in flush()). Only built when debug is on so a normal solve pays
    // nothing. `hasPriority` mirrors the engine's prune gate so the snapshot
    // makes the "Score + no priority = full cartesian" case obvious.
    this.debugInfo = debugEnabled("solver")
      ? {
          hero: args.heroUid, mode: args.mode,
          topPct: args.filters.topPct,
          hasPriority: hasPriority(args.filters.priority),
          equippedScope: args.filters.options.equippedScope ?? "all",
          workers: this.workers.length, chunks: chunkCount, maxPoolHit,
          poolSizes: this.poolSizes, precomputeMs,
          curCp: precomputed.debugCurCp ?? null,
          keeps: precomputed.debugKeeps ?? null,
          requiredSets: precomputed.debugRequiredSets ?? null,
          searchMs: 0, totalMs: 0, permutations: 0, searched: 0,
          merged: 0, returned: 0, topCp: null, topScore: null, perWorker: [],
        }
      : null;
    debug("solver", "fan-out", {
      hero: args.heroUid, mode: args.mode, solveId: this.solveId,
      pool: this.workers.length, chunks: chunkCount, maxPoolHit,
      topK, topN: this.topN, precomputeMs, poolSizes: this.poolSizes,
    });
    this.fanOut(leanSeed, precomputed, chunkCount);
  }

  private chunkCountOf(maxPoolHit: number): number {
    return Math.max(1, Math.min(this.workers.length, maxPoolHit));
  }

  /** Hand one search to the workers, its counters at zero. */
  private fanOut(seed: ReturnType<typeof leanSeedOf>, precomputed: PrecomputedSolveContext, chunkCount: number): void {
    this.activeChunks = chunkCount;
    this.workersDone = 0;
    this.stats = this.workers.map(() => ({ permutations: 0, searched: 0 }));
    for (let i = 0; i < chunkCount; i++) {
      const w = this.workers[i];
      if (!w) continue;
      const msg: SolveRequestMsg = { ...seed, chunkIndex: i, chunkCount, precomputed };
      w.postMessage(msg);
    }
  }

  /** Start the second search once the first is done. SOLVE CP: the gems and the
   *  Chaos pieces weighed on the best build the first one found, no longer on
   *  the worn gear (sevih, 24/12); none without a build. SOLVE: its pieces
   *  picked on the column, around the best build the first one found for it (the
   *  equipped one without any). False when there is none to run, or when it
   *  would try nothing the first didn't. */
  private startSecond(): boolean {
    const second = this.second;
    this.second = null;
    if (!second) return false;
    const { args, column, topK, first } = second;
    if (column === "cp") {
      const top = this.buf.reduce<SolveBuild | null>((m, b) => (m && compareBuilds(m, b, "cp") <= 0 ? m : b), null);
      if (!top) return false;
      const cpRef = { pieceUids: top.pieceUids, chaosUids: top.chaosUids ?? [], gemAllocation: top.gemAllocation };
      return this.searchAgain("second search", args, { ...leanSeedOf(args, this.solveId, topK), cpRef, ...this.rescued }, first);
    }
    const best = pickByRule([...this.buf, ...this.columnBuf], column);
    const ee = ownEe(args.inventory, args.heroUid)?.uid;
    const columnRef: ColumnRef = best
      ? { column, pieceUids: best.pieceUids, gemAllocation: best.gemAllocation }
      : { column, pieceUids: args.inventory.gear.filter((g) => g.equippedBy === args.heroUid || g.uid === ee).map((g) => g.uid) };
    return this.searchAgain("second search", args, { ...leanSeedOf(args, this.solveId, topK), columnRef, ...(this.rescued.minReactor ? { minReactor: this.rescued.minReactor } : {}) }, first);
  }

  /** The search found no build but the budget left pieces out: the Mins can be
   *  in reach one by one and not together with the pieces kept. Search again
   *  with pieces kept for all of them (`minRescue`). Then, still without one,
   *  with the worn reactor, and with the one that helps the Mins most (GS-4): a
   *  solve picks its reactor without looking at them. */
  private startRescue(): boolean {
    const { rescue } = this;
    if (!rescue) return false;
    // Broken sets refused every loadout: no reactor changes that.
    const noLoadout = this.totalPerm() === 0 && this.brokenSetsRejected > 0;
    const { args, topK, first, tries, reactors } = rescue;
    while (tries.length > 0 && this.buf.length === 0 && this.columnBuf.length === 0) {
      const by = tries.shift()!;
      const seed = { ...leanSeedOf(args, this.solveId, topK), minRescue: true as const };
      if (by === "pieces") {
        if (!this.searchAgain("min rescue", args, seed, first)) continue;
        this.rescued = { minRescue: true };
        this.sayRetrying();
        return true;
      }
      if (noLoadout) break;
      const precomputed = this.precomputeAgain(args, { ...seed, minReactor: by });
      if (!precomputed) return true;
      const uid = reactorOf(precomputed);
      if (!uid || reactors.has(uid)) continue;
      reactors.add(uid);
      this.rescued = { minRescue: true, minReactor: { uid } };
      // The second search compares with the pieces walked with this reactor.
      if (this.second) this.second.first = precomputed;
      debug("solver", "min rescue", { reactor: by, uid, poolSizes: precomputed.poolSizes });
      this.runAgain({ ...seed, minReactor: { uid } }, precomputed);
      this.sayRetrying();
      return true;
    }
    this.rescue = null;
    this.retrying = false;
    return false;
  }

  /** Told at once, not at the next worker's tick. */
  private sayRetrying(): void {
    if (!this.active) return;
    this.retrying = true;
    this.emitProgress();
  }

  /** The precompute of one more search of the same solve; null when it failed
   *  (the solve is over). */
  private precomputeAgain(args: SolveArgs, seed: ReturnType<typeof leanSeedOf>): PrecomputedSolveContext | null {
    try {
      return precomputeContext({ ...seed, game: args.game, inventory: args.inventory, chunkIndex: 0, chunkCount: this.workers.length });
    } catch (err) {
      this.fail(err instanceof Error ? err.message : String(err));
      return null;
    }
  }

  /** Fan one more search out, its counters added to those before. */
  private runAgain(seed: ReturnType<typeof leanSeedOf>, precomputed: PrecomputedSolveContext): void {
    this.before = { permutations: this.totalPerm(), searched: this.totalSearched() };
    this.fanOut(seed, precomputed, this.chunkCountOf(maxPoolHitOf(precomputed.poolSizes)));
  }

  /** One more search of the same solve; false when it would walk no piece the
   *  `first` one didn't, with the same Chaos pieces and gems. */
  private searchAgain(label: string, args: SolveArgs, seed: ReturnType<typeof leanSeedOf>, first: PrecomputedSolveContext): boolean {
    const precomputed = this.precomputeAgain(args, seed);
    if (!precomputed) return true;
    const extras = (c: PrecomputedSolveContext) => JSON.stringify([c.chaos.map((p) => p.uid), [...c.gemAllocByTalismanSlots]]);
    const adds = (Object.keys(first.pools) as Array<keyof typeof first.pools>).some((slot) => {
      const walked = new Set(first.pools[slot].map((p) => p.uid));
      return precomputed.pools[slot].some((p) => !walked.has(p.uid));
    }) || (seed.mode === "cp" && extras(precomputed) !== extras(first));
    debug("solver", label, { runs: adds, poolSizes: precomputed.poolSizes });
    if (!adds) return false;
    this.runAgain(seed, precomputed);
    return true;
  }

  /** The builds of an earlier solve scored again on `args.inventory` (the
   *  solve's own args otherwise), on the main thread like the solve's
   *  precompute: `reevaluateBuilds`. No worker, no effect on a running solve. */
  reevaluate(args: SolveArgs, builds: readonly SolveBuild[]): Promise<SolveBuild[]> {
    return reevaluateBuilds(lonelyRequest(args), builds);
  }

  /** One build scored as the solve of `args` scores its own, whatever its
   *  filters say of it (`rateBuild`). On the main thread, like `reevaluate`. */
  async rate(args: SolveArgs, build: SolveBuild): ReturnType<typeof rateBuild> {
    return rateBuild(lonelyRequest(args), build);
  }

  /** User-initiated cancel — release the UI immediately and bail every
   *  worker. The earlier design relied on workers posting their partial
   *  top-K back via the standard `result` message, but with generation
   *  tracking a cancelled worker bails WITHOUT posting (its `result` would
   *  carry a now-stale solveId anyway) — so `workersDone` never reached
   *  `workers.length` and `flush()` never fired. The UI stayed in the
   *  "Solving…" state forever, with SOLVE buttons disabled.
   *
   *  Fix: tell the workers to bail (free their CPU), bump `solveId` to
   *  drop any in-flight output from the cancelled run, then immediately
   *  flush whatever finished workers already merged into `this.buf`
   *  (typically empty — most cancels happen mid-loop — but non-empty if a
   *  fast worker finished while a slow one was still searching). */
  cancel(): void {
    if (!this.active) return;
    for (const w of this.workers) w.postMessage({ type: "cancel" });
    this.solveId++; // any future output from these workers is now stale
    this.flush();
  }

  /** A failed solve: bail every worker and drop whatever the finished ones
   *  merged. Unlike `cancel()` nothing is flushed — the builds of the workers
   *  that did finish cover only their slices, and the table would show them
   *  as the result of the whole search under the error banner. What an earlier
   *  search of the solve found is whole: it stays, with a word on the failure. */
  private fail(message: string): void {
    for (const w of this.workers) w.postMessage({ type: "cancel" });
    this.solveId++; // any future output from these workers is now stale
    if (this.settled && this.settled.buf.length > 0) {
      ({ buf: this.buf, columnBuf: this.columnBuf } = this.settled);
      this.flush();
      this.cb.onPartial?.(message);
      return;
    }
    this.active = false;
    this.buf = [];
    this.columnBuf = [];
    this.cb.onError(message);
  }

  /** Hard supersede (new solve clobbers an in-flight one). Drops the buf
   *  and stats so the next solve starts clean even if the cancelled
   *  workers' result messages arrive after we re-`solve()`. */
  private cancelInternal(): void {
    for (const w of this.workers) w.postMessage({ type: "cancel" });
    this.active = false;
  }

  /** Run the pre-solve pool-size estimate on the dedicated estimate worker.
   *  Debounced by the caller; a newer call supersedes the pending one (only
   *  the latest response reaches its callback). No-op while a solve is
   *  active — the live poolSizes are authoritative there and the Builder
   *  skips estimating anyway. The callback gets `null` when the precompute
   *  failed (background computation — never an error banner). */
  estimate(args: EstimateArgs, cb: (poolSizes: PoolSizes | null) => void): void {
    if (this.active) return;
    const w = this.ensureEstimateWorker(args.game, args.inventory);
    const id = ++this.estimateId;
    this.pendingEstimate = { id, cb };
    const msg: EstimateRequestMsg = {
      type: "estimate",
      estimateId: id,
      mode: args.mode,
      heroUid: args.heroUid,
      userGeasLevels: args.userGeasLevels,
      userCodexLevel: args.userCodexLevel,
      heroPriority: args.heroPriority,
      excludedPieceUids: args.excludedPieceUids,
      worklistClaims: args.worklistClaims,
      presetHolds: args.presetHolds,
      targetPresetNum: args.targetPresetNum,
      ...(args.gemReservedPieceUids?.length ? { gemReservedPieceUids: args.gemReservedPieceUids } : {}),
      ...(args.gemReservedIds?.length ? { gemReservedIds: args.gemReservedIds } : {}),
    ...(args.heldEeGems ? { heldEeGems: args.heldEeGems } : {}),
      ...(args.reservedTalismanMains?.length ? { reservedTalismanMains: args.reservedTalismanMains } : {}),
      ...(args.teamMembers ? { teamMembers: args.teamMembers } : {}),
      userSkills: args.userSkills,
      filters: withScorePriority(args.filters, heroCannotCrit(args.game, args.inventory.characters, args.heroUid)),
    };
    w.postMessage(msg);
  }

  /** Lazily create the estimate worker + keep its cached game/inventory in
   *  sync (same one-shot `init` contract as the solve pool, tracked
   *  separately — one clone instead of W at hero-pick time). */
  private ensureEstimateWorker(game: GameData, inventory: Inventory): Worker {
    if (!this.estimateWorker) {
      const w = new SolverWorker();
      w.onmessage = (e: MessageEvent<WorkerOutput>) => this.handle(-1, e.data);
      // An estimate crash is non-fatal background noise — drop the pending
      // callback (the Builder just keeps its previous estimate) and keep the
      // worker: an uncaught error doesn't kill it, the next request reuses it.
      w.onerror = () => { this.pendingEstimate = null; };
      this.estimateWorker = w;
      this.estInitedGame = null;
      this.estInitedInventory = null;
    }
    if (this.estInitedGame !== game || this.estInitedInventory !== inventory) {
      this.estimateWorker.postMessage(initMessage({ game, inventory }, { game: this.estInitedGame, inventory: this.estInitedInventory }));
      this.estInitedGame = game;
      this.estInitedInventory = inventory;
    }
    return this.estimateWorker;
  }

  /** Tear down all workers — called when the BuilderScreen unmounts. */
  dispose(): void {
    this.cancelInternal();
    for (const w of this.workers) w.terminate();
    this.workers = [];
    this.estimateWorker?.terminate();
    this.estimateWorker = null;
    this.estInitedGame = null;
    this.estInitedInventory = null;
    this.pendingEstimate = null;
  }

  private handle(workerIdx: number, ev: WorkerOutput): void {
    // Estimates ride outside the solve lifecycle (own id, no solveId) —
    // handle them before the solve-staleness gate. Only the latest pending
    // request's response is delivered; anything else is stale and dropped.
    if (ev.type === "estimate") {
      if (this.pendingEstimate && ev.estimateId === this.pendingEstimate.id) {
        const { cb } = this.pendingEstimate;
        this.pendingEstimate = null;
        cb(ev.poolSizes);
      }
      return;
    }
    // Drop stale outputs from a superseded run. Without this, an old
    // `result` arriving after we've kicked off a new solve would corrupt
    // the new buf (mixed builds, partial workersDone, premature flush).
    if (!this.active || ev.solveId !== this.solveId) return;
    if (ev.type === "progress") {
      this.stats[workerIdx] = { permutations: ev.permutations, searched: ev.searched };
      // Aggregate throttle — every worker posts ~each 100ms, so the raw
      // per-message callback scaled to ~10×W React updates/s on big pools.
      // Counters are cumulative, so skipped emissions lose nothing; flush()
      // emits the exact final totals.
      if (performance.now() - this.lastProgressAt >= PROGRESS_EMIT_MS) this.emitProgress();
    } else if (ev.type === "result") {
      this.stats[workerIdx] = { permutations: ev.permutations, searched: ev.searched };
      this.buf.push(...ev.builds);
      this.columnBuf.push(...ev.columnBuilds);
      this.brokenSetsRejected += ev.brokenSetsRejected;
      this.workersDone++;
      if (this.workersDone < this.activeChunks) return;
      this.settled = { buf: [...this.buf], columnBuf: [...this.columnBuf] };
      if (!this.startRescue() && !this.startSecond()) this.flush();
    } else if (ev.type === "error") {
      this.fail(ev.message);
    }
  }

  /** Emit the aggregated progress snapshot and stamp the throttle clock. */
  private emitProgress(): void {
    this.lastProgressAt = performance.now();
    this.cb.onProgress({
      permutations: this.totalPerm(),
      searched: this.totalSearched(),
      poolSizes: this.poolSizes,
      ...(this.retrying ? { retry: true } : {}),
    });
  }

  private totalPerm(): number {
    let n = this.before.permutations;
    for (const s of this.stats) n += s.permutations;
    return n;
  }

  private totalSearched(): number {
    let n = this.before.searched;
    for (const s of this.stats) n += s.searched;
    return n;
  }

  /** Merge the workers' builds and surface the rows (`mergeResults`). */
  private flush(): void {
    // Final progress with the exact totals — the throttle may have swallowed
    // the workers' last increments, and the footer's P/S should land on the
    // true final counts, not the last emitted snapshot.
    this.emitProgress();
    const merged = this.buf.length;
    // The top-N by the solve's objective, and the best of each rating column.
    const out = mergeResults(this.buf, this.columnBuf, this.mode, this.topN);
    // Why a completed search found nothing: every armor loadout fell to "Allow
    // broken sets" off, else the filters. A user cancel says nothing: it
    // flushes the finished workers only.
    const complete = this.workersDone === this.activeChunks;
    const emptyCause: SolveEmptyCause | null =
      !complete || out.length > 0 ? null : this.totalPerm() === 0 && this.brokenSetsRejected > 0 ? "brokenSets" : "filters";
    const now = performance.now();
    const totalMs = Math.round(now - this.startedAt);
    if (this.debugInfo) {
      this.debugInfo.searchMs = Math.round(now - this.fanoutAt);
      this.debugInfo.totalMs = totalMs;
      this.debugInfo.permutations = this.totalPerm();
      this.debugInfo.searched = this.totalSearched();
      this.debugInfo.merged = merged;
      this.debugInfo.returned = out.length;
      this.debugInfo.topCp = this.mode === "cp" ? (out[0]?.cp ?? null) : null;
      this.debugInfo.topScore = this.mode === "score" ? (out[0]?.score ?? null) : null;
      this.debugInfo.perWorker = this.stats.map((s, i) => ({ w: i, perm: s.permutations, searched: s.searched }));
      debug("solver", "done", this.debugInfo);
    }
    this.cb.onResult(out, totalMs, this.debugInfo ?? undefined, this.reforgeTickWeights, emptyCause);
    this.active = false;
  }
}
