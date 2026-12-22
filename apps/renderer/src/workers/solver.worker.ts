/**
 * Solver worker — runs phases 1→6 of the build search on its own slice of
 * the partitioned cartesian. Spawned via `new SolverWorker()` (Vite's
 * `?worker` import) by the SolverOrchestrator on the main thread.
 *
 * Imports kept React-free so the worker bundle stays light — the engine
 * pulls only `@gear-solver/core` + the pure compose/ratings/CP libs.
 *
 * GENERATION TRACKING — correctness invariant:
 *
 *   Re-submitting a solve while one is in flight (user clicks SOLVE again,
 *   or toggles SOLVE → SOLVE CP) used to corrupt the orchestrator's buf:
 *   the old `runSolve` coroutine was suspended on `await yieldToEvents()`
 *   and the new request reset a shared `cancelled` flag → old coroutine
 *   would resume and post a stale result tagged to the new run.
 *
 *   Now: every `solve` / `cancel` bumps `currentGen`. Each `runSolve` captures
 *   its own generation at start and bails (without posting) if it ever
 *   sees `currentGen` advance. The yield MessageChannel is created PER-RUN
 *   so the old run's pending resolver is never overwritten by the new run.
 *
 * MessageChannel-based yield — cheapest macrotask round-trip available in
 * a Web Worker. Each `yieldToEvents()` call queues a `postMessage` on
 * port2; the worker's event loop drains any pending tasks (notably any
 * queued `cancel`/`solve` from the main thread) before firing
 * port1.onmessage, which resolves the pending Promise. Total round-trip
 * is well under 1ms. (Why not setTimeout(0)? Workers throttle setTimeout
 * to ~4ms minimum, giving ~9.6s of pure throttle for 10M permutations.)
 */
import type { GameData, Inventory } from "@gear-solver/core";
import type { SolveRequest, WorkerInput, WorkerOutput } from "../lib/solver/types.js";
import { finalizeBuilds, precomputeContext, prepareContext, solveChunk, withGemsForColumn } from "../lib/solver/engine.js";

interface WorkerCtx {
  onmessage: ((e: MessageEvent<WorkerInput>) => void) | null;
  postMessage(data: WorkerOutput): void;
}
const ctx = self as unknown as WorkerCtx;

/** Monotonically incremented on every `solve` / `cancel`. Any `runSolve`
 *  whose captured generation no longer matches must bail without posting. */
let currentGen = 0;

/** Constant data cached from the orchestrator's one-shot `init` message — the
 *  heavy `game` + `inventory` graphs. Re-attached to every lean
 *  `SolveRequestMsg` so they're structured-cloned ONCE per worker lifetime,
 *  not on every solve. Null until the first `init` arrives (the orchestrator
 *  always broadcasts `init` before the first `solve`). */
let cachedGame: GameData | null = null;
let cachedInventory: Inventory | null = null;

ctx.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === "init") {
    if (msg.game) cachedGame = msg.game;
    if (msg.inventory) cachedInventory = msg.inventory;
    return;
  }
  if (msg.type === "cancel") {
    currentGen++;
    return;
  }
  if (msg.type === "estimate") {
    // Pre-solve pool-size estimate — synchronous & short (~10-100ms), runs the
    // exact solve precompute so the Builder's guard-rail matches what a solve
    // would walk. Does NOT touch `currentGen`: it rides outside the solve
    // lifecycle (the orchestrator sends estimates to a dedicated worker and
    // never while a solve is active). Errors (hero missing ingredients, …)
    // degrade to a null poolSizes — a background estimate must never surface
    // an error banner.
    if (!cachedGame || !cachedInventory) {
      post({ type: "estimate", estimateId: msg.estimateId, poolSizes: null });
      return;
    }
    try {
      const req: SolveRequest = {
        ...msg,
        type: "solve",
        solveId: -1,
        game: cachedGame,
        inventory: cachedInventory,
        topK: 1,
        chunkIndex: 0,
        chunkCount: 1,
      };
      post({ type: "estimate", estimateId: msg.estimateId, poolSizes: precomputeContext(req).poolSizes });
    } catch {
      post({ type: "estimate", estimateId: msg.estimateId, poolSizes: null });
    }
    return;
  }
  if (msg.type === "solve") {
    currentGen++;
    if (!cachedGame || !cachedInventory) {
      post({ type: "error", solveId: msg.solveId, message: "worker received a solve before init (no cached game/inventory)" });
      return;
    }
    // Re-attach the cached constants → a complete SolveRequest for the engine.
    const req: SolveRequest = { ...msg, game: cachedGame, inventory: cachedInventory };
    void runSolve(req, currentGen);
  }
};

