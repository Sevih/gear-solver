/**
 * « Re-optimize presets » as App runs it (`lib/presets/reoptimize.ts`): one
 * pass at a time, held above the Presets tab, step by step — each preset
 * solved waits for the player (`decide`): Apply queues its outfit in the
 * Worklist at once, Skip keeps it as it is, then the next preset is solved.
 * Stop ends the pass (after the solve in progress); the summary stays until
 * Close. The Presets tab shows the window (it holds the hero evaluation).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GameData, Inventory, UserGeasLevels } from "@gear-solver/core";
import { fetchReco } from "../../lib/reco/fetchReco.js";
import { talismanFamilyKeys } from "../../lib/reco/translateReco.js";
import { priorityOf } from "../../lib/heroPriority/weights.js";
import { filterDefaults, solverFiltersReducer } from "../../lib/solver/builderFilters.js";
import { defaultRuleOfHero } from "../../lib/solver/pickRule.js";
import { heroCannotCrit } from "../../lib/solver/noCrit.js";
import { presetOptimizePatch } from "../../lib/presets/optimize.js";
import { presetRows, type PresetRow } from "../../lib/presets/presetRows.js";
import {
  chcFloorFilters, heroLookups, lockedPresetPieces, pickInRealRolls, realRollsFilters, reoptimizeEntry, reoptimizeQueue, runPresetsReoptimize,
  type PresetRules, type ReoptimizeDecision, type ReoptimizeOutcome, type ReoptimizeRecord, type ReoptimizeTarget,
} from "../../lib/presets/reoptimize.js";
import type { WorklistEntry } from "../../lib/storage/worklist.js";
import { evaluatePresetFor, heroBases, withGearIndex, type PresetEvalContext } from "../../lib/presets/evaluate.js";
import { filtersForHero, type HeroFiltersMap } from "../../lib/storage/heroFilters.js";
import { loadPresetHeroes } from "../../lib/storage/presetHeroes.js";
import { loadSavedBuilds } from "../../lib/storage/savedBuilds.js";
import type { PriorityRank } from "../../lib/storage/rankPriority.js";
import type { ReforgeMode } from "../../lib/solver/engine.js";

/** The pass, step by step: the presets it solves, the one at hand (solving,
 *  or waiting for Apply / Skip), what was decided, and its end (Stop, or the
 *  last preset) — shown as the summary until Close. */
export interface ReoptimizeState {
  targets: readonly ReoptimizeTarget[];
  index: number;
  phase: "solving" | "deciding" | "done";
  /** The preset solved, waiting for the player (phase « deciding »). */
  current: ReoptimizeOutcome | null;
  records: readonly ReoptimizeRecord[];
  /** Applied presets whose entry went to the Worklist (by num); an applied
   *  one left out wears its outfit already. */
  queued: readonly number[];
  stopping: boolean;
  /** The presets and the evaluation the pass works on — the inventory as it
   *  was when it started: the window reads them, so what it shows is what
   *  the pass weighed (R-161). */
  rows: readonly PresetRow[];
  ctx: PresetEvalContext;
}

interface ReoptimizeInput {
  inventory: Inventory | null;
  game: GameData | null;
  userGeasLevels: UserGeasLevels | null;
  userCodexLevel: number | null;
  excludedPieces: ReadonlySet<string>;
  worklistClaims: Readonly<Record<string, string>> | undefined;
  heroFilters: HeroFiltersMap;
  heroPriority: PriorityRank;
  presetRank: PriorityRank;
  presetLocked: readonly number[];
  presetRules: PresetRules;
  defaultReforgeMode: ReforgeMode;
  defaultRerollPotential: boolean;
  topN: number;
  topK: number;
  simulateHalfHp?: boolean;
  notify: (text: string) => void;
  /** Queue an applied preset's entry (App's team « + Worklist »: one toast). */
  queue: (name: string, entries: WorklistEntry[]) => void;
}

