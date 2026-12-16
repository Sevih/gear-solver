/**
 * « Re-optimize presets » as App runs it (`lib/presets/reoptimize.ts`): one
 * pass at a time, held above the Presets tab so it keeps going when another
 * tab is opened. Its outcomes stay until the preview is closed or a new pass
 * starts; the Presets tab turns them into the preview (it holds the hero
 * evaluation) and « Apply » queues the outfits in the Worklist. Cancel stops
 * after the preset in progress; what was solved stays in the preview.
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
import { presetRows } from "../../lib/presets/presetRows.js";
import {
  checkedByDefault, chcFloorFilters, heroLookups, lockedPresetPieces, pickInRealRolls, realRollsFilters, reoptimizeLine, reoptimizeQueue, runPresetsReoptimize, type PresetRules, type ReoptimizeOutcome,
} from "../../lib/presets/reoptimize.js";
import { evaluatePresetFor, heroBases, withGearIndex, type PresetEvalContext } from "../../lib/presets/evaluate.js";
import { filtersForHero, type HeroFiltersMap } from "../../lib/storage/heroFilters.js";
import { loadPresetHeroes } from "../../lib/storage/presetHeroes.js";
import { loadSavedBuilds } from "../../lib/storage/savedBuilds.js";
import type { PriorityRank } from "../../lib/storage/rankPriority.js";
import type { ReforgeMode } from "../../lib/solver/engine.js";

/** The pass in progress: the preset being solved (index in the queue), the
 *  queue's size, and whether Cancel was clicked. */
export interface ReoptimizeState {
  index: number;
  total: number;
  presetName: string | null;
  stopping: boolean;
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
}

export function useReoptimizePresets(input: ReoptimizeInput) {
  const [pass, setPass] = useState<ReoptimizeState | null>(null);
  /** The outcomes of the last pass (null = no preview open). */
  const [outcomes, setOutcomes] = useState<ReoptimizeOutcome[] | null>(null);
  /** Bumped at each pass: the preview's checkboxes start over. */
  const [runId, setRunId] = useState(0);
  const stopRef = useRef(false);
  const runningRef = useRef(false);
  const disposeRef = useRef<(() => void) | null>(null);
  // The pass reads the inputs as they are when it starts.
  const inputs = useRef(input);
  useLayoutEffect(() => { inputs.current = input; });
  useEffect(() => () => { stopRef.current = true; disposeRef.current?.(); }, []);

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
    setOutcomes([]);
    setRunId((n) => n + 1);
    setPass({ index: 0, total: targets.length, presetName: null, stopping: false });
    const rowOf = new Map(rows.map((r) => [r.preset.num, r]));
    const excluded = new Set([...excludedPieces, ...lockedPresetPieces(rows, presetLocked)]);
    const savedBuilds = loadSavedBuilds();
    // The preview's footing (real rolls, the hero's evaluation): the pass
    // adopts a new outfit on the very comparison the preview shows.
    // Gear indexed once for the pass: each preset reads up to Result count builds (R-160).
    const evalCtx: PresetEvalContext = withGearIndex({
      inventory, game, savedBuilds, worklistClaims,
      heroes: heroBases(inventory, game, userGeasLevels, userCodexLevel, (uid) => priorityOf(uid, { heroFilters, savedBuilds })),
    });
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
          judge: (o) => checkedByDefault(reoptimizeLine(o, rowOf.get(o.presetNum), evalCtx)),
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
            // Today's stats (sevih 16/12): real rolls, picked as the preview reads them.
            const filters = realRollsFilters(solverFiltersReducer(base, { type: "mergePreset", patch: result.patch }));
            // CHC at 100 % in real rolls today: kept (sevih, 16/12 15:44).
            const currentChc = evaluatePresetFor(t.heroUid, rowOf.get(t.presetNum)?.presentPieces ?? [], evalCtx)?.finalStats.critRate ?? null;
            const floored = chcFloorFilters(filters, currentChc, heroCannotCrit(game, inventory.characters, t.heroUid));
            return floored ? { filters, floored } : { filters };
          },
          pick: (t, priority) => (builds) => pickInRealRolls(builds, t.heroUid, t.rule, priority, evalCtx),
          solve: solver.solve,
          shouldStop: () => stopRef.current,
          onStart: (t, index) => setPass((p) => (p ? { ...p, index, presetName: t.presetName } : p)),
          onDone: (o) => setOutcomes((list) => [...(list ?? []), o]),
        });
      } finally {
        solver.dispose();
        disposeRef.current = null;
      }
    };
    void run().then(
      (done) => notify(`Re-optimize presets: ${done.filter((o) => o.build).length}/${targets.length} presets solved — check the preview, then Apply`),
      (err: unknown) => notify(`Re-optimize presets failed — ${err instanceof Error ? err.message : String(err)}`),
    ).finally(() => {
      runningRef.current = false;
      setPass(null);
    });
  }, []);

  const cancel = useCallback(() => {
    if (!runningRef.current) return;
    stopRef.current = true;
    setPass((p) => (p ? { ...p, stopping: true } : p));
  }, []);

  const close = useCallback(() => { if (!runningRef.current) setOutcomes(null); }, []);

  return { pass, outcomes, runId, start, cancel, close };
}