async function runSolve(req: SolveRequest, myGen: number): Promise<void> {
  // Per-run MessageChannel — replaces a previous module-scoped
  // `pendingYieldResolve` that two concurrent runs would clobber, leaving
  // one of them stuck on an unresolved promise (memory leak + the chain
  // race the orchestrator could not recover from).
  const yieldChannel = new MessageChannel();
  let pendingResolve: (() => void) | null = null;
  yieldChannel.port1.onmessage = () => {
    const r = pendingResolve;
    pendingResolve = null;
    r?.();
  };
  const yieldToEvents = (): Promise<void> => new Promise<void>((resolve) => {
    pendingResolve = resolve;
    yieldChannel.port2.postMessage(null);
  });
  const isStale = (): boolean => myGen !== currentGen;

  try {
    // Fast path: orchestrator did the precompute on the main thread and
    // broadcast it via `req.precomputed`. Slow path (compat): no precompute,
    // worker runs it itself — same code, just N× duplicated CPU. The pool
    // sizes are already surfaced by the orchestrator on the fast path, so
    // we skip the redundant initial progress event in that case.
    const solveCtx = req.precomputed
      ? { req, ...req.precomputed }
      : prepareContext(req);
    if (isStale()) return;

    if (!req.precomputed) {
      post({ type: "progress", solveId: req.solveId, permutations: 0, searched: 0, poolSizes: solveCtx.poolSizes });
    }

    let lastTick = perfNow();
    const tickIntervalMs = 100;

    const { builds: rawBuilds, columnBuilds, permutations, searched, brokenSetsRejected } = await solveChunk(
      solveCtx,
      req.chunkIndex,
      req.chunkCount,
      req.topK,
      {
        shouldContinue: () => !isStale(),
        onTick: (p, s) => {
          if (isStale()) return;
          const now = perfNow();
          if (now - lastTick < tickIntervalMs) return;
          lastTick = now;
          post({ type: "progress", solveId: req.solveId, permutations: p, searched: s });
        },
        yieldToEvents,
        tickEvery: 4096,
      },
    );

    if (isStale()) return;
    // `finalizeBuilds` is fine to call on partial data — it just fills CP /
    // applies CP filter on what we have. If we got cancelled mid-loop, we
    // still post what survived (the orchestrator will drop it via solveId
    // mismatch if the cancel was a supersede, or merge it as the partial
    // top-N if it was a user cancel between solves).
    const finalBuilds = finalizeBuilds(solveCtx, rawBuilds, req.mode);
    post({ type: "result", solveId: req.solveId, builds: finalBuilds, columnBuilds: finalizeBuilds(solveCtx, withGemsForColumn(solveCtx, { builds: rawBuilds, columnBuilds }), req.mode), permutations, searched, brokenSetsRejected });
  } catch (err) {
    if (isStale()) return;
    post({ type: "error", solveId: req.solveId, message: err instanceof Error ? err.message : String(err) });
  } finally {
    // Release the channel ports. With no live references the GC would
    // collect them anyway, but `close()` is a defensive signal that any
    // queued port message will be dropped immediately.
    yieldChannel.port1.close();
    yieldChannel.port2.close();
  }
}

function post(ev: WorkerOutput): void {
  ctx.postMessage(ev);
}

/** `performance.now()` — always available in Electron's Chromium worker
 *  scope. The DOM lib's `performance` global isn't visible here (we don't
 *  pull `WebWorker` lib to avoid clashing with `DOM`), so we type-cast
 *  `self` once for access. */
function perfNow(): number {
  return (self as unknown as { performance: { now(): number } }).performance.now();
}

export {};
