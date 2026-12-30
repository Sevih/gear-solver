/**
 * « Re-optimize presets » as App runs it (`lib/presets/reoptimize.ts`): one
 * pass at a time, held above the Presets tab, step by step — each preset
 * solved waits for the player (`decide`): Apply queues its outfit in the
 * Worklist at once, Skip keeps it as it is, then the next preset is solved.
 * `retry` solves the preset at hand again with the filters the window changed.
 * Stop ends the pass (after the solve in progress); the summary stays until
 * Close. The Presets tab shows the window (it holds the hero evaluation).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GameData, Inventory, Preset, UserGeasLevels } from "@gear-solver/core";
import { passRecos } from "../../lib/reco/fetchReco.js";
import { talismanFamilyKeys } from "../../lib/reco/translateReco.js";
import { priorityOf } from "../../lib/heroPriority/weights.js";
import { heldReason } from "../../lib/solver/heldReason.js";
import { buildSolveFilters, filterDefaults, type SolverFilters } from "../../lib/solver/builderFilters.js";
import { defaultRuleOfHero } from "../../lib/solver/pickRule.js";
import { heroCannotCrit } from "../../lib/solver/noCrit.js";
import { presetOptimizePatch } from "../../lib/presets/optimize.js";
import { presetOutfit, presetRows, type PresetRow } from "../../lib/presets/presetRows.js";
import { asksForRogueCharm, critChainTalismans } from "../../lib/presets/rogueCharm.js";
import { lowerMins } from "../../lib/presets/reoptimizeMins.js";
import {
  changesReference, chcFloorFilters, claimedByOthers, heldByBuild, heroLookups, judgeOutfit, pickInRealRolls, presetBaseFilters, presetGemsOf, presetReferences, realRollsFilters, reoptimizeEntry, reoptimizeLine, reoptimizeQueue, runPresetsReoptimize, scoredContext,
  type PresetRules, type ReoptimizeLine, type ReoptimizeOutcome, type ReoptimizeRecord, type ReoptimizeTarget,
} from "../../lib/presets/reoptimize.js";
import type { WorklistEntry } from "../../lib/storage/worklist.js";
import { createDecisionGate } from "../../lib/presets/reoptimizeGate.js";
import { presetBlockedUids, presetHoldersOf, presetHolds, withoutPresets } from "../../lib/presets/presetHolds.js";
import { borrowedChaos, evaluatePresetFor, heroBases, withGearIndex, type PresetEvalContext } from "../../lib/presets/evaluate.js";
import { cloneFilters, filtersForHero, type HeroFiltersMap } from "../../lib/storage/heroFilters.js";
import { presetFiltersKey, type PresetFiltersMap } from "../../lib/storage/presetFilters.js";
import type { PieceGems, PresetGems, PresetGemsMap } from "../../lib/storage/presetGems.js";
import { gemsLeftTo, heldGemIds, heldGemsAgainst, onExcludedHero, presetGemHolds, type HeldGems } from "../../lib/presets/presetGemHolds.js";
import { associatedEeGems } from "../../lib/presets/associatedGems.js";
import { loadPresetHeroes } from "../../lib/storage/presetHeroes.js";
import { loadSavedBuilds } from "../../lib/storage/savedBuilds.js";
import type { PriorityRank } from "../../lib/storage/rankPriority.js";
import { presetId } from "../../lib/presets/presetId.js";
import type { SolveBuild } from "../../lib/solver/types.js";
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
  /** The preset at hand was solved with filters changed in the window: Apply
   *  keeps them for it. On again at each preset (sevih, 30/12). */
  keepFilters: boolean;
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
  presetFilters: PresetFiltersMap;
  /** The gems kept for each preset (`presetGems.ts`). */
  presetGems: PresetGemsMap;
  heroPriority: PriorityRank;
  presetRank: PriorityRank;
  presetRules: PresetRules;
  defaultReforgeMode: ReforgeMode;
  defaultRerollPotential: boolean;
  topN: number;
  topK: number;
  notify: (text: string) => void;
  /** Queue an applied preset's entry (App's team « + Worklist »: one toast). */
  queue: (name: string, entries: WorklistEntry[]) => void;
  /** Keep `filters` for a preset (`presetFiltersKey`), as the Optimizer does. */
  onKeepFilters?: (key: string, filters: SolverFilters) => void;
  /** Keep the gems of an applied outfit for its preset, in place of its former
   *  ones; null: it sets none. */
  onKeepGems?: (preset: Preset, heroUid: string, gems: PresetGems | null) => void;
  /** Keep those of its associated heroes alone: its outfit doesn't change, and
   *  what is stored for its reference stays (`presetGems` here is settled). */
  onKeepAssociatedGems?: (preset: Preset, heroUid: string, associated: Record<string, PieceGems>) => void;
}