export function useReoptimizePresets(input: ReoptimizeInput) {
  const [pass, setPass] = useState<ReoptimizeState | null>(null);
  /** Bumped at each pass: the window starts over. */
  const [runId, setRunId] = useState(0);
  const stopRef = useRef(false);
  const runningRef = useRef(false);
  const disposeRef = useRef<(() => void) | null>(null);
  /** The pending decision's answer (phase « deciding »). */
  const answerRef = useRef<((d: ReoptimizeDecision) => void) | null>(null);
  /** The outcome waiting and how to queue it (the pass's inventory and game). */
  const applyRef = useRef<(() => void) | null>(null);
  // The pass reads the inputs as they are when it starts.
  const inputs = useRef(input);
  useLayoutEffect(() => { inputs.current = input; });
  useEffect(() => () => { stopRef.current = true; answerRef.current?.("stop"); disposeRef.current?.(); }, []);

  const start = useCallback(() => {
    const {
      inventory, game, userGeasLevels, userCodexLevel, excludedPieces, worklistClaims, heroFilters, heroPriority,
      presetRank, presetLocked, presetRules, defaultReforgeMode, defaultRerollPotential, topN, topK, simulateHalfHp, notify,
    } = inputs.current;
    if (runningRef.current || !inventory || !game) return;
    const rows = presetRows(inventory);
    const targets = reoptimizeQueue({
      rows, presetHeroes: loadPresetHeroes(), locked: presetLocked, heroPriority, presetRank,
      roster: new Set(inventory.characters.map((c) => c.uid)), rules: presetRules,
      defaultRule: (uid) => defaultRuleOfHero(game, inventory.characters, uid),
      ...heroLookups(inventory, game),
    });
    if (targets.length === 0) {
      notify("No preset to re-optimize — give a preset a reference hero (locked presets are left out)");
      return;
    }
    runningRef.current = true;
    stopRef.current = false;
    setRunId((n) => n + 1);
    const rowOf = new Map(rows.map((r) => [r.preset.num, r]));
    const excluded = new Set([...excludedPieces, ...lockedPresetPieces(rows, presetLocked)]);
    const savedBuilds = loadSavedBuilds();
    // The window's footing (real rolls, the hero's evaluation): the pass
    // picks each outfit on the very comparison the window shows.
    // Gear indexed once for the pass: each preset reads up to Result count builds (R-160).
    const evalCtx: PresetEvalContext = withGearIndex({
      inventory, game, savedBuilds, worklistClaims,
      heroes: heroBases(inventory, game, userGeasLevels, userCodexLevel, (uid) => priorityOf(uid, { heroFilters, savedBuilds })),
    });
    setPass({ targets, index: 0, phase: "solving", current: null, records: [], queued: [], stopping: false, rows, ctx: evalCtx });
    const defaults = filterDefaults(defaultReforgeMode, defaultRerollPotential);
    const talismanFamily = talismanFamilyKeys(game.equipment);
    const run = async () => {
      const { createTeamSolver } = await import("../../lib/teams/teamSolver.js");
      const solver = createTeamSolver({ inventory, game, userGeasLevels, userCodexLevel, topN, topK, simulateHalfHp });
      disposeRef.current = solver.dispose;
      try {
        return await runPresetsReoptimize({
          targets,
          excluded,
          claims: worklistClaims,
          cannotCrit: (uid) => heroCannotCrit(game, inventory.characters, uid),
          // Wait for Apply / Skip / Stop; Apply queues the entry first.
          decide: (o, index) => new Promise<ReoptimizeDecision>((resolve) => {
            answerRef.current = (d) => { answerRef.current = null; applyRef.current = null; resolve(d); };
            applyRef.current = () => {
              // Against what the hero wears NOW: a capture may have come in
              // while the preset waited (R-161).
              const entry = reoptimizeEntry(o, inputs.current.inventory ?? inventory, inputs.current.game ?? game, () => crypto.randomUUID(), Date.now());
              if (entry) {
                inputs.current.queue(`Re-optimized ${o.presetName || "preset"}`, [entry]);
                setPass((p) => (p ? { ...p, queued: [...p.queued, o.presetNum] } : p));
              }
            };
            setPass((p) => (p ? { ...p, index, phase: "deciding", current: o } : p));
          }),
          presetPieces: new Map(rows.map((r) => [r.preset.num, r.presentPieces])),
          filtersOf: async (t) => {
            const hero = inventory.characters.find((c) => c.uid === t.heroUid);
            if (!hero) return { reason: "No longer in the roster" };
            const base = filtersForHero(heroFilters, t.heroUid, defaults, priorityOf(t.heroUid, { heroFilters, savedBuilds })?.priority);
            const r = await fetchReco(hero.charId);
            const result = presetOptimizePatch({
              pieces: rowOf.get(t.presetNum)?.presentPieces ?? [],
              reco: r.status === "ok" ? r.reco : null,
              game,
              talismanFamily,
            });
            // Today's stats (sevih 16/12): real rolls, picked as the window reads them.
            const filters = realRollsFilters(solverFiltersReducer(base, { type: "mergePreset", patch: result.patch }));
            // CHC at 100 % in real rolls today: kept (sevih, 16/12 15:44).
            const currentChc = evaluatePresetFor(t.heroUid, rowOf.get(t.presetNum)?.presentPieces ?? [], evalCtx)?.finalStats.critRate ?? null;
            const floored = chcFloorFilters(filters, currentChc, heroCannotCrit(game, inventory.characters, t.heroUid));
            return floored ? { filters, floored } : { filters };
          },
          pick: (t, priority) => (builds) => pickInRealRolls(builds, t.heroUid, t.rule, priority, evalCtx),
          solve: solver.solve,
          shouldStop: () => stopRef.current,
          onStart: (_t, index) => setPass((p) => (p ? { ...p, index, phase: "solving", current: null } : p)),
          onDone: (rec) => setPass((p) => (p ? { ...p, records: [...p.records, rec] } : p)),
        });
      } finally {
        solver.dispose();
        disposeRef.current = null;
      }
    };
    void run().then(
      () => undefined,
      (err: unknown) => notify(`Re-optimize presets failed — ${err instanceof Error ? err.message : String(err)}`),
    ).finally(() => {
      runningRef.current = false;
      answerRef.current = null;
      applyRef.current = null;
      // The summary stays until Close.
      setPass((p) => (p ? { ...p, phase: "done", current: null, stopping: false } : p));
    });
  }, []);

  const apply = useCallback(() => {
    if (!answerRef.current) return;
    applyRef.current?.();
    answerRef.current("apply");
  }, []);

  const skip = useCallback(() => { answerRef.current?.("skip"); }, []);

  /** Stop: at once while a preset waits, after the solve in progress else. */
  const stop = useCallback(() => {
    if (!runningRef.current) return;
    stopRef.current = true;
    if (answerRef.current) answerRef.current("stop");
    else setPass((p) => (p ? { ...p, stopping: true } : p));
  }, []);

  const close = useCallback(() => { if (!runningRef.current) setPass(null); }, []);

  return { pass, runId, start, apply, skip, stop, close };
}
