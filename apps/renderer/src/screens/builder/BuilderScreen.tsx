/**
 * Builder — Fribbels-style dense optimizer: filters reducer, every panel, and
 * the wiring to the solver orchestrator (worker pool), results and equip.
 *
 *   ┌─────┬─────┬───────┬──────┬─────┬─────┬──────┬─────┐
 *   │Hero │Stats│Options│StFilt│RatFt│SsPri│AccMst│Sets │     ← top band
 *   ├─────┴─────┴───────┴──────┴─────┴─────┴──────┴─────┤
 *   │  RESULTS TABLE (sortable, color heatmap)  │ Search│     ← middle
 *   │                                            │ stats │
 *   │                                            │Actions│
 *   ├────────────────────────────────────────────┴───────┤
 *   │ [Weapon][Helmet][Armor][Acc][Gloves][Boots]        │     ← bottom
 *   └────────────────────────────────────────────────────┘
 *
 */
import { heroKitOf } from "../../lib/heroKit.js";
import { launchOf } from "../../lib/launchBonus.js";
import { heroFightOf, inFight, ratedDef, resolveTarget, targetInForce, withTargetCounted } from "../../lib/solver/target.js";
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { Character, GameData, GearPiece, Inventory, UserGeasLevels } from "@gear-solver/core";
import { composeCharStats, personalGiftOf, effectiveCharacter, expToLevel, gameRulesOf } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import { deadSlotsReason, emptySlotsSetsReason } from "../../lib/solver/emptyReason.js";
import { computeFinalStats, computeFinalStatsInTeam, type TeamBuff } from "../../lib/composeBuild.js";
import { calcBattlePower } from "../../lib/solver/cp.js";
import type { ReforgeMode } from "../../lib/solver/engine.js";
import type { SolveBuild, SolveMode } from "../../lib/solver/types.js";
import { computeCheapRatings, computeScore } from "../../lib/solver/ratings.js";
import { loadoutUidsOf, type CompareSide } from "../../lib/solver/compareBuilds.js";
import type { HeroPriority } from "../../lib/storage/heroPriority.js";
import { defaultRuleOfHero, type PickRule } from "../../lib/solver/pickRule.js";
import { storedPresetRule, type PresetRules } from "../../lib/presets/reoptimize.js";
import { presetHoldersOf, type PresetHolds } from "../../lib/presets/presetHolds.js";
import {
  filterDefaults, solverFiltersReducer, type SolverFilters,
} from "../../lib/solver/builderFilters.js";
import { knownModuleEffects } from "../../lib/chaos/chaosPrefs.js";
import { talismanFamilyKeys, translateRecoBuild, type StructuredCharacterReco, type StructuredRecoBuild } from "../../lib/reco/translateReco.js";
import { fetchRecoForHero } from "../../lib/reco/fetchReco.js";
import { equipPieces, type EquipOutcome } from "../../equip.js";
import type { WorklistEntry } from "../../lib/storage/worklist.js";
import { worklistChangesFor } from "../../lib/worklist/changes.js";
import { cloneFilters, filtersForHero, withHeroFilters, type HeroFiltersMap } from "../../lib/storage/heroFilters.js";
import { presetFiltersKey, type PresetFiltersMap } from "../../lib/storage/presetFilters.js";
import { PRESET_KEPT_NOTE, setPlanLabel, type BuilderPatch } from "../../lib/presets/optimize.js";
import { heroRuleNote, presetHead, PRESET_RANK_DETAIL, type RuleNote } from "../../lib/optimizerHeadline.js";
import { RuleHelp } from "../../design/RuleHelp.js";
import { passivesByStat, passivesOverMax, teamPassivesNotice } from "../../lib/teams/teamPassives.js";
import { talismanBuffsNotice, talismanMainsNotice, teamBuffsOf, type TeamContext } from "../../lib/teams/teamContext.js";
import { teamBuildOf, type TeamBuild } from "../../lib/teams/teams.js";
import { priorityOf, type Priority } from "../../lib/heroPriority/weights.js";
import { recoPriorityOf, samePriority, solveDecision } from "../../lib/reco/recoPriority.js";
import { deltaCpLabel } from "../../lib/deltaCp.js";
import { diffBuildVsLoadout, takeOffsOf } from "../../lib/buildDiff.js";
import {
  addSavedBuild, loadSavedBuilds, persistSavedBuilds, removeSavedBuild,
  type SavedBuild, type SavedBuildsMap,
} from "../../lib/storage/savedBuilds.js";
import {
  addFilterPreset, loadFilterPresets, persistFilterPresets, removeFilterPreset,
  type FilterPreset, type FilterPresetsMap,
} from "../../lib/storage/filterPresets.js";
import { addLocalPreset, wireUidsFromBuild } from "../../lib/storage/localPresets.js";
import { onBackupImported } from "../../lib/storage/transfer.js";
import { onDataPruned, pruneFilters } from "../../lib/storage/dataHash.js";
import { migrateReforge, REFORGE_MODES } from "../../lib/solver/reforge.js";
import type { SelectedComposition } from "./composition.js";
import { displayNameOf } from "../../lib/heroes/heroName.js";
import { heroListOrder } from "../../lib/heroes/heroListOrder.js";
import { armorSetCatalogFromInventory, passiveCatalogFromInventory } from "./catalogs.js";
import { uniqueGearCatalog } from "./uniqueGear.js";
import { chaosBestRanks } from "../../lib/chaos/chaosPanel.js";
import { availableChaos } from "../../lib/chaos/chaosPick.js";
import { statLabelFor } from "./statColumns.js";
import { BuilderToolbar } from "./BuilderToolbar.js";
import { ResultsTable, RESULT_ROW_H } from "./ResultsTable.js";
import { EquipBuildButton } from "./EquipBuildButton.js";
import { BottomGearBand } from "./BottomGearBand.js";
import { ComparePanel, type ComparePanelSide } from "./ComparePanel.js";
import { StatsPanel } from "./StatsPanel.js";
import { BuildEffectsPanel } from "./BuildEffectsPanel.js";
import { SubValuePanel } from "./SubValuePanel.js";
import { DmgPer1PctPanel } from "./DmgPer1PctPanel.js";
import { RecoStatusLines, RightSidebar } from "./RightSidebar.js";
import { SIDE_COLUMN, SIDE_PANELS_KEY, SidePanelsContext, allFolded, foldAll, toggleFold, type SideFolds } from "./sidePanels.js";
import { usePersistedState } from "../../hooks/usePersistedState.js";
import { RecoBuildPicker } from "./RecoBuildPicker.js";
import type { PriorityBannerState } from "./PriorityBanner.js";
import { FilterFooter } from "./FilterFooter.js";
import { PromptDialog } from "./PromptDialog.js";
import { useSolverSession } from "./useSolverSession.js";
import { clampSetting, settingDefault } from "../../lib/settings.js";
import { presetId, presetIdNum } from "../../lib/presets/presetId.js";
import { hasScorePriority, heroCannotCrit, scoreRecoPriority } from "../../lib/solver/noCrit.js";

interface BuilderScreenProps {
  inventory: Inventory | null;
  game: GameData | null;
  /** Account-wide Geas node levels — falls back to per-node max in the composer. */
  userGeasLevels: UserGeasLevels | null;
  /** Resolved codex level 0..11 — composer fallback if null. */
  userCodexLevel: number | null;
  /** Account-global hero priority ranks (owned by App, edited in Builds) — fed
   *  to the solver for the "Equipped items → ≤ lower priority" scope. */
  heroPriority: HeroPriority;
  /** Filters kept per hero (owned by App, `gs.solver.heroFilters`) — restored
   *  when the Builder opens a hero; the open hero's entry is rewritten through
   *  `onHeroFiltersChange` at every change of its filters. */
  heroFilters: HeroFiltersMap;
  onHeroFiltersChange: Dispatch<SetStateAction<HeroFiltersMap>>;
  /** Filters kept per preset (owned by App, `gs.solver.presetFilters`): while
   *  the Optimizer is on a preset, its filters are read and written there and
   *  the hero's own stay as they are. */
  presetFilters?: PresetFiltersMap;
  onPresetFiltersChange?: Dispatch<SetStateAction<PresetFiltersMap>>;
  /** The presets' own rules (owned by App, edited in Presets): a solve aimed
   *  at a preset searches a second time on its rule. */
  presetRules?: PresetRules;
  /** Account-global "never use" piece UIDs (owned by App, edited in Inventory)
   *  — dropped from every slot pool before the cartesian. */
  excludedPieceUids?: Set<string>;
  /** Worklist reservations (pieceUid → claiming heroUid, unapplied changes only,
   *  owned by App) — a claimed piece is treated by the solver as if equipped on
   *  the claiming hero, so the equipped scope + rank rules honor what earlier
   *  queued builds already reserved. */
  worklistClaims?: Record<string, string>;
  /** In-game presets' pieces and ranks (owned by App, edited in Presets) —
   *  "Optimize preset →" (`initialPatch.preset`) keeps out the pieces of
   *  every preset not strictly lower priority than it. */
  presetHolds?: PresetHolds;
  /** Heroes that already have a Worklist entry (owned by App) — "+ Worklist"
   *  then replaces it, and says so. */
  worklistHeroUids?: ReadonlySet<string>;
  /** Toggle a piece in/out of the global exclusion set (App owns it) — wired to
   *  the results gear-card footer so a trash roll can be excluded from results. */
  onToggleExclude?: (uid: string) => void;
  /** Hero UID to preselect on mount — set when the user clicks "Optimize →"
   *  on the Builds tab. Read once via the `selectedUid` initializer. */
  initialHeroUid?: string | null;
  /** Called once on mount after consuming `initialHeroUid`, so the parent can
   *  clear it (a later plain visit to the Builder shouldn't re-preselect). */
  onInitialHeroConsumed?: () => void;
  /** The preset to open `initialHeroUid` on — set by the Presets tab's
   *  "Optimize preset →", read with `initialHeroUid` (and cleared with it). */
  initialPatch?: BuilderPatch | null;
  /** Called after "Apply to snapshot" rewrote the captured snapshot, so the
   *  parent re-imports the inventory (App's `refreshInventory`). */
  onAfterEquip?: () => void;
  /** Why "Apply to snapshot" can't run right now (the game is open,
   *  `applyBlockedReason`), or null — greys the button out ahead of the click. */
  applyBlockedReason?: string | null;
  /** Queue the selected build's per-slot diff onto the cross-hero worklist
   *  (App owns the list; it replaces the hero's entry if there is one).
   *  Undefined disables the "+ Worklist" button. */
  onAddToWorklist?: (entry: WorklistEntry) => void;
  /** Solver-pool override (Settings → Solver): null = auto. Drives the footer
   *  read-out and forces a worker-pool rebuild when it changes. */
  workerCount?: number | null;
  /** Ranked builds returned by a solve (Settings → Solver; defaults in lib/settings.ts). */
  topN?: number;
  /** Per-worker heap depth before merge (Settings → Solver). */
  topK?: number;
  /** Results-table column heatmap on/off (Settings › Display). */
  heatmap?: boolean;
  /** Compact gear cards under the results (Settings › Display). */
  compactCards?: boolean;
  /** Results table viewport height, in rows (Settings › Display, and the
   *  table's height slider). Owned by App (`gs.builder.resultRows`). */
  resultRows?: number;
  onResultRowsChange?: (rows: number) => void;
  /** Show a toast (App's `notify`) — SOLVE says when it fell back to Combat
   *  Power for want of a priority and a reco. */
  onNotify?: (text: string) => void;
  /** Reforge mode and Transistone potential a hero with no kept filters opens
   *  on (Settings › Solver, `gs.solver.reforgeMode` / `.rerollPotential`); a
   *  hero's own choice stays with its filters. */
  defaultReforgeMode?: ReforgeMode;
  defaultRerollPotential?: boolean;
  /** Team context — set by a member's "Optimize →" on the Teams tab (App's
   *  `teamContextOf`). While the open hero is that member: their filters are
   *  loaded and every edit goes to `onTeamFiltersChange` (never to
   *  `heroFilters`), the solve follows the team's piece rule (scope pinned to
   *  "all", `teamSolveScope`), a banner names the team and each result offers
   *  "Use for team". Switching heroes here leaves it (`onLeaveTeam`). */
  team?: TeamContext | null;
  onTeamFiltersChange?: (teamId: string, heroUid: string, filters: SolverFilters) => void;
  /** Retain a result as the member's build (App then opens the Teams tab). */
  onUseForTeam?: (teamId: string, heroUid: string, build: TeamBuild) => void;
  onBackToTeams?: () => void;
  onLeaveTeam?: () => void;
  /** Whether a solve is running here — App greys the Teams tab's "Build
   *  team" out meanwhile (one solve at a time). */
  onSolvingChange?: (solving: boolean) => void;
  /** A solve ended: App says it when another tab is shown. */
  onSolveEnd?: (text: string) => void;
}