export function useReoptimizePresets(input: ReoptimizeInput) {
  const [pass, setPass] = useState<ReoptimizeState | null>(null);
  /** Bumped at each pass: the window starts over. */
  const [runId, setRunId] = useState(0);
  const stopRef = useRef(false);
  const runningRef = useRef(false);
  const disposeRef = useRef<(() => void) | null>(null);
  /** Cuts the solve in progress (`TeamSolver.abort`). */
  const abortRef = useRef<(() => void) | null>(null);
  /** The wait for Apply / Skip / Stop on each preset (phase « deciding »). */
  const [gate] = useState(() => createDecisionGate((o, index) => setPass((p) => (p ? { ...p, index, phase: "deciding", current: o } : p))));
  // The pass reads the inputs as they are when it starts.
  const inputs = useRef(input);
  useLayoutEffect(() => { inputs.current = input; });
  const keepFiltersRef = useRef(true);
  const setKeepFilters = useCallback((on: boolean) => {
    keepFiltersRef.current = on;
    setPass((p) => (p ? { ...p, keepFilters: on } : p));
  }, []);
  useEffect(() => () => { stopRef.current = true; gate.stop(); disposeRef.current?.(); }, [gate]);

  const start = useCallback(() => {
    const {
      inventory, game, userGeasLevels, userCodexLevel, excludedPieces, worklistClaims, heroFilters, presetFilters, presetGems, heroPriority,
      presetRank, presetRules, defaultReforgeMode, defaultRerollPotential, topN, topK, notify,
    } = inputs.current;
    if (runningRef.current || !inventory || !game) return;
    const rows = presetRows(inventory);
    const presetOf = new Map(rows.map((r) => [presetId(r.preset), r.preset]));
    const keptOf = (t: ReoptimizeTarget) => {
      const preset = presetOf.get(t.presetNum);
      return preset && presetFilters[presetFiltersKey(preset, t.heroUid)];
    };
    const targets = reoptimizeQueue({
      rows, presetHeroes: loadPresetHeroes(), heroPriority, presetRank,
      roster: new Set(inventory.characters.map((c) => c.uid)), rules: presetRules,
      defaultRule: (uid) => defaultRuleOfHero(game, inventory.characters, uid),
      ...heroLookups(inventory, game),
    }).map((t) => {
      return { ...t, ...(keptOf(t) ? { kept: true as const } : {}) };
    });
    if (targets.length === 0) {
      notify("No preset to re-optimize — give a preset a reference hero");
      return;
    }
    runningRef.current = true;
    stopRef.current = false;
    keepFiltersRef.current = true;
    setRunId((n) => n + 1);
    const rowOf = new Map(rows.map((r) => [presetId(r.preset), r]));
    const presetHeroes = loadPresetHeroes();
    const { classOf } = heroLookups(inventory, game);
    const presetNameOf = (num: number | undefined) => (num != null && presetOf.get(num)?.name) || "a preset ranked above";
    const references = presetReferences(rows, presetHeroes, inventory, game);
    const holds = presetHolds(inventory, presetRank, references);
    // The gems: every preset's, then those of the outfits applied on the way.
    const gemHolds = presetGemHolds({ inventory, rank: presetRank, presetHeroes, references, kept: presetGems });
    /** What the applied presets hold, their associated heroes' EE included. */
    const appliedHolds = new Map<number, HeldGems[]>();
    const gemsAgainst = (t: ReoptimizeTarget, builds: ReadonlyMap<number, SolveBuild | null>) => heldGemsAgainst(
      gemHolds, presetRank, t.presetNum, new Map([...builds].map(([num, b]) => [num, b && (appliedHolds.get(num) ?? heldByBuild(num, b, inventory))] as const)),
    );
    const excluded = new Set(excludedPieces);
    const savedBuilds = loadSavedBuilds();
    // The window's footing (real rolls, the hero's evaluation): the pass
    // picks each outfit on the very comparison the window shows.
    // Gear indexed once for the pass: each preset reads up to Result count builds (R-160).
    const evalCtx: PresetEvalContext = withGearIndex({
      inventory, game, savedBuilds, worklistClaims,
      heroes: heroBases(inventory, game, userGeasLevels, userCodexLevel, (uid) => priorityOf(uid, { heroFilters, savedBuilds })),
    });
    setPass({ targets, index: 0, phase: "solving", current: null, records: [], queued: [], stopping: false, keepFilters: true, rows, ctx: evalCtx });
    const defaults = filterDefaults(defaultReforgeMode, defaultRerollPotential);
    const talismanFamily = talismanFamilyKeys(game.equipment);
    /** What a preset holds on its Talisman and its reference's EE: the outfit
     *  found's, or today's when it changes nothing there. */
    const referenceHolds = (o: ReoptimizeOutcome, line: ReoptimizeLine): HeldGems[] => (changesReference(line) && o.build
      ? heldByBuild(o.presetNum, o.build, inventory) : gemHolds.filter((h) => h.preset === o.presetNum && !h.associated));
    // The associated heroes' gems follow the cards' rules (`bestEeGemsFor`).
    const gemCtx: PresetEvalContext = {
      ...evalCtx, excludedPieces: excluded,
      excludedHeroesFor: (uid, num) => { const p = num == null ? undefined : presetOf.get(num); return ((p && presetFilters[presetFiltersKey(p, uid)]) ?? heroFilters[uid])?.excludedHeroes; },
    };
    /** What an applied preset keeps in the app, once its outfit is on its way:
     *  its gems, and the filters changed in the window unless told not to. */
    const remember = (o: ReoptimizeOutcome) => {
      const preset = presetOf.get(o.presetNum);
      if (!preset) return;
      const key = presetFiltersKey(preset, o.heroUid);
      const line = reoptimizeLine(o, rowOf.get(o.presetNum), evalCtx);
      const associated = o.associated ?? [];
      if (o.build) appliedHolds.set(o.presetNum, [...referenceHolds(o, line), ...associated.map((a) => ({ preset: o.presetNum, uid: a.uid, gems: a.gems, associated: true as const }))]);
      const theirs = Object.fromEntries(associated.map((a) => [a.heroUid, { uid: a.uid, gems: a.gems }]));
      const gems = o.build && presetGemsOf(o.build, inventory);
      if (changesReference(line)) {
        const all = { ...gems, ...(associated.length > 0 ? { associated: theirs } : {}) };
        inputs.current.onKeepGems?.(preset, o.heroUid, Object.keys(all).length > 0 ? all : null);
      } else if (associated.length > 0) inputs.current.onKeepAssociatedGems?.(preset, o.heroUid, theirs);
      if (o.edited && o.asked && keepFiltersRef.current) inputs.current.onKeepFilters?.(key, o.asked);
    };
    const recoOf = passRecos(() => inputs.current.notify("outerpedia's reco couldn't be loaded: the presets it was needed for are solved from their current pieces alone, each says so"));
    const run = async () => {
      const { createTeamSolver } = await import("../../lib/teams/teamSolver.js");
      const solver = createTeamSolver({ inventory, game, userGeasLevels, userCodexLevel, topN, topK });
      disposeRef.current = solver.dispose;
      abortRef.current = solver.abort;
      try {
        return await runPresetsReoptimize({
          targets,
          excluded,
          claims: worklistClaims,
          cannotCrit: (uid) => heroCannotCrit(game, inventory.characters, uid),
          // Wait for Apply / Skip / Stop; Apply queues the entry first.
          decide: (o, index) => gate.ask(o, index, () => {
            // Against what the hero wears NOW: a capture may have come in
            // while the preset waited (R-161).
            const line = reoptimizeLine(o, rowOf.get(o.presetNum), evalCtx);
            const entry = changesReference(line) ? reoptimizeEntry(o, inputs.current.inventory ?? inventory, inputs.current.game ?? game, () => crypto.randomUUID(), Date.now(), line.gems > 0) : null;
            if (entry) {
              inputs.current.queue(`Re-optimized ${o.presetName || "preset"}`, [entry]);
              setPass((p) => (p ? { ...p, queued: [...p.queued, o.presetNum] } : p));
            }
            remember(o);
          }),
          presetPieces: new Map(rows.map((r) => [presetId(r.preset), presetOutfit(r)])),
          borrowed: (t) => { const r = rowOf.get(t.presetNum); return r ? borrowedChaos(t.heroUid, presetOutfit(r), evalCtx) : []; },
          heldReason: (t, filters, heldBy) => heldReason({
            game, inventory, heroUid: t.heroUid, heroPriority: {}, excludedPieceUids: [...excluded, ...claimedByOthers(worklistClaims, t.heroUid)],
            filters: buildSolveFilters({ ...filters, options: { ...filters.options, equippedScope: "all" } }),
          }, classOf(t.heroUid), new Map([...heldBy].map(([uid, by]) => [uid, by ?? presetNameOf(presetHoldersOf(holds, uid, t.presetNum)[0])]))),
          heldEeGems: (t, builds) => {
            const ee = evalCtx.gearIndex?.eeOf.get(t.heroUid);
            return ee && gemsAgainst(t, builds).find((h) => h.uid === ee.uid)?.gems;
          },
          heldGems: (t, builds, filters) => heldGemIds(gemsAgainst(t, builds), inventory.gear, (g) => excluded.has(g.uid) || onExcludedHero(g, t.heroUid, filters.excludedHeroes)),
          associatedGems: (o, builds) => {
            const line = reoptimizeLine(o, rowOf.get(o.presetNum), evalCtx);
            const uids = new Set(o.build!.pieceUids);
            return associatedEeGems({
              num: o.presetNum, referenceUid: o.heroUid, associatedUids: presetHeroes[String(o.presetNum)]?.associatedUids ?? [],
              outfit: changesReference(line) ? inventory.gear.filter((g) => uids.has(g.uid) && g.slot !== "exclusive") : presetOutfit(rowOf.get(o.presetNum)!),
              own: referenceHolds(o, line), above: gemsAgainst(o, builds), holds: gemHolds, filters: o.edited ? o.asked : keptOf(o),
              ctx: o.edited && o.asked ? { ...gemCtx, excludedHeroesFor: () => o.asked!.excludedHeroes } : gemCtx,
            });
          },
          asLeft: (t, builds) => {
            const savedGems = gemsLeftTo(t.presetNum, {
              talisman: presetOutfit(rowOf.get(t.presetNum)!).find((g) => g.slot === "ooparts"), ee: evalCtx.gearIndex?.eeOf.get(t.heroUid),
            }, gemHolds, gemsAgainst(t, builds), inventory);
            return savedGems ? { ...t, savedGems } : t;
          },
          heldAbove: (t, decided) => presetBlockedUids(withoutPresets(holds, decided), t.presetNum),
          filtersOf: async (t, edited) => {
            const hero = inventory.characters.find((c) => c.uid === t.heroUid);
            if (!hero) return { reason: "No longer in the roster" };
            const noCrit = heroCannotCrit(game, inventory.characters, t.heroUid);
            const row = rowOf.get(t.presetNum);
            // With the Chaos pieces it is read with, its hero's included.
            const outfit = row ? [...presetOutfit(row), ...borrowedChaos(t.heroUid, presetOutfit(row), evalCtx)] : [];
            let recoFailed = false;
            const base = edited ? cloneFilters(edited) : await presetBaseFilters({
              kept: keptOf(t),
              noCrit,
              pieces: outfit,
              own: () => filtersForHero(heroFilters, t.heroUid, defaults, priorityOf(t.heroUid, { heroFilters, savedBuilds })?.priority),
              patch: async () => {
                const r = await recoOf(hero.charId);
                // Without it the preset asks for less: said, not silent.
                recoFailed = r.status === "error";
                return presetOptimizePatch({
                  pieces: outfit,
                  reco: r.status === "ok" ? r.reco : null,
                  game,
                  talismanFamily,
                }).patch;
              },
            });
            // Today's stats (sevih 16/12): real rolls, picked as the window reads them.
            const asked = realRollsFilters(base);
            const today = evaluatePresetFor(t.heroUid, row ? presetOutfit(row) : [], scoredContext(evalCtx, t.heroUid, asked.priority, asked.target, asked.buffs), t.savedGems);
            // An outfit with a piece gone says nothing of what the preset had:
            // its minimums stay.
            const { filters, lowered } = lowerMins(asked, row && row.missingCount === 0 ? today : null);
            // CHC at 100 % in real rolls today: kept (sevih, 16/12 15:44).
            // Rogue's Charm, or its effect: 100 % whatever it has today (sevih, 29/12).
            const chcToday = today?.finalStats.critRate ?? null;
            const charm = asksForRogueCharm(filters, row?.presentPieces ?? [], critChainTalismans(game), talismanFamily);
            const floored = chcFloorFilters(filters, chcToday, noCrit, charm);
            return { filters, lowered, asked: base, ...(recoFailed ? { recoFailed } : {}), ...(floored ? { floored, ...(charm ? { rogueCharm: { chcToday } } : {}) } : {}) };
          },
          pick: (t, priority, target, buffs) => (builds) => pickInRealRolls(builds, t.heroUid, t.rule, priority, evalCtx, target, buffs),
          judge: (t, build, filters) => { const r = rowOf.get(t.presetNum); return judgeOutfit(t, r ? presetOutfit(r) : [], build, filters, evalCtx); },
          solve: solver.solve,
          shouldStop: () => stopRef.current,
          onStart: (_t, index) => setPass((p) => (p ? { ...p, index, phase: "solving", current: null } : p)),
          onDone: (rec) => {
            keepFiltersRef.current = true;
            setPass((p) => (p ? { ...p, records: [...p.records, rec], keepFilters: true } : p));
          },
        });
      } finally {
        solver.dispose();
        disposeRef.current = null;
        abortRef.current = null;
      }
    };
    void run().then(
      () => undefined,
      (err: unknown) => notify(`Re-optimize presets failed — ${err instanceof Error ? err.message : String(err)}`),
    ).finally(() => {
      runningRef.current = false;
      // The summary stays until Close.
      setPass((p) => (p ? { ...p, phase: "done", current: null, stopping: false } : p));
    });
  }, [gate]);

  // A Worklist entry that can't be queued leaves the preset waiting: said,
  // and Skip / Stop still answer it (R-164).
  const apply = useCallback(() => {
    try { gate.apply(); } catch (err) {
      inputs.current.notify(`Couldn't queue this outfit in the Worklist — ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [gate]);

  const skip = useCallback(() => { gate.skip(); }, [gate]);

  /** The preset at hand again, with these filters (null: its own). */
  const retry = useCallback((filters: SolverFilters | null) => { gate.retry(filters); }, [gate]);

  /** Stop: at once, the solve in progress cut short. What was decided stays. */
  const stop = useCallback(() => {
    if (!runningRef.current) return;
    stopRef.current = true;
    if (gate.stop()) return;
    setPass((p) => (p ? { ...p, stopping: true } : p));
    abortRef.current?.();
  }, [gate]);

  const close = useCallback(() => { if (!runningRef.current) setPass(null); }, []);

  return { pass, runId, start, apply, skip, stop, close, retry, setKeepFilters };
}