/** Why the "Equipped items" scope is greyed out in team context. */
const TEAM_SCOPE_LOCK = "Team: pinned to All — a member may take any piece (worn by a hero outside the team, held by an in-game preset or reserved by the Worklist), except the never-use pieces and those of the builds of the members placed before them.";

/** Cartesian size (∏ per-slot pools) above which the Builder warns the solve
 *  will be slow and nudges the user to prune. Sits above the combo budget of
 *  any pruned solve (`COMBO_BUDGET × topPct/30`: ~16M at the default Top% 60,
 *  ~26M at 99), so those clear it, while an exhaustive (Top% 100) solve on a
 *  real account trips it. */
const CARTESIAN_WARN = 50_000_000;
/** No team buffs (outside team context) — a stable reference for the memos. */
const NO_TEAM_BUFFS: readonly TeamBuff[] = [];

/** Compact big-number label for the guard-rail (2.4e9 → "2.4B"). */
function formatCombos(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(0)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)}K`;
  return String(n);
}

/** The `sourceKey` of a preset's filters. */
const presetSource = (key: string): string => `preset:${key}`;

/** Filters a hero opens on: their kept set, else the defaults (the reforge
 *  mode and Transistone potential of Settings › Solver) with the hero's
 *  `priorityOf` (their latest saved build's priority, if any — the one the
 *  Presets tab scores them with), so both tabs give the hero the same score. */
function startFiltersFor(uid: string | null, map: HeroFiltersMap, savedBuilds: SavedBuildsMap, defaults: SolverFilters): SolverFilters {
  return filtersForHero(map, uid, defaults, uid ? priorityOf(uid, { heroFilters: map, savedBuilds })?.priority : null);
}

/* ─────────────────────────────────────────────────────────────────────────
 * Top-level layout
 * ───────────────────────────────────────────────────────────────────────── */
export function BuilderScreen({ inventory, game, userGeasLevels, userCodexLevel, heroPriority, heroFilters, onHeroFiltersChange, presetFilters, onPresetFiltersChange, presetRules, excludedPieceUids, worklistClaims, presetHolds, worklistHeroUids, onToggleExclude, initialHeroUid, onInitialHeroConsumed, initialPatch, onAfterEquip, applyBlockedReason = null, onAddToWorklist, workerCount = settingDefault("workerCount"), topN = settingDefault("topN"), topK = settingDefault("topK"), heatmap = settingDefault("heatmap"), compactCards = settingDefault("compactCards"), resultRows = settingDefault("resultRows"), onResultRowsChange, onNotify, defaultReforgeMode = settingDefault("reforgeMode"), defaultRerollPotential = settingDefault("rerollPotential"), team = null, onTeamFiltersChange, onUseForTeam, onBackToTeams, onLeaveTeam, onSolvingChange, onSolveEnd }: BuilderScreenProps) {
  const [selectedUid, setSelectedUid] = useState<string | null>(initialHeroUid ?? null);
  // Team context applies while the open hero is the member it names; the
  // filters loaded follow it (`sourceKey`: the member, else the preset, else
  // the hero).
  const teamActive = team && team.heroUid === selectedUid ? team : null;
  // Team context: the other members' Talisman mains and the team passives the stats count.
  const teamBuffs: readonly TeamBuff[] = useMemo(() => (teamActive ? teamBuffsOf(teamActive) : NO_TEAM_BUFFS), [teamActive]);
  // The preset "Optimize preset →" aims at, tied to the hero it opened — set
  // with the patch below, dropped as soon as the user switches heroes.
  const [targetPreset, setTargetPreset] = useState<{ uid: string; num: number; key: string } | null>(null);
  const targetPresetNum = targetPreset && targetPreset.uid === selectedUid ? targetPreset.num : null;
  // Its filters, apart from the hero's own (`presetFiltersKey`).
  const presetKey = targetPreset && targetPresetNum != null && !teamActive ? targetPreset.key : null;
  const sourceKey = teamActive ? `team:${teamActive.teamId}:${teamActive.heroUid}` : presetKey ? presetSource(presetKey) : `hero:${selectedUid ?? ""}`;
  // Results table viewport height, in rows — capped so the bottom gear band
  // stays visible instead of the table greedily eating all vertical space.
  // App persists it (`resultRows`, lib/settings.ts); the slider's value is held
  // within the setting's bounds.
  const setResultRows = (n: number) => onResultRowsChange?.(clampSetting("resultRows", n));
  // Persistence — loaded once on mount, mutated via the add/remove helpers
  // and re-persisted explicitly (vs hooking into a useEffect that fires
  // on every render, which would re-write the blob on hero switch etc.).
  const [savedBuildsMap, setSavedBuildsMap] = useState<SavedBuildsMap>(() => loadSavedBuilds());
  const [filterPresetsMap, setFilterPresetsMap] = useState<FilterPresetsMap>(() => loadFilterPresets());
  // Per-hero filter memory (App's `heroFilters`, durable — see
  // `startFiltersFor`). `prevSourceRef` tracks whose filters are currently
  // loaded and `loadedFiltersRef` the set they were loaded with (not written
  // back until changed); `heroFiltersRef` and `savedBuildsRef` mirror the map
  // and the saved builds for the hero-change effect, which mustn't re-fire on
  // their changes.
  const heroFiltersRef = useRef<HeroFiltersMap>(heroFilters);
  const presetFiltersRef = useRef(presetFilters);
  const savedBuildsRef = useRef(savedBuildsMap);
  // The hero defaults (Settings › Solver), read at a hero change only —
  // changing them leaves the open hero's filters as they are.
  const defaultsRef = useRef(filterDefaults(defaultReforgeMode, defaultRerollPotential));
  const [filters, dispatch] = useReducer(solverFiltersReducer, initialHeroUid ?? null,
    (uid: string | null) => (teamActive ? cloneFilters(teamActive.filters) : startFiltersFor(uid, heroFilters, savedBuildsMap, filterDefaults(defaultReforgeMode, defaultRerollPotential))));
  // What the hero is built for: the member's rule, the preset's, else the
  // class's — Damage once a target is picked by hand.
  const defaultRule = defaultRuleOfHero(game, inventory?.characters, selectedUid ?? "");
  const solveRule: PickRule = teamActive?.rule
    ?? (!teamActive && targetPresetNum != null ? storedPresetRule(presetRules ?? {}, targetPresetNum) : null)
    ?? (filters.target ? "dmg" : defaultRule);
  const filtersRef = useRef(filters);
  const loadedFiltersRef = useRef<SolverFilters | null>(filters);
  // Whose filters are loaded: the source key, and the team member when they
  // are a member's (their edits are written there, not to `heroFilters`).
  const prevSourceRef = useRef(sourceKey);
  const loadedTeamRef = useRef<{ teamId: string; heroUid: string } | null>(teamActive ? { teamId: teamActive.teamId, heroUid: teamActive.heroUid } : null);
  // Live selection for async callbacks — their closure keeps the hero they
  // started on (see `getPreset`).
  const selectedUidRef = useRef(selectedUid);
  // Synced after the commit, not during render. Layout effects of a commit all
  // run before its passive effects, so the hero-change effect below reads the
  // map, saved builds and hero defaults of that commit.
  useLayoutEffect(() => {
    filtersRef.current = filters;
    selectedUidRef.current = selectedUid;
    heroFiltersRef.current = heroFilters;
    presetFiltersRef.current = presetFilters;
    savedBuildsRef.current = savedBuildsMap;
    const d = defaultsRef.current.options;
    if (d.reforgeMode !== defaultReforgeMode || d.rerollPotential !== defaultRerollPotential) {
      defaultsRef.current = filterDefaults(defaultReforgeMode, defaultRerollPotential);
    }
  });
  /** Transient "Added ✓" / "Replaced ✓" confirmation on the Add-to-worklist
   *  button. */
  const [worklistAdded, setWorklistAdded] = useState<"added" | "replaced" | null>(null);

  // A backup import (Settings) writes localStorage behind this mounted screen:
  // reload both maps, or the next persist would overwrite the imported entries.
  useEffect(() => onBackupImported(() => {
    setSavedBuildsMap(loadSavedBuilds());
    setFilterPresetsMap(loadFilterPresets());
  }), []);
  // A data patch pruned the stored filters behind this mounted screen: reload
  // the presets (already pruned on disk; App reloads the per-hero map), and
  // prune the live filters too — the next write would otherwise put the dead
  // refs back. Solve results are left as they are.
  useEffect(() => onDataPruned((known) => {
    setFilterPresetsMap(loadFilterPresets());
    const pruned = pruneFilters(filtersRef.current, known);
    if (pruned !== filtersRef.current) dispatch({ type: "loadPreset", filters: pruned });
  }), []);

  // In-app name prompt (replaces window.prompt which blocked the renderer
  // thread and didn't match the rest of the UI's styling). `pending` carries
  // the action to run once the user confirms the name.
  const [namePrompt, setNamePrompt] = useState<{
    title: string;
    placeholder: string;
    onConfirm: (name: string) => void;
  } | null>(null);

  // Build inventory uid→piece lookup once per inventory change — bottom
  // gear band needs full piece data to render and the results table only
  // carries UIDs (saves bytes through postMessage).
  const pieceByUid = useMemo(() => {
    const m = new Map<string, GearPiece>();
    if (inventory) for (const g of inventory.gear) m.set(g.uid, g);
    return m;
  }, [inventory]);

  // Index characters by uid so the result gear cards can resolve each piece's
  // `equippedBy` to a character — surfacing whether applying a recommended
  // piece would steal it off another hero.
  const charsByUid = useMemo(() => {
    const m = new Map<string, Character>();
    if (inventory) for (const c of inventory.characters) m.set(c.uid, c);
    return m;
  }, [inventory]);

  // Hero picker order (toolbar and "Don't take from…"): rank, then capture —
  // the Builder holds no CP for the whole roster.
  const pickerHeroes = useMemo(() => heroListOrder(inventory?.characters ?? [], { rank: heroPriority }), [inventory, heroPriority]);

  const selected = useMemo<Character | null>(() => {
    if (!inventory) return null;
    return selectedUid ? inventory.characters.find((c) => c.uid === selectedUid) ?? null : null;
  }, [inventory, selectedUid]);

  // The unique effects the hero's weapons and accessories could bring, by
  // effect id, with a piece's name: what the Target asks about.
  const targetGear = useMemo(() => {
    const out = new Map<string, string>();
    const cls = selected && game ? effectiveCharacter(selected, game.characters).def?.cls ?? null : null;
    if (!inventory || !game?.gearEffects || !cls) return out;
    for (const g of inventory.gear) {
      if ((g.slot !== "weapon" && g.slot !== "accessory") || !g.setId || !game.gearEffects[g.setId] || (g.classLimit && g.classLimit !== cls)) continue;
      if (!out.has(g.setId)) out.set(g.setId, (g.name ?? g.setId).trim());
    }
    return new Map([...out].sort((a, b) => a[1].localeCompare(b[1])));
  }, [inventory, game, selected]);

  // Solver session — orchestrator, solves, pre-solve estimate, progress and
  // results (`useSolverSession`).
  const {
    solveMode, setSolveMode, orchestratorRef, resultsReforge, setResultsReforge, solving, setSolving, progressStore,
    livePoolSizes, resetSolveProgress, solveResults, setSolveResults, lastSolveMs, setLastSolveMs, lastDebugInfo,
    setLastDebugInfo, solveError, setSolveError, emptyCause, setEmptyCause, estimatePools, selectedBuild,
    selectedBuildIdx, setSelectedBuild, selectBuildAt, displayFilter, setDisplayFilter, lastSolveMode, setLastSolveMode, startSolve, cancelSolve,
    displayedResults, resolvedWorkers, applyClientFilter, solveScope, regraded,
  } = useSolverSession({ selectedUid, selected, inventory, game, filters, userGeasLevels, userCodexLevel, heroPriority, excludedPieceUids, worklistClaims, presetHolds, targetPresetNum, team: teamActive, rule: solveRule, workerCount, topN, topK, onSolveEnd });
  // App's one-solve-at-a-time gate ("Build team" on the Teams tab).
  useEffect(() => { onSolvingChange?.(solving); }, [solving, onSolvingChange]);
  useEffect(() => () => onSolvingChange?.(false), [onSolvingChange]);
  /** The latest render's `startSolve` — read by `solve` after its reco fetch:
   *  the click's own closure holds the filters, inventory, target preset and
   *  exclusions of the click, while they stay editable (and a re-import can
   *  land) during the fetch. Synced after each commit, like `filtersRef`. */
  const startSolveRef = useRef(startSolve);
  useLayoutEffect(() => { startSolveRef.current = startSolve; });

  /** Right-click on a result cell → "Min ≥ / Max ≤ <value>": set that bound
   *  (the other one stays) and re-solve in the last solve's mode (Score before
   *  any solve), with the row's pieces pinned through the prunes so it stays
   *  reachable under its own bound (`pinPieceUids`, this solve only). Each
   *  gesture is a request of its own (`seq`), so the re-solve fires once per
   *  gesture whatever the filters became (a bound equal to the one set
   *  included), never on a later filter edit; the effect runs on the render
   *  that carries the new band — `startSolve` reads `filters` from its closure,
   *  stale in this handler. */
  const [thresholdSolve, setThresholdSolve] = useState<{ seq: number; mode: SolveMode; pins: readonly string[] } | null>(null);
  const setThresholdAndResolve = useCallback((kind: "stat" | "rating", key: string, bound: "min" | "max", value: number, pinPieceUids: readonly string[]) => {
    dispatch(kind === "stat"
      ? { type: "setStatFilter", stat: key, bound, value }
      : { type: "setRatingFilter", rating: key, bound, value });
    setThresholdSolve((prev) => ({ seq: (prev?.seq ?? 0) + 1, mode: lastSolveMode, pins: pinPieceUids }));
  }, [lastSolveMode]);
  useEffect(() => {
    if (thresholdSolve) startSolve(thresholdSolve.mode, thresholdSolve.pins);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thresholdSolve]);
  /** SOLVE with the reco's priority (`solve`): the solve fires from the effect
   *  below, on the render that carries the reco's weights. */
  const pendingSolveRef = useRef<SolveMode | null>(null);
  useEffect(() => {
    const mode = pendingSolveRef.current;
    if (!mode) return;
    pendingSolveRef.current = null;
    startSolve(mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  /** Whether any stat/rating band is set — gates the Filter button (nothing to
   *  apply otherwise). */
  const hasAnyBand = Object.keys(filters.statFilters).length > 0 || Object.keys(filters.ratingFilters).length > 0;

  /** Selected build vs the hero's current loadout, per slot — the ONE "slot
   *  changed" rule (the engine's `upg`: piece not on the hero today) read by
   *  Equip, + Worklist and the bottom gear band. */
  const buildDiff = useMemo(
    () => (selectedBuild && selectedUid ? diffBuildVsLoadout(selectedBuild.pieceUids, selectedUid, pieceByUid) : []),
    [selectedBuild, selectedUid, pieceByUid],
  );
  /** The same for the Chaos reactor / module the solve picked (`chaosUids`):
   *  shown in the bottom band and Compare like the other slots, but apart from
   *  `buildDiff` — Equip, + Worklist and `upg` don't move them. */
  const chaosDiff = useMemo(
    () => (selectedBuild && selectedUid ? diffBuildVsLoadout(selectedBuild.chaosUids ?? [], selectedUid, pieceByUid) : []),
    [selectedBuild, selectedUid, pieceByUid],
  );

  // ── Compare ──────────────────────────────────────────────────────────────
  // A result pinned from the table's row menu, compared with the selected row
  // or the hero's current loadout ("vs loadout", or no row selected). Session
  // only; tied to the solve it came from — the next solve drops it (`results`
  // is that solve's array, a new solve brings a new one).
  const [pin, setPin] = useState<{ build: SolveBuild; results: SolveBuild[] } | null>(null);
  const [compareVsLoadout, setCompareVsLoadout] = useState(false);
  // The right column: folded panels and the column hidden, kept across
  // launches (sevih, 16/12 14:45: « replier chaque panneau et masquer la
  // colonne »).
  const [sideFolds, setSideFolds] = usePersistedState<SideFolds>(SIDE_PANELS_KEY, {});
  // The panels on screen (some hide without a build or a hero): « Fold all »
  // reads them, not the whole list (R-154).
  const [shownSidePanels, setShownSidePanels] = useState<ReadonlySet<string>>(() => new Set());
  const registerSidePanel = useCallback((id: string) => {
    setShownSidePanels((s) => (s.has(id) ? s : new Set([...s, id])));
    return () => setShownSidePanels((s) => {
      if (!s.has(id)) return s;
      const next = new Set(s);
      next.delete(id);
      return next;
    });
  }, []);
  const sidePanels = useMemo(() => ({ folds: sideFolds, toggle: (id: string) => setSideFolds((f) => toggleFold(f, id)), register: registerSidePanel }), [sideFolds, setSideFolds, registerSidePanel]);
  const sideHidden = sideFolds[SIDE_COLUMN] === true;
  const pinnedBuild = pin && pin.results === solveResults ? pin.build : null;
  const togglePin = useCallback((i: number) => {
    const b = displayedResults[i];
    if (!b) return;
    setCompareVsLoadout(false);
    setPin((p) => (p?.build === b ? null : { build: b, results: solveResults }));
  }, [displayedResults, solveResults]);
  const closeCompare = useCallback(() => setPin(null), []);

  // ── Apply to snapshot ────────────────────────────────────────────────────
  // Apply the selected build's pieces to the selected hero by rewriting the
  // captured snapshot (`equipPieces`), then let App re-import. We surface how
  // many pieces actually move: skip those already on this hero, and count the
  // ones that would be taken off another hero ("stolen") so the button can warn.
  // A slot the build leaves empty takes the hero's piece off (`takeOffsOf`).
  const takeOffs = useMemo(
    () => (selectedBuild && selectedUid ? takeOffsOf(selectedBuild.emptySlots, selectedUid, pieceByUid) : []),
    [selectedBuild, selectedUid, pieceByUid],
  );
  const equipPlan = useMemo(() => {
    let moving = takeOffs.length, steal = 0;
    for (const d of buildDiff) {
      if (!d.changed) continue; // already on this hero
      moving++;
      if (d.proposed.equippedBy) steal++; // currently on someone else
    }
    return { uids: buildDiff.map((d) => d.proposed.uid), takeOff: takeOffs.map((p) => p.uid), moving, steal };
  }, [buildDiff, takeOffs]);

  // Returns why it failed (unreadable snapshot, 409 while the game is open, …)
  // so the button can say it; on success App re-imports the rewritten snapshot.
  async function equipSelectedBuild(): Promise<EquipOutcome> {
    if (!game || !selectedUid || equipPlan.uids.length + equipPlan.takeOff.length === 0) return "failed";
    const outcome = await equipPieces(game, equipPlan.uids, selectedUid, equipPlan.takeOff);
    if (outcome === "ok") onAfterEquip?.();
    return outcome;
  }

  // When a solve yields no builds, an empty per-slot pool is almost always
  // the cause (filters too strict, or the hero owns no piece for that slot).
  // Surface exactly which slots collapsed to 0 so "0 builds" isn't a silent
  // dead-end. Derived from the last solve's pool sizes (null until a solve
  // runs → falls back to the generic "pick a hero" hint). The EE slot is
  // skipped: a hero without one reports `exclusive: 0` and solves without it.
  // A slot emptied (also) by an excluded main stat or the +15 passive picks
  // says so.
  const emptyReason = useMemo(() => deadSlotsReason(livePoolSizes), [livePoolSizes]);
  // Sets out of reach of the armor slots left empty (R-134): said before any
  // solve, the solve itself can only come back empty.
  const setsReason = useMemo(() => emptySlotsSetsReason(filters.options.emptySlots, filters.setPlans), [filters.options.emptySlots, filters.setPlans]);

  // Team context: what the passives add to each stat a filter bounds, and the
  // maximums they count in once a completed solve came back empty (not a
  // cancelled nor a failed one, R-249).
  const statsFromTeam = useMemo(() => (teamActive?.passives ? passivesByStat(teamActive.passives) : undefined), [teamActive]);
  const solvedEmpty = emptyCause === "filters" && solveResults.length === 0;
  const passivesReason = solvedEmpty ? passivesOverMax(teamActive?.passives, filters) : null;

  // Guard-rail — rough size of the cartesian the solver walks (∏ of the
  // partitionable per-slot pools, post-prune; EE isn't partitioned). While
  // solving the LIVE poolSizes are authoritative; when idle we use the debounced
  // pre-solve `estimatePools` so the warning shows BEFORE clicking SOLVE.
  // 0 if any slot is empty (the emptyReason banner covers that case).
  const cartesianEstimate = useMemo(() => {
    const ps = solving ? livePoolSizes : (estimatePools ?? livePoolSizes);
    if (!ps) return 0;
    let n = 1;
    for (const s of ["weapon", "helmet", "armor", "gloves", "boots", "accessory", "talisman"] as const) {
      n *= ps[s]?.hit ?? 0;
    }
    return n;
  }, [solving, livePoolSizes, estimatePools]);

  // "Save as local preset…" — the selected build's 7 pieces (the EE left out),
  // in the in-game preset order, with the Builder's hero as the reference. Kept
  // in GS only (Presets tab); nothing to hold in memory here, the tab reads the
  // list on mount.
  const saveLocalPreset = (name: string): string | null => {
    if (!selectedBuild || !selectedUid) return null;
    return addLocalPreset({ name, itemUids: wireUidsFromBuild(selectedBuild.pieceUids), heroUid: selectedUid })?.name ?? null;
  };

  // Saved-builds handlers — `selectedUid` gates everything; the UI hides /
  // disables the controls when no hero is picked so we don't have to thread
  // null-checks past these helpers' callers.
  // Save build AND its filter preset in one action — a build is only meaningful
  // alongside the filters that produced it, so the two are persisted together
  // under the same name (no separate "save preset" step).
  const saveCurrentBuild = () => {
    if (!selectedBuild || !selectedUid) return;
    const placeholder = `Build ${(savedBuildsMap[selectedUid]?.length ?? 0) + 1}`;
    setNamePrompt({
      title: "Save build + filter set",
      placeholder,
      onConfirm: (name) => {
        const finalName = name.trim() || placeholder;
        const createdAt = Date.now();
        const buildEntry: SavedBuild = {
          id: crypto.randomUUID(),
          name: finalName,
          heroUid: selectedUid,
          mode: lastSolveMode,
          build: selectedBuild,
          reforge: resultsReforge,
          createdAt,
        };
        const nextBuilds = addSavedBuild(savedBuildsMap, buildEntry);
        setSavedBuildsMap(nextBuilds);
        persistSavedBuilds(nextBuilds);
        // Filter preset snapshot (same name). `excludedHeroes` is copied into a
        // fresh Set; a shallow copy is enough because the reducer never mutates
        // its Sets in place (it always builds a new one).
        const presetEntry: FilterPreset = {
          id: crypto.randomUUID(),
          name: finalName,
          heroUid: selectedUid,
          filters: { ...filters, excludedHeroes: new Set(filters.excludedHeroes) },
          createdAt,
        };
        const nextPresets = addFilterPreset(filterPresetsMap, presetEntry);
        setFilterPresetsMap(nextPresets);
        persistFilterPresets(nextPresets);
      },
    });
  };
  const removeBuildById = (id: string) => {
    if (!selectedUid) return;
    const next = removeSavedBuild(savedBuildsMap, selectedUid, id);
    setSavedBuildsMap(next);
    persistSavedBuilds(next);
  };
  const restoreBuild = (b: SavedBuild) => {
    // Push the saved build to the results table (visual confirmation) AND
    // select it so the BottomGearBand renders its 8 pieces. Replaces the
    // last solve's results — user can re-solve to get them back.
    // A solve still running is cancelled first: its `onResult` (flushed by
    // the cancel, or later) would otherwise replace the restored build with its
    // own results, selection and reforge context. The cancel's flush lands in
    // this same batch, before the sets below, so they win.
    orchestratorRef.current?.cancel();
    // Clear any stale solve error so the red banner from a previous failed
    // solve doesn't linger over a freshly restored build.
    setSolveError(null);
    setSolveResults([b.build]);
    setDisplayFilter(null); // a single restored build is never client-filtered
    // Restore the build's reforge context so the bottom band projects the
    // same substats it was solved with (pre-field / legacy builds migrated).
    setResultsReforge(migrateReforge(b.reforge));
    setSelectedBuild(b.build);
    setLastSolveMode(b.mode);
  };

  // Filter-preset handlers. Presets are created alongside builds (see
  // `saveCurrentBuild`); these handle loading and removal.
  const loadPreset = (p: FilterPreset) => {
    dispatch({ type: "loadPreset", filters: { ...p.filters, excludedHeroes: new Set(p.filters.excludedHeroes) } });
  };
  const removePresetById = (id: string) => {
    if (!selectedUid) return;
    const next = removeFilterPreset(filterPresetsMap, selectedUid, id);
    setFilterPresetsMap(next);
    persistFilterPresets(next);
  };

  const savedBuildsForHero = selectedUid ? savedBuildsMap[selectedUid] ?? [] : [];
  const presetsForHero = selectedUid ? filterPresetsMap[selectedUid] ?? [] : [];

  // "Load reco" — fetch this hero's outerpedia build reco and overlay it on
  // the current filters (mergePreset). Multiple named builds → a small picker.
  const [recoBusy, setRecoBusy] = useState(false);
  const [recoStatus, setRecoStatus] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  // The rule of the preset « Optimize preset → » opened, for the line above
  // the results; null for its kept filters or the hero alone.
  const [presetNote, setPresetNote] = useState<RuleNote | null>(null);
  const [recoPicker, setRecoPicker] = useState<StructuredCharacterReco | null>(null);
  // Stable — the picker's Escape listener is keyed on `onClose`.
  const closeRecoPicker = useCallback(() => setRecoPicker(null), []);
  // Adopt a preselect from the parent (Builds → Optimize) whenever it arrives,
  // then let the parent clear it. Keyed on `initialHeroUid` (not mount-only) so
  // it works on later clicks too — the Builder now stays mounted across tabs,
  // so a fresh Optimize is a prop change rather than a remount.
  // "Optimize preset →" (`initialPatch`): the filters kept for that preset, or
  // its patch over the hero's own (bands and options kept) — a patch starts
  // the preset anew, whatever was kept. Loaded here when the preset is already
  // the one open, else by the source-change effect, which waits for that
  // preset's source (`pendingPatchRef`) and so never takes another's.
  const pendingPatchRef = useRef<(BuilderPatch & { uid: string; key: string }) | null>(null);
  const loadPresetStart = (uid: string, key: string, patch: BuilderPatch["patch"]) => {
    const kept = presetFiltersRef.current?.[key];
    const own = () => startFiltersFor(uid, heroFiltersRef.current, savedBuildsRef.current, defaultsRef.current);
    const start = patch ? solverFiltersReducer(own(), { type: "mergePreset", patch }) : kept ? cloneFilters(kept) : own();
    // Written from the first change or solve on; at once when it replaces a kept set.
    loadedFiltersRef.current = patch && kept ? null : start;
    dispatch({ type: "loadPreset", filters: start });
  };
  useEffect(() => {
    if (initialHeroUid) {
      const pending = initialPatch ? { uid: initialHeroUid, key: presetFiltersKey(initialPatch.preset, initialHeroUid), ...initialPatch } : null;
      setTargetPreset(pending ? { uid: initialHeroUid, num: presetId(pending.preset), key: pending.key } : null);
      pendingPatchRef.current = pending;
      // Same hero: the hero-change effect below won't say where they come from.
      if (selectedUidRef.current === initialHeroUid) {
        setPresetNote(pending?.note ?? null);
        setRecoStatus(null);
        setRecoPicker(null);
      }
      // Already on that preset: its live filters stay, unless started over.
      if (pending && prevSourceRef.current === presetSource(pending.key)) {
        if (pending.patch) loadPresetStart(initialHeroUid, pending.key, pending.patch);
        pendingPatchRef.current = null;
      }
      setSelectedUid(initialHeroUid);
      onInitialHeroConsumed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialHeroUid]);
  // Clear stale reco feedback when the hero changes — or say where the filters
  // of a pending "Optimize preset →" come from (merged by the effect below).
  // Skipped while the hero is unchanged (mount, StrictMode's re-run), which
  // would wipe a patch's note merged on mount.
  const recoHeroRef = useRef(selectedUid);
  useEffect(() => {
    if (recoHeroRef.current === selectedUid) return;
    recoHeroRef.current = selectedUid;
    const pending = pendingPatchRef.current;
    setPresetNote(pending && pending.uid === selectedUid ? pending.note : null);
    setRecoStatus(null);
    setRecoPicker(null);
    setTargetPreset((t) => (t && t.uid === selectedUid ? t : null));
  }, [selectedUid]);
  // Names of the in-game presets, for the target's status line and the
  // result cards' "from preset ‹name›".
  const presetNames = useMemo(() => new Map((inventory?.presets ?? []).map((p) => [presetId(p), p.name || `#${p.num}`])), [inventory]);
  // The one line above the results (sevih 18/12): what is optimized, the
  // rule in a few words, the detail in its (?). A team member's is the team
  // banner's.
  const headline = useMemo(() => {
    if (!selected || teamActive) return null;
    if (targetPresetNum != null) {
      const preset = inventory?.presets?.find((p) => presetId(p) === targetPresetNum);
      const note = presetNote ?? PRESET_KEPT_NOTE;
      return {
        head: presetHead(preset?.name ? `#${presetIdNum(targetPresetNum)} ${preset.name}` : `#${presetIdNum(targetPresetNum)}`, presetHolds?.rank[String(targetPresetNum)]),
        rule: note.rule,
        details: [...note.details, PRESET_RANK_DETAIL],
      };
    }
    const note = heroRuleNote(filters.options.equippedScope ?? "lower", filters.setPlans.map((p) => setPlanLabel(p, game?.sets)));
    return { head: `Optimizing ${displayNameOf(selected, effectiveCharacter(selected, game?.characters).def)}`, ...note };
  }, [selected, teamActive, targetPresetNum, inventory, presetNote, presetHolds, filters.options.equippedScope, filters.setPlans, game]);
  const presetsOf = useCallback(
    (uid: string) => presetHoldersOf(presetHolds, uid, targetPresetNum).map((n) => presetNames.get(n) ?? `#${presetIdNum(n)}`),
    [presetHolds, targetPresetNum, presetNames],
  );

  // Every change of the open hero's filters is written to App's per-hero map
  // (persisted there), so Presets reads it live and a relaunch keeps it — or,
  // on a preset or in team context, to that preset's or member's filters only.
  // Declared BEFORE the hero-change effect: on the commit that switches heroes
  // (or enters / leaves a team context) `prevSourceRef` still names the
  // outgoing source, so the outgoing filters are never written under the
  // incoming one. A set just loaded (kept, or the defaults with `priorityOf`)
  // is written at its first change only, so a hero merely opened keeps reading
  // their saved build's priority in Presets.
  useEffect(() => {
    if (!selectedUid || prevSourceRef.current !== sourceKey || filters === loadedFiltersRef.current) return;
    const member = loadedTeamRef.current;
    if (member) onTeamFiltersChange?.(member.teamId, member.heroUid, filters);
    else if (presetKey) onPresetFiltersChange?.((m) => withHeroFilters(m, presetKey, filters));
    else onHeroFiltersChange((m) => withHeroFilters(m, selectedUid, filters));
  }, [filters, selectedUid, sourceKey, presetKey, onHeroFiltersChange, onPresetFiltersChange, onTeamFiltersChange]);
  // A preset solved as it opened is tuned too: Presets then scores it with the
  // priority it was solved with.
  useEffect(() => {
    if (solving && presetKey && prevSourceRef.current === sourceKey) onPresetFiltersChange?.((m) => withHeroFilters(m, presetKey, filtersRef.current));
  }, [solving, presetKey, sourceKey, onPresetFiltersChange]);

  // Switching heroes: RESULTS are a clean slate (per-hero, stale otherwise), but
  // FILTERS are remembered per hero (kept by App, written at every change) —
  // restore the incoming hero's set (else the defaults with their
  // `priorityOf`), so returning to a hero brings back "what did I set here
  // again?". Cancel any in-flight solve first so its async `onResult` can't
  // repopulate the table for the wrong hero. No-op while the hero is unchanged
  // — the initial mount and StrictMode's re-run (the reducer already holds the
  // initial hero's set).
  // Entering or leaving a preset or a team context is a source change too: its
  // filters come in (or the hero's own come back) and the results, solved
  // under the other piece rule, are dropped. Switching heroes away from the
  // member leaves the context (`onLeaveTeam`).
  useEffect(() => {
    if (prevSourceRef.current === sourceKey) return;
    orchestratorRef.current?.cancel();
    const leftMember = loadedTeamRef.current;
    if (presetKey && selectedUid) {
      const pending = pendingPatchRef.current;
      loadPresetStart(selectedUid, presetKey, pending?.key === presetKey ? pending.patch : null);
      pendingPatchRef.current = null;
    } else {
      const start = teamActive
        ? cloneFilters(teamActive.filters)
        : startFiltersFor(selectedUid, heroFiltersRef.current, savedBuildsRef.current, defaultsRef.current);
      loadedFiltersRef.current = start;
      dispatch({ type: "loadPreset", filters: start });
    }
    loadedTeamRef.current = teamActive ? { teamId: teamActive.teamId, heroUid: teamActive.heroUid } : null;
    prevSourceRef.current = sourceKey;
    if (leftMember && !teamActive && team && team.teamId === leftMember.teamId && team.heroUid === leftMember.heroUid) onLeaveTeam?.();
    setSolving(false);
    setSolveResults([]);
    setSelectedBuild(null);
    setDisplayFilter(null);
    setSolveError(null);
    setEmptyCause(null);
    setLastSolveMs(null);
    setLastDebugInfo(null);
    setResultsReforge({ reforgeMode: "disable", priority: {} });
    resetSolveProgress();
    setLastSolveMode("score");
    // The session's setters and `orchestratorRef` are stable (useState / useRef
    // inside `useSolverSession`) — the lint can't see it through the hook.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey, resetSolveProgress]);

  // What the next reco applies: all of it (Library's Load reco), or its Chaos
  // part alone (the Chaos panel's) — kept until a build is picked.
  const recoScopeRef = useRef<"all" | "chaos">("all");
  const applyRecoBuild = (name: string, build: StructuredRecoBuild) => {
    // Resolve each recommended item to its unique effect key (setId) via the
    // loaded game data — the reco only carries effectIcon, which isn't unique.
    // A talisman widens to its whole family (4★/5★/6★ share a name, not a setId).
    const resolveEffectKey = (itemId: number | null) =>
      itemId != null && game ? game.equipment[String(itemId)]?.setId ?? null : null;
    const { patch, warnings } = translateRecoBuild(build, resolveEffectKey, game ? talismanFamilyKeys(game.equipment) : undefined, knownModuleEffects(game));
    setRecoPicker(null);
    if (recoScopeRef.current === "chaos") {
      dispatch({ type: "setChaos", chaos: patch.chaos });
      setRecoStatus(patch.chaos
        ? { tone: "ok", text: `Applied the Chaos picks of "${name}".` }
        : { tone: "warn", text: `"${name}" has no Chaos pick — the Chaos panel is now empty.` });
      return;
    }
    dispatch({ type: "mergePreset", patch });
    // No member of a preferred family owned leaves the pool open — say so.
    const preferredTalismans = Object.keys(patch.talismanEffectPicks);
    const talismanNote = preferredTalismans.length > 0 && game && inventory
      && !inventory.gear.some((g) => g.slot === "ooparts" && preferredTalismans.includes(game.equipment[String(g.itemId)]?.setId ?? ""))
      ? " None of the recommended talismans is owned — any talisman will be used."
      : "";
    setRecoStatus(
      warnings.length > 0
        ? { tone: "warn", text: `Applied "${name}" — ${warnings.length} note${warnings.length === 1 ? "" : "s"}: ${warnings[0]}${talismanNote}` }
        : { tone: "ok", text: `Applied "${name}".${talismanNote}` },
    );
  };

  const getPreset = async (scope: "all" | "chaos" = "all") => {
    if (!selected) return;
    recoScopeRef.current = scope;
    setRecoBusy(true);
    setRecoStatus(null);
    setRecoPicker(null);
    const r = await fetchRecoForHero(selected.uid, selected.charId, () => selectedUidRef.current);
    setRecoBusy(false);
    // Hero switched mid-fetch: this reco belongs to the previous hero — never
    // merge it into the new one's filters (the switch already cleared reco UI).
    if (r === null) return;
    if (r.status === "none") { setRecoStatus({ tone: "warn", text: "No build reco for this hero yet." }); return; }
    if (r.status === "error") { setRecoStatus({ tone: "error", text: `Reco fetch failed: ${r.message}` }); return; }
    const names = Object.keys(r.reco.builds);
    const only = names[0];
    if (names.length === 1 && only) { applyRecoBuild(only, r.reco.builds[only]!); return; }
    setRecoPicker(r.reco); // multiple builds → let the user pick which one
  };

  // SOLVE. In Score mode without a priority it takes the weights of the hero's
  // reco (first build, nothing else of it) as their priority — through the
  // filters, so it is kept for the hero and read by Presets — and solves with
  // them; without reco weights it solves by Combat Power this once (the mode
  // stays) and says so. `recoPriorityFrom` remembers the weights it set, for
  // the banner's "Priority from outerpedia reco" until they're edited;
  // `noRecoHeroes` the heroes whose reco has no weights (not fetched again).
  const [recoLoading, setRecoLoading] = useState(false);
  const [recoPriorityFrom, setRecoPriorityFrom] = useState<Record<string, Priority>>({});
  const [noRecoHeroes, setNoRecoHeroes] = useState<ReadonlySet<string>>(() => new Set());
  const solve = async (mode: SolveMode) => {
    const noCrit = heroCannotCrit(game, inventory?.characters, selected?.uid);
    if (!selected || mode === "cp" || hasScorePriority(filters.priority, noCrit)) { startSolve(mode); return; }
    let recoPriority: Priority | null = null;
    if (!noRecoHeroes.has(selected.uid)) {
      setRecoLoading(true);
      const r = await fetchRecoForHero(selected.uid, selected.charId, () => selectedUidRef.current);
      setRecoLoading(false);
      // Hero switched mid-fetch: neither solve nor touch the new hero's filters.
      if (r === null) return;
      // A hero that can't crit gets nothing from reco weights on crit alone.
      recoPriority = scoreRecoPriority(r.status === "ok" ? recoPriorityOf(r.reco) : null, noCrit);
      // No reco, or one without weights: known for the session. A failed
      // fetch is tried again at the next SOLVE.
      if (r.status !== "error" && !recoPriority) setNoRecoHeroes((s) => new Set(s).add(selected.uid));
    }
    const decision = solveDecision({ mode, hasPriority: hasScorePriority(filtersRef.current.priority, noCrit), recoPriority });
    if (decision === "score-with-reco" && recoPriority) {
      const weights = recoPriority;
      setRecoPriorityFrom((m) => ({ ...m, [selected.uid]: weights }));
      pendingSolveRef.current = "score";
      for (const [stat, value] of Object.entries(weights)) dispatch({ type: "setPriority", stat, value });
      return;
    }
    // After the await: the latest render's `startSolve`, not the click's.
    if (decision === "cp-fallback") {
      const meta = game?.characters[String(selected.charId)] ?? null;
      onNotify?.(`No priority and no reco for ${displayNameOf(selected, meta ? { nickname: meta.nickname ?? null } : null)} — solved by Combat Power`);
      startSolveRef.current("cp");
      return;
    }
    startSolveRef.current(decision === "cp" ? "cp" : "score");
  };
  const solveByCp = () => { setSolveMode("cp"); startSolve("cp"); };
  // The banner under the hero row: no weight (SOLVE will take the reco's, or
  // go by CP when the hero has none), or the reco's weights SOLVE set.
  const fromReco = selectedUid ? recoPriorityFrom[selectedUid] : undefined;
  const priorityBanner: PriorityBannerState | null = !selectedUid ? null
    : !hasScorePriority(filters.priority, heroCannotCrit(game, inventory?.characters, selectedUid)) ? (noRecoHeroes.has(selectedUid) ? "no-reco" : "none")
      : fromReco && samePriority(fromReco, filters.priority) ? "from-reco" : null;

  /** Compose the picked hero's full stats (gear included) via the shared
   *  composeBuild helpers, on the hero's effective character (the Core Fusion
   *  variant when fused). Same pipeline the Builds tab uses — so a hero's
   *  Current column here matches their card there. */
  const composition = useMemo<SelectedComposition | null>(() => {
    if (!inventory || !game || !selected) return null;
    const meta = effectiveCharacter(selected, game.characters).def;
    if (!meta?.ingredients || !game.codexCurve) return null;
    const level = expToLevel(game.expCharacter, selected.exp);
    const lbKey = meta.star != null && selected.levelMaxStep > 0 ? `${meta.star}|${selected.levelMaxStep}` : null;
    const levelMaxModifier = lbKey ? (game.charLevelMax[lbKey]?.statModifierAfter100 ?? 0) : 0;
    const composed = composeCharStats(meta.ingredients, game.codexCurve, {
      transStar: selected.stars,
      fusionLevel: selected.fusionLevel,
      level,
      levelMaxModifier,
      levelMaxStep: selected.levelMaxStep,
      evoUnlockLevel: gameRulesOf(game).evoUnlockLevel,
      userGeasLevels,
      personalGift: personalGiftOf(game, selected),
      userSkillLevels: { first: selected.skills.first, second: selected.skills.second, ultimate: selected.skills.ultimate },
      ...(userCodexLevel != null ? { codexLevel: userCodexLevel } : {}),
    });
    const choice = targetInForce(filters.target, teamActive?.target);
    const fight = heroFightOf(game, selected, meta, userGeasLevels);
    const profile = { ...ratedDef(meta, choice), ...fight };
    const target = resolveTarget(game, choice, profile, teamActive?.passives?.roster ?? null);
    const scaling = inFight(composed.scaling, target);
    const equippedPieces = inventory.gear.filter((g) => g.equippedBy === selected.uid).map((g) => withTargetCounted(g, target));
    // The CP reads the hero's own sheet; in team context the Current column
    // counts the other members' Talisman mains, as the results do.
    const own = computeFinalStats(composed.noGearStats, scaling, equippedPieces, game);
    const current = teamBuffs.length > 0
      ? computeFinalStatsInTeam(composed.noGearStats, scaling, equippedPieces, game, teamBuffs)
      : own;
    // Current-loadout Battle Power — same CalcBattlePower the Builds tab computes,
    // so ΔCP in the gear-band header reads against a faithful baseline. Needs the
    // TransStar UI metadata (showUIStar/starPlus) + equipped EE/Talisman.
    const transRow = meta.ingredients.transcendByStar?.[String(selected.stars)] ?? null;
    const ee = equippedPieces.find((p) => p.slot === "exclusive") ?? null;
    const ooparts = equippedPieces.find((p) => p.slot === "ooparts") ?? null;
    const currentCp = transRow
      ? calcBattlePower({
          stats: own,
          showUIStar: transRow.showUIStar ?? 0,
          starPlus: transRow.starPlus ?? 0,
          skills: selected.skills,
          ee,
          ooparts,
          fused: selected.fusionCharId !== 0,
        })
      : null;
    const sumFlat = (s: { baseValue: number; evoValue: number; awakValue: number }) => s.baseValue + s.evoValue + s.awakValue;
    const baseFlat = { atk: sumFlat(composed.scaling.atk), def: sumFlat(composed.scaling.def), hp: sumFlat(composed.scaling.hp) };
    const dmgStat = meta.dmgStat ?? "atk";
    const { dmgSec, launchBuffs, dmgSkill } = heroKitOf(meta, selected, ee, choice);
    // The Astral Prisms in force against the target amplify like the hero's own rates.
    const prisms = (k: string) => (target?.twice?.[k as "vsAtkPct"] ?? 0) + (target?.bonus?.[k as "vsAtkPct"] ?? 0) + equippedPieces.reduce((n, p) => n + p.main.reduce((m, l) => m + ((l.stat as string) === k ? l.value : 0), 0), 0);
    const amp = (k: "atk" | "def" | "hp") => 1 + ((composed.scaling[k]?.buffPct ?? 0) + prisms(`vs${k[0]!.toUpperCase()}${k.slice(1)}Pct`)) / 100;
    const dmgAmp = { atk: amp("atk"), def: amp("def"), hp: amp("hp") };
    return { current, currentCp, baseFlat, dmgStat, dmgSec, launchBuffs, dmgAmp, noCrit: meta.noCrit ?? false, dmgSkill, sheet: { baseline: composed.noGearStats, scaling: composed.scaling }, target, profile, kitAgainst: (c) => heroKitOf(meta, selected, ee, c), fight };
  }, [inventory, game, selected, userGeasLevels, userCodexLevel, teamBuffs, filters.target, teamActive]);

  /** The Compare panel's two sides: the pinned build, and the selected one or
   *  the current loadout — as captured (no reforge projection), its ratings
   *  and score computed the engine's way (`computeCheapRatings` with the
   *  hero's damage profile, `computeScore` in the solve's priority). */
  const compareSides = useMemo<{ pinned: ComparePanelSide; other: ComparePanelSide; vsLoadout: boolean; canPickSelected: boolean } | null>(() => {
    if (!pinnedBuild || !selectedUid) return null;
    const swapsOf = (b: SolveBuild) => diffBuildVsLoadout(b.pieceUids, selectedUid, pieceByUid).filter((d) => d.changed).length;
    const rankOf = (b: SolveBuild) => solveResults.indexOf(b) + 1;
    const canPickSelected = selectedBuild != null && selectedBuild !== pinnedBuild;
    const vsLoadout = compareVsLoadout || selectedBuild == null;
    let other: ComparePanelSide;
    if (vsLoadout) {
      if (!composition) return null;
      const c = composition;
      // Against the boss of the solve, not of a later edit of the filters.
      const kit = c.kitAgainst(resultsReforge.target);
      const profile = { ...kit.def, ...c.fight };
      const target = game ? resolveTarget(game, resultsReforge.target, profile, teamActive?.passives?.roster ?? null) : null;
      const worn = (inventory?.gear ?? []).filter((g) => g.equippedBy === selectedUid).map((g) => withTargetCounted(g, target));
      const current = computeFinalStatsInTeam(c.sheet.baseline, inFight(c.sheet.scaling, target), worn, game, teamBuffs);
      const side: CompareSide = {
        pieceUids: loadoutUidsOf(selectedUid, pieceByUid),
        finalStats: current,
        ratings: computeCheapRatings(current, c.dmgStat, kit.dmgSec, c.noCrit, kit.dmgSkill.factor, kit.dmgSkill.turn.factor, target, launchOf(kit.launchBuffs, profile, target)),
        score: computeScore(current, resultsReforge.priority),
        cp: c.currentCp,
      };
      other = { title: "Current loadout", side, swaps: 0 };
    } else {
      other = { title: `Selected #${rankOf(selectedBuild!)}`, side: selectedBuild!, swaps: swapsOf(selectedBuild!) };
    }
    return { pinned: { title: `Pinned #${rankOf(pinnedBuild)}`, side: pinnedBuild, swaps: swapsOf(pinnedBuild) }, other, vsLoadout, canPickSelected };
  }, [pinnedBuild, selectedBuild, selectedUid, pieceByUid, solveResults, compareVsLoadout, composition, resultsReforge.priority, resultsReforge.target, inventory, game, teamActive, teamBuffs]);

  /** Battle-Power swing of the selected build vs the hero's current loadout —
   *  the headline number for "is this swap worth it?". Null until both a build
   *  is selected and the current-loadout CP composed. The build side is in the
   *  results' reforge mode, the loadout side as captured — the label says so
   *  (`deltaCpLabel`). */
  const deltaCp = selectedBuild?.cp != null && composition?.currentCp != null
    ? selectedBuild.cp - composition.currentCp
    : null;
  const deltaCpText = deltaCp != null
    ? deltaCpLabel(
        deltaCp,
        resultsReforge.reforgeMode,
        REFORGE_MODES.find((m) => m.value === resultsReforge.reforgeMode)?.label ?? resultsReforge.reforgeMode,
      )
    : null;

  // Queue the selected build's per-slot diff (changed slots only) plus the gems
  // to socket on its Talisman / EE onto the cross-hero worklist — `buildDiff`,
  // the same "changed" rule as Equip and `upg`. No-op when nothing changes.
  const worklistChanges = useMemo(
    () => (selectedBuild ? worklistChangesFor(buildDiff, selectedBuild.gemAllocation, game, takeOffs) : []),
    [selectedBuild, buildDiff, game, takeOffs],
  );
  const worklistReplaces = selectedUid != null && (worklistHeroUids?.has(selectedUid) ?? false);
  const addToWorklist = () => {
    if (!selectedBuild || !selectedUid || !selected || !onAddToWorklist) return;
    if (worklistChanges.length === 0) return;
    const meta = game?.characters[String(selected.charId)] ?? null;
    onAddToWorklist({
      id: crypto.randomUUID(),
      heroUid: selectedUid,
      heroName: displayNameOf(selected, meta ? { nickname: meta.nickname ?? null } : null),
      // Portrait id — the fused variant's, like the Builds card.
      charId: effectiveCharacter(selected, game?.characters).charId,
      mode: lastSolveMode,
      cp: selectedBuild.cp ?? null,
      upg: equipPlan.moving,
      changes: worklistChanges,
      createdAt: Date.now(),
    });
    setWorklistAdded(worklistReplaces ? "replaced" : "added");
  };
  // Team context: retain a result as the member's build — its pieces (the EE
  // included when it carries one), gems, solve mode and CP — and go back to
  // the Teams tab.
  const retainForTeam = useCallback((b: SolveBuild | null) => {
    if (!b || !teamActive || !onUseForTeam) return;
    onUseForTeam(teamActive.teamId, teamActive.heroUid, teamBuildOf(b, lastSolveMode, Date.now()));
  }, [teamActive, onUseForTeam, lastSolveMode]);
  const retainRowForTeam = useCallback((i: number) => retainForTeam(displayedResults[i] ?? null), [retainForTeam, displayedResults]);
  // "Added ✓" reverts after 1.5 s — the timer is cleared on unmount.
  useEffect(() => {
    if (!worklistAdded) return;
    const t = window.setTimeout(() => setWorklistAdded(null), 1500);
    return () => window.clearTimeout(t);
  }, [worklistAdded]);

  /** Selected hero's class (Striker / Mage / …). Null when no hero is picked
   *  yet — the weapon / accessory effect palettes fall back to "all classes"
   *  in that case so the user can scan what's possible. */
  const heroClass = useMemo<string | null>(() => {
    if (!selected || !game) return null;
    return effectiveCharacter(selected, game.characters).def?.cls ?? null;
  }, [selected, game]);

  /** Catalogs are inventory-driven: only show options the user has at least
   *  one matching piece for. Otherwise the chip is just clutter for the
   *  optimizer — picking a set / effect with 0 owned matches blocks every
   *  result. */
  const armorSetCatalog = useMemo(() => armorSetCatalogFromInventory(inventory, game), [inventory, game]);
  const chaosOwned = useMemo(() => chaosBestRanks(inventory?.gear), [inventory]);
  /** The same among the pieces the solve may take, by the solve's own rule. */
  const chaosAvailable = useMemo(() => {
    if (!inventory || !selectedUid) return chaosOwned;
    const { filters: f, ...rules } = solveScope;
    return chaosBestRanks(availableChaos(inventory.gear, {
      ...rules, heroUid: selectedUid, heroClass, equippedScope: f.options.equippedScope, excludedHeroes: f.excludedHeroes,
    }));
  }, [inventory, selectedUid, heroClass, solveScope, chaosOwned]);
  const passiveCatalog = useMemo(() => passiveCatalogFromInventory(inventory, game), [inventory, game]);
  /** Unique gear panel: per slot, the main stats and every unique piece of
   *  the hero's class; a picked piece of another class stays listed. */
  const uniqueGear = useMemo(
    () => uniqueGearCatalog(inventory, game, heroClass, { weapon: filters.weaponEffectPicks, accessory: filters.accessoryEffectPicks, talisman: filters.talismanEffectPicks }),
    [inventory, game, heroClass, filters.weaponEffectPicks, filters.accessoryEffectPicks, filters.talismanEffectPicks],
  );
  // Team context: the Talisman main stats the members before took (banner).
  const teamTalismanNotice = useMemo(() => teamActive ? talismanMainsNotice(teamActive.talismanMains, (uid) => {
    const c = inventory?.characters.find((x) => x.uid === uid);
    return c ? displayNameOf(c, effectiveCharacter(c, game?.characters).def) : uid;
  }, statLabelFor) : null, [teamActive, inventory, game]);
  // …the other members' Talisman mains its stats count, the team passives they
  // count, and the members whose passives are left out (banner).
  const hasTarget = composition?.target != null;
  const { teamBuffsNotice, passivesNotice, passivesLeftOut } = useMemo(() => {
    const nameOf = (uid: string) => {
      const c = inventory?.characters.find((x) => x.uid === uid);
      return c ? displayNameOf(c, effectiveCharacter(c, game?.characters).def) : uid;
    };
    return {
      teamBuffsNotice: teamActive ? talismanBuffsNotice(teamActive.talismanBuffs, nameOf, statLabelFor) : null,
      passivesNotice: teamActive?.passives ? teamPassivesNotice(teamActive.passives, nameOf, statLabelFor, hasTarget) : null,
      passivesLeftOut: [...new Set([
        ...(teamActive?.passives?.uncounted ?? []),
        ...(hasTarget ? [] : teamActive?.passives?.buffs.filter((b) => b.boss).map((b) => b.heroUid) ?? []),
      ])].map(nameOf),
    };
  }, [teamActive, inventory, game, hasTarget]);

  if (!inventory) {
    return <Empty title="No capture yet" subtitle="Install the capture plugin (Settings, top right) and play OUTERPLANE to the lobby: your roster imports by itself, then pick a hero here." />;
  }
  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-hidden p-2 pb-9">
      {teamActive && (
        <div className="flex shrink-0 items-center gap-3 rounded-lg border border-violet-400/35 bg-violet-500/10 px-3 py-1.5 text-[11.5px] text-violet-100">
          <span className="flex items-center gap-1.5" data-team-headline="">
            <span>
              <span className="font-semibold">Team {teamActive.teamName}</span>
              {` · member ${teamActive.position} of ${teamActive.size}: `}{selected ? displayNameOf(selected, effectiveCharacter(selected, game?.characters).def) : teamActive.heroUid}
            </span>
            <span className="text-violet-200/70">— team rules</span>
            <RuleHelp
              title="team rules"
              details={[
                "Filters kept for this team only.",
                "Pieces: any (All), but the never-use ones and the builds of the members placed before.",
                ...(teamTalismanNotice ? [`${teamTalismanNotice}: a Talisman's main stat applies to the whole team and doesn't stack, so this member's Talisman pool leaves out the ones the members before bring.`] : []),
                ...(teamBuffsNotice ? [`${teamBuffsNotice}: counted in this member's stats, bounds and Score, not in CP (a Talisman main applies to the whole team and doesn't stack: the strongest of each).`] : []),
                ...(passivesNotice ? [`${passivesNotice}: what the members' transcendence, skills and EE give the whole team. They stack, and are counted in this member's stats, bounds and Score, not in CP.`] : []),
                ...(passivesLeftOut.length > 0 ? [`Team passives left out, because they need a condition${hasTarget ? "" : " or a target (Target, in the toolbar)"}: ${passivesLeftOut.join(", ")}.`] : []),
              ]}
            />
          </span>
          <button
            type="button"
            onClick={onBackToTeams}
            className="ml-auto inline-flex h-6 items-center rounded-md border border-violet-300/35 bg-violet-500/15 px-2 text-[11px] text-violet-50 hover:bg-violet-500/25"
          >← Back to Teams</button>
        </div>
      )}
      <BuilderToolbar
        heroes={pickerHeroes}
        game={game}
        heroClass={heroClass}
        selectedUid={selectedUid}
        onSelect={setSelectedUid}
        armorSets={armorSetCatalog}
        uniqueGear={uniqueGear}
        passiveCatalog={passiveCatalog}
        filters={filters}
        dispatch={dispatch}
        defaultReforgeMode={defaultReforgeMode}
        defaultRerollPotential={defaultRerollPotential}
        solving={solving}
        canSolve={selectedUid != null}
        solveMode={solveMode}
        setSolveMode={setSolveMode}
        onSolve={(mode) => void solve(mode)}
        onCancelSolve={cancelSolve}
        recoLoading={recoLoading}
        priorityBanner={priorityBanner}
        onLoadReco={() => void getPreset()}
        onLoadChaosReco={() => void getPreset("chaos")}
        chaosAvailable={chaosAvailable}
        chaosOwned={chaosOwned}
        onUseCp={solveByCp}
        canFilter={solveResults.length > 0 && hasAnyBand}
        filterActive={displayFilter != null}
        statsFromTeam={statsFromTeam}
        teamTarget={teamActive?.target}
        teamMembers={teamActive?.passives?.roster ?? null}
        targetHero={composition?.profile}
        targetKit={composition?.launchBuffs}
        targetGear={targetGear}
        onFilter={applyClientFilter}
        onClearFilter={() => setDisplayFilter(null)}
        dmgSkill={composition?.dmgSkill ?? null}
        scopeLock={teamActive ? TEAM_SCOPE_LOCK : null}
      />
      {/* Load reco runs from the priority banner and the Chaos panel too: with
       *  the Library folded or the column hidden, its result shows here
       *  rather than nowhere — the panel stays as sevih left it (R-154). */}
      {headline && (
        <div className="flex shrink-0 items-center gap-1.5 px-1 text-[11.5px] text-white/80" data-optimizer-headline="">
          <span className="font-semibold text-white">{headline.head}</span>
          <span className="text-white/60">— {headline.rule}</span>
          <RuleHelp title={headline.rule} details={headline.details} />
        </div>
      )}
      {(sideHidden || sideFolds.library === true) && recoStatus && (
        <div className="shrink-0 rounded-lg border border-white/8 bg-bg-elev-2 px-3 py-1.5" data-reco-status-out="">
          <RecoStatusLines recoStatus={recoStatus} />
        </div>
      )}
      {cartesianEstimate > CARTESIAN_WARN && (
        <div className="flex shrink-0 items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-[11px] leading-snug text-amber-200">
          <span aria-hidden className="mt-px">⚠</span>
          <span>
            ~{formatCombos(cartesianEstimate)} combinations to search — this can take minutes.
            Lower <b>Top %</b>, set a substat <b>priority</b>, or require a <b>set</b> to cut it down.
          </span>
        </div>
      )}
      {regraded && !solving && (
        <div
          role="status"
          data-testid="results-regraded"
          className="flex shrink-0 items-center gap-2 px-0.5 text-[11px] leading-snug text-amber-200/90"
          title="Your gear changed in game. The rows are the same builds, scored again on your pieces as they are now and sorted again; a build that lost a piece is gone. A new solve can find builds the old one never saw."
        >
          <span>
            Gear changed in game: rows re-scored on your current pieces
            {regraded.dropped > 0 ? ` (${regraded.dropped} gone)` : ""}.
          </span>
          <button
            type="button"
            className="rounded border border-amber-300/40 px-1.5 py-px text-amber-100 hover:bg-amber-300/10"
            onClick={() => void solve(lastSolveMode)}
          >
            Solve again for new candidates
          </button>
        </div>
      )}
      <div className="flex min-h-0 flex-1 gap-2">
        {/* Left column — results table (height-capped so the gear band below
         *  stays visible) stacked over the gear band. */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          <div
            className="flex shrink-0 gap-2"
            // Fixed height at the chosen row count (capped at 15 — the table is
            // virtualized and scrolls for the rest), so it keeps its size and the
            // gear band below yields (scrolls) when space is tight, not the table.
            style={{ height: Math.min(resultRows, 15) * RESULT_ROW_H + 46 }}
          >
            <ResultsTable
              builds={displayedResults}
              selectedIdx={selectedBuildIdx}
              onSelect={selectBuildAt}
              solving={solving}
              error={solveError}
              emptyReason={emptyReason}
              setsReason={setsReason}
              solvedEmpty={solvedEmpty}
              passivesReason={passivesReason}
              brokenSetsEmpty={!emptyReason && emptyCause === "brokenSets"}
              filteredOut={solveResults.length > 0 && displayedResults.length === 0}
              statFilters={filters.statFilters}
              rows={resultRows}
              onRowsChange={setResultRows}
              pieceByUid={pieceByUid}
              heroUid={selectedUid}
              armorSets={armorSetCatalog}
              game={game}
              heatmap={heatmap}
              dmgSkill={composition?.dmgSkill ?? null}
              reforge={resultsReforge}
              onThreshold={setThresholdAndResolve}
              pinned={pinnedBuild}
              onTogglePin={togglePin}
              onUseForTeam={teamActive && onUseForTeam ? retainRowForTeam : undefined}
            />
          </div>
          {/* Gear band takes the remaining height and scrolls if the window is
              too short — so the results table above never has to shrink. */}
          <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2 px-0.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-white/55">
                  {selectedBuild ? "Selected build" : "No build selected"}
                </span>
                {selectedBuild && (
                  <span className="flex items-center gap-2 text-[10px] tabular-nums text-white/45">
                    {/* Read off the live inventory (`buildDiff`), not the solve-time
                        `upg`: after Equip the re-imported snapshot says 0. */}
                    <span>{equipPlan.moving} slot{equipPlan.moving === 1 ? "" : "s"} change</span>
                    {deltaCp != null && deltaCpText && (
                      <span
                        className={cx("font-semibold", deltaCp > 0 ? "text-emerald-300" : deltaCp < 0 ? "text-rose-300" : "text-white/50")}
                        title={deltaCpText.title ?? undefined}
                      >
                        {deltaCpText.text}
                      </span>
                    )}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {teamActive && onUseForTeam && (
                  <button
                    type="button"
                    onClick={() => retainForTeam(selectedBuild)}
                    disabled={!selectedBuild}
                    title={`Retain this build for ${teamActive.teamName} (member ${teamActive.position}) and go back to the Teams tab`}
                    className={cx(
                      "inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11.5px] font-medium transition-colors",
                      selectedBuild ? "border-violet-400/45 bg-violet-500/15 text-violet-100 hover:bg-violet-500/25" : "cursor-not-allowed border-white/6 bg-white/2 text-white/45",
                    )}
                  >Use for team</button>
                )}
                <button
                  type="button"
                  onClick={addToWorklist}
                  disabled={!selectedBuild || worklistChanges.length === 0 || !onAddToWorklist}
                  title={worklistReplaces
                    ? "Replace this hero's Worklist entry with these changes (one entry per hero)."
                    : "Queue these changes onto the Worklist tab to apply later (across heroes)."}
                  className={cx(
                    "inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11.5px] font-medium transition-colors",
                    !selectedBuild || worklistChanges.length === 0 || !onAddToWorklist
                      ? "cursor-not-allowed border-white/6 bg-white/2 text-white/45"
                      : worklistAdded
                        ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                        : "border-white/8 bg-white/3 text-white hover:bg-white/6",
                  )}
                >
                  {worklistAdded === "replaced" ? "Replaced ✓" : worklistAdded ? "Added ✓" : worklistReplaces ? "Replace in worklist" : "+ Worklist"}
                </button>
                <EquipBuildButton
                  disabled={!selectedBuild || !selectedUid || !game || equipPlan.moving === 0}
                  blockedReason={applyBlockedReason}
                  moving={equipPlan.moving}
                  steal={equipPlan.steal}
                  heroName={selected?.name ?? null}
                  onEquip={equipSelectedBuild}
                />
              </div>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
              {compareSides && (
                <ComparePanel
                  pinned={compareSides.pinned}
                  other={compareSides.other}
                  vsLoadout={compareSides.vsLoadout}
                  canPickSelected={compareSides.canPickSelected}
                  pieceByUid={pieceByUid}
                  game={game}
                  compact={compactCards}
                  onToggleVsLoadout={() => setCompareVsLoadout((v) => !v)}
                  onClose={closeCompare}
                />
              )}
              <BottomGearBand build={selectedBuild} diff={buildDiff} chaosDiff={chaosDiff} game={game} reforge={resultsReforge} sheet={composition?.sheet ?? null} charsByUid={charsByUid} pieceByUid={pieceByUid} worklistClaims={teamActive ? undefined : worklistClaims} presetsOf={presetsOf} excludedPieceUids={excludedPieceUids} onToggleExclude={onToggleExclude} compact={compactCards} />
            </div>
          </div>
        </div>
        {/* Right column — spans the FULL height (next to both the results table
         *  AND the gear band) so Current→Projected · Sub tick · Damage · Library
         *  fit without scrolling on a normal window. overflow-y-auto stays as a
         *  safety for very long saved-build lists / short screens. Each panel
         *  folds onto its title, and the column hides to a thin strip, giving
         *  its width to the results (`sidePanels.ts`). */}
        {sideHidden ? (
          <div className="flex w-7 shrink-0 flex-col items-center">
            <button
              type="button"
              onClick={() => setSideFolds((f) => toggleFold(f, SIDE_COLUMN))}
              aria-label="Show the side panels"
              title="Show the side panels (stats, effects, sub tick, damage, library, saved builds, filter sets)"
              className="flex h-full w-7 flex-col items-center gap-2 rounded-lg border border-white/8 bg-bg-elev-2 py-2 text-[10px] uppercase tracking-[0.16em] text-white/60 hover:bg-white/6 hover:text-white"
            >
              <span aria-hidden="true">‹</span>
              <span className="[writing-mode:vertical-rl]">Panels</span>
            </button>
          </div>
        ) : (
        <SidePanelsContext.Provider value={sidePanels}>
        <div className="flex w-72 shrink-0 flex-col gap-1.5 overflow-y-auto" data-side-column="">
          <div className="flex shrink-0 items-center justify-end gap-2 px-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setSideFolds((f) => foldAll(f, !allFolded(f, shownSidePanels)))}
              className="text-white/55 hover:text-white hover:underline"
            >{allFolded(sideFolds, shownSidePanels) ? "Unfold all" : "Fold all"}</button>
            <button
              type="button"
              onClick={() => setSideFolds((f) => toggleFold(f, SIDE_COLUMN))}
              aria-label="Hide the side panels"
              title="Hide the side panels — their width goes to the results"
              className="rounded border border-white/10 px-1.5 text-white/60 hover:bg-white/6 hover:text-white"
            >Hide ›</button>
          </div>
          <StatsPanel
            stats={composition?.current ?? null}
            projected={selectedBuild?.finalStats ?? null}
            cp={{ current: composition?.currentCp ?? null, projected: selectedBuild?.cp ?? null }}
            width="w-full"
          />
          <BuildEffectsPanel build={selectedBuild} pieceByUid={pieceByUid} game={game} />
          <SubValuePanel baseFlat={composition?.baseFlat ?? null} subTicks={game?.subTicks} width="w-full" />
          <DmgPer1PctPanel comp={composition ?? null} width="w-full" />
          <RightSidebar
            canSave={selectedBuild != null}
            onSaveBuild={saveCurrentBuild}
            onSaveLocalPreset={saveLocalPreset}
            canGetPreset={selectedUid != null}
            onGetPreset={() => void getPreset()}
            recoBusy={recoBusy}
            recoStatus={recoStatus}
            savedBuilds={savedBuildsForHero}
            onRestoreBuild={restoreBuild}
            onRemoveBuild={removeBuildById}
            presets={presetsForHero}
            onLoadPreset={loadPreset}
            onRemovePreset={removePresetById}
          />
        </div>
        </SidePanelsContext.Provider>
        )}
      </div>
      {recoPicker && (
        <RecoBuildPicker
          reco={recoPicker}
          onPick={applyRecoBuild}
          onClose={closeRecoPicker}
        />
      )}
      {/* Fixed at the viewport bottom — escapes the flex layout via
       *  position:fixed, so the rest of the screen sees an extra
       *  `pb-9` reservation instead of laying out for it. */}
      <FilterFooter
        progress={progressStore}
        poolSizes={livePoolSizes}
        resultCount={displayedResults.length}
        solving={solving}
        workerCount={resolvedWorkers}
        durationMs={lastSolveMs}
        debugInfo={lastDebugInfo}
      />
      <PromptDialog
        prompt={namePrompt}
        onClose={() => setNamePrompt(null)}
      />
    </div>
  );
}

/** Centered empty-state panel (title + subtitle), e.g. before any capture. */
function Empty({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-24 text-center">
      <h2 className="font-display text-[18px] font-semibold text-white">{title}</h2>
      <p className="max-w-sm text-[12.5px] leading-relaxed text-white/60">{subtitle}</p>
    </div>
  );
}
