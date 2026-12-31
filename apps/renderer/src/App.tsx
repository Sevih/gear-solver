import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { accountStock, type AccountStock, type GameData, type GearPiece, type Inventory, type UserGeasLevels } from "@gear-solver/core";
import { useLineups } from "./hooks/useLineups.js";
import { useChaosRift } from "./hooks/useChaosRift.js";
import { useRiftPlayed } from "./hooks/useRiftPlayed.js";
import { autoImport, keepManualImport, keptGameData, loadDataVersion, parseFiles, readManualFiles, firstCaptureNotice, unknownGearNotice, type KeptGameData } from "./data.js";
import { streamCapture, getCaptureStatus, type CaptureStatus } from "./capture.js";
import { getSteamStatus, launchSteamGame, type SteamStatus } from "./steam.js";
import { applyBlockedReason } from "./equip.js";
import { getGameVersion } from "./game-version.js";
import { offlineNotice, waitForStartupSync } from "./lib/startupSync.js";
import { describeDataSync, requestDataSync, type DataSyncResult } from "./lib/dataSync.js";
import { createSnapshotFollower, keepIfSame } from "./lib/snapshotFollower.js";
import { GsHeader, PageBackground, parseTab, type Tab } from "./design/Shell.js";
import { ToastStack, useToasts } from "./design/Toast.js";
import { APP_LOG_MAX, appendBounded, stampLine } from "./lib/log/appLog.js";
import { SettingsModal } from "./design/settings/SettingsModal.js";
import type { SettingsPane } from "./lib/settings.js";
import { updateBadge } from "./lib/update.js";
import { useSettingsSync } from "./lib/sync/useSettingsSync.js";
import { changesLine } from "./lib/sync/settingsSync.js";
import { useAppUpdate } from "./hooks/useAppUpdate.js";
import { usePersistedState, type PersistedCodec } from "./hooks/usePersistedState.js";
import { useStored } from "./hooks/useStored.js";
import type { HeroPriority } from "./lib/storage/heroPriority.js";
import { ALL_TRACKED, TRACKED_HEROES_CODEC, TRACKED_HEROES_KEY, type TrackedHeroes } from "./lib/storage/trackedHeroes.js";
import { HERO_GOALS_CODEC, HERO_GOALS_KEY, NO_GOALS, type HeroGoals } from "./lib/storage/heroGoals.js";
import { loadPresetFilters, persistPresetFilters, type PresetFiltersMap } from "./lib/storage/presetFilters.js";
import { loadPresetHeroes, persistPresetHeroes, type PresetHeroesMap } from "./lib/storage/presetHeroes.js";
import { heroRanksOf } from "./lib/presets/heroRankFromPresets.js";
import { effectivePresetRank } from "./lib/presets/reoptimizeOrder.js";
import { PRESET_RANK_FOLLOWS_KEY, PRESET_RULES_KEY, PRESET_RANK_KEY, type PresetRank } from "./lib/storage/presetPriority.js";
import { presetHolds } from "./lib/presets/presetHolds.js";
import { presetGemHolds, settlePresetGems } from "./lib/presets/presetGemHolds.js";
import { useCpuCores } from "./hooks/useCpuCores.js";
import { useSetting } from "./hooks/useSetting.js";
import { useRankDefaults } from "./hooks/useRankDefaults.js";
import { appliedNotice, equippedByHero, goneNotice, loadWorklist, persistWorklist, reconcileWorklist, remainingChangeCount, upsertWorklistEntry, withLocalLines, worklistClaims, type WorklistEntry } from "./lib/storage/worklist.js";
import type { InventoryDrill } from "./screens/inventory/InventoryScreen.js";
import { loadExcludedPieces, persistExcludedPieces, toggleExcludedPiece } from "./lib/storage/excludedPieces.js";
import { onSaveFailed, SAVE_FAILED } from "./lib/storage/saveLocal.js";
import { onDataPruned, reconcileDataHash } from "./lib/storage/dataHash.js";
import { loadPresetGems, persistPresetGems, withAppliedGems, withAssociatedGems, withPresetGems, type PresetGemsMap } from "./lib/storage/presetGems.js";
import { cloneFilters, loadHeroFilters, persistHeroFilters, withHeroFilters, type HeroFiltersMap } from "./lib/storage/heroFilters.js";
import { loadTeams, persistTeams } from "./lib/storage/teams.js";
import { looseGemsIn, retainBuild, setMemberFilters, updateTeam, withLooseGems, type Team, type TeamBuild } from "./lib/teams/teams.js";
import { teamContextOf } from "./lib/teams/teamContext.js";
import { teamPassivesReader } from "./lib/teams/teamPassives.js";
import { teamWorklistNotice, upsertWorklistEntries } from "./lib/teams/teamWorklist.js";
import { useTeamBuild } from "./screens/teams/useTeamBuild.js";
import { useReoptimizePresets } from "./screens/presets/useReoptimizePresets.js";
import { presetReferences, type PresetRules } from "./lib/presets/reoptimize.js";
import { presetRows } from "./lib/presets/presetRows.js";
import { filterDefaults, type SolverFilters } from "./lib/solver/builderFilters.js";
import { createOnboardingGate } from "./lib/onboarding.js";
import type { BuilderPatch } from "./lib/presets/optimize.js";

// Per-screen code splits — each screen ships its own chunk so the initial
// bundle drops to just the shell + the first screen the user opens.
// HeroesScreen pulls in compose-stats + the gear icon set; GearScreen pulls
// the Overview stats, the design tokens + the GearRow/Card pair; Builder is
// mostly empty today but isolated for future growth. Suspense boundary below
// renders a minimal placeholder while the chunk arrives (one-time, then cached).
const GearScreen = lazy(() => import("./screens/gear/GearScreen.js").then((m) => ({ default: m.GearScreen })));
const HeroesScreen = lazy(() => import("./screens/heroes/HeroesScreen.js").then((m) => ({ default: m.HeroesScreen })));
const BuilderScreen = lazy(() => import("./screens/builder/BuilderScreen.js").then((m) => ({ default: m.BuilderScreen })));
const PresetsScreen = lazy(() => import("./screens/presets/PresetsScreen.js").then((m) => ({ default: m.PresetsScreen })));
const WorklistScreen = lazy(() => import("./screens/WorklistScreen.js").then((m) => ({ default: m.WorklistScreen })));
const TeamsScreen = lazy(() => import("./screens/teams/TeamsScreen.js").then((m) => ({ default: m.TeamsScreen })));

/** Per-screen error boundary — a throw in a `useMemo`/render (e.g. a bad
 *  filter combo or stale persisted state) used to blank the whole app with
 *  no message. This catches it, shows the error + a Retry, and keeps the
 *  shell (header/tabs) alive. Conditionally-rendered screens remount fresh on
 *  return; the always-mounted Builder passes `resetKey={tab}` so navigating
 *  away and back clears a crash without remounting it (which would wipe the
 *  solver results we keep alive). */
class ScreenErrorBoundary extends Component<{ children: ReactNode; resetKey?: unknown }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[screen crash]", error, info.componentStack);
  }
  override componentDidUpdate(prev: { resetKey?: unknown }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }
  override render() {
    if (this.state.error) {
      return (
        <div className="flex flex-col items-center justify-center gap-3 px-6 py-20 text-center">
          <h2 className="font-display text-[16px] font-semibold text-rose-300">Something broke on this screen</h2>
          <p className="max-w-md font-mono text-[11.5px] leading-relaxed text-zinc-400">{this.state.error.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
            className="rounded-md border border-cyan-400/40 bg-cyan-500/15 px-3 py-1 text-[12px] text-cyan-100 hover:bg-cyan-500/25"
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// Resolved-at-build-time app version (`VITE_APP_VERSION`, injected by
// apps/renderer/vite.config.ts from apps/desktop/package.json).
const APP_VERSION =
  (typeof import.meta !== "undefined" && (import.meta as { env?: { VITE_APP_VERSION?: string } }).env?.VITE_APP_VERSION) ||
  "0.4";

/** `gs.tab` as JSON, read through `parseTab` (former labels → their new tab). */
const TAB_CODEC: PersistedCodec<Tab> = { deserialize: (raw) => parseTab(JSON.parse(raw)) };

export function App() {
  // Heroes is the default landing tab (fresh installs open here, on the
  // first-capture steps until a snapshot imports). Returning users keep
  // whatever tab they last left via the persisted value. A label from before
  // the tabs were renamed (or Home, dissolved into Gear on 2026-11-01) opens
  // its new tab.
  const [tab, setTab] = usePersistedState<Tab>("gs.tab", "Heroes", TAB_CODEC);
  // Builder mounts on first visit and then stays mounted (hidden when inactive),
  // so its solver results — and a solve still running — survive tab switches.
  const [builderMounted, setBuilderMounted] = useState(false);
  if (tab === "Optimizer" && !builderMounted) setBuilderMounted(true);
  const [game, setGame] = useState<GameData | null>(null);
  const [captured, setInv] = useState<Inventory | null>(null);
  // Level 6 gems alone, or every level: the inventory carries it to every gem pool.
  const [level6Gems, setLevel6Gems] = useSetting("level6Gems");
  const inv = useMemo(() => (captured && !level6Gems ? { ...captured, gemsAnyLevel: true as const } : captured), [captured, level6Gems]);
  const [userGeas, setUserGeas] = useState<UserGeasLevels | null>(null);
  const [userCodex, setUserCodex] = useState<number | null>(null);
  const [stock, setStock] = useState<AccountStock | null>(null);
  // Apart from the stock: a gold gain must not renew what the teams read.
  // In-game presets' ranks — edited in Presets, read by the Builder
  // ("Optimize preset →" keeps out the pieces of the better-ranked presets).
  // They are the in-game order itself unless the player wants their own
  // (`ownPresetRank`, kept stored either way).
  const [ownPresetRank, setOwnPresetRank] = usePersistedState<PresetRank>(PRESET_RANK_KEY, {});
  const [rankFollowsOrder, setRankFollowsOrder] = usePersistedState<boolean>(PRESET_RANK_FOLLOWS_KEY, true);
  const presetRank = useMemo(() => effectivePresetRank(rankFollowsOrder, ownPresetRank, inv?.presets ?? []), [rankFollowsOrder, ownPresetRank, inv]);
  const [presetRules, setPresetRules] = usePersistedState<PresetRules>(PRESET_RULES_KEY, {});
  // Each in-game preset's reference and associated heroes (`gs.presetHeroes`),
  // edited on the Presets cards — owned here because the hero ranks come from
  // them.
  const [presetHeroes, setPresetHeroes] = useStored<PresetHeroesMap>(loadPresetHeroes, persistPresetHeroes);
  // Hero ranks, taken from the preset ranks alone (sevih, 16/12): each
  // preset's reference hero at their best preset's place, the others
  // unranked. Read by the Builder's "≤ Lower" scope, the Re-optimize order,
  // Teams and the Heroes sort; never set by hand (`gs.priority.rank` stays
  // stored, unread).
  const heroPriority: HeroPriority = useMemo(
    () => heroRanksOf(inv, game, presetRank, presetHeroes),
    [inv, game, presetRank, presetHeroes],
  );
  // Builder filters kept per hero — written by the Builder at every change of
  // the open hero's filters, read live by Presets for the hero's priority.
  // Reloaded when a data patch pruned them on disk (`reconcileDataHash`).
  const [heroFilters, setHeroFilters] = useStored<HeroFiltersMap>(loadHeroFilters, persistHeroFilters, onDataPruned);
  // The same for each preset optimized (`gs.solver.presetFilters`): apart from
  // the hero's own, read by the Presets tab and the Re-optimize pass.
  const [keptGems, setPresetGems] = useStored<PresetGemsMap>(loadPresetGems, persistPresetGems);
  const [presetFilters, setPresetFilters] = useStored<PresetFiltersMap>(loadPresetFilters, persistPresetFilters, onDataPruned);
  const [status, setStatus] = useState("");
  // Floating notices for what changes out of sight (see design/Toast.tsx).
  const { toasts, notify, dismiss: dismissToast } = useToasts();
  useEffect(() => onSaveFailed(() => notify(SAVE_FAILED)), [notify]);
  const [capStatus, setCapStatus] = useState<CaptureStatus | null>(null);
  const { lineups, deck: worldBossDeck, ranked, complete: lineupsRead } = useLineups(capStatus?.lineups, game);
  const { state: rift, fights: riftFights, wins: riftWins } = useChaosRift(capStatus?.rift);
  // Steam capture plugin — last `/api/steam/status` poll. Null until the first
  // probe answers (the header shows "checking…" meanwhile). The plugin is the
  // only capture source; without the Steam game, the manual import remains.
  const [steam, setSteam] = useState<SteamStatus | null>(null);
  const [gameVersion, setGameVersion] = useState<string | null>(null);
  const [running, setRunning] = useState<"none" | "steam-install">("none");
  // The app journal (Settings › Advanced): plugin install lines + every status
  // message, timestamped, bounded to APP_LOG_MAX lines.
  const [log, setLog] = useState<string[]>([]);
  // Install-log lines stream in one at a time: buffer them and flush at most
  // once per frame, so a verbose install doesn't re-copy the log per line.
  const logPending = useRef<string[]>([]);
  const logFrame = useRef<number | null>(null);
  const pushLog = useCallback((line: string) => {
    logPending.current.push(line);
    logFrame.current ??= requestAnimationFrame(() => {
      logFrame.current = null;
      const batch = logPending.current;
      logPending.current = [];
      setLog((l) => appendBounded(l, batch, APP_LOG_MAX));
    });
  }, []);
  const clearLog = useCallback(() => {
    if (logFrame.current != null) cancelAnimationFrame(logFrame.current);
    logFrame.current = null;
    logPending.current = [];
    setLog([]);
  }, []);
  useEffect(() => () => { if (logFrame.current != null) cancelAnimationFrame(logFrame.current); }, []);
  // Every status message goes through here: shown in the Settings footer and
  // kept in the journal. An empty message only clears the status.
  const report = useCallback((message: string) => {
    setStatus(message);
    if (message) pushLog(stampLine(message, new Date()));
  }, [pushLog]);
  // Outcomes worth seeing without opening Settings: also a toast, same text.
  const announce = useCallback((message: string) => {
    report(message);
    notify(message);
  }, [report, notify]);
  // Settings sync between PCs (Settings › Backup): the banner's offer.
  const settingsSync = useSettingsSync(announce);
  // Onboarding wizard — persisted "seen" flag so the modal only auto-opens
  // once per fresh install. The header's gear icon re-opens it on demand.
  // `wizardOpen` is the immediate UI state; `onboardingDone` survives reloads.
  const [onboardingDone, setOnboardingDone] = usePersistedState<boolean>("gs.onboarding.done", false);
  const [wizardOpen, setWizardOpen] = useState(!onboardingDone);
  // The pane a given opener asks for (the first-capture steps' Setup link, the
  // header's update badge); null = the last pane visited.
  const [settingsOpenOn, setSettingsOpenOn] = useState<SettingsPane | "heroes" | null>(null);
  const openSettings = (pane: SettingsPane | "heroes" | null) => { setSettingsOpenOn(pane); setWizardOpen(true); };
  // App update status, polled whatever the tab: the header badge and the
  // update center of Settings › Data & updates both read it.
  const appUpdate = useAppUpdate(APP_VERSION);
  // A reset holds until relaunch — a ready probe on reopening Settings must
  // not undo it (see lib/onboarding.ts).
  const onboardingGate = useRef(createOnboardingGate()).current;
  // Off by default — the stat-lock / drift / copy-dump tooling on the Builds
  // tab is a regression-debug aid for stat-formula work, not a normal user
  // feature. Toggling on in Settings reveals the lock buttons + drift badges.
  const [debugStatLocks, setDebugStatLocks] = useSetting("debugStatLocks");
  // Mirrors `gs.debug.solver` read by lib/log.ts — flips the orchestrator's
  // fan-out / merge / duration logging on. Persisted so it survives reloads
  // while profiling a slow solve.
  const [debugSolver, setDebugSolver] = useSetting("debugSolver");
  // Solver tuning (edited in Settings › Solver, consumed by the Builder).
  // Keys, defaults and bounds are declared once in lib/settings.ts.
  // workerCount: null = auto (hardwareConcurrency − 1); a number pins the pool
  // size. Shares `gs.solver.workerCount` with the non-React `resolveWorkerCount`.
  const [workerCount, setWorkerCount] = useSetting("workerCount");
  // The cores the desktop app may use, kept by its main process.
  const cpuCores = useCpuCores();
  // topN = ranked builds returned to the table; topK = per-worker heap depth
  // before merge (advanced — too low drops good builds).
  const [solverTopN, setSolverTopN] = useSetting("topN");
  const [solverTopK, setSolverTopK] = useSetting("topK");
  // Hero defaults: the reforge mode and Transistone potential a hero with no
  // kept filters opens on in the Optimizer (a hero's own choice stays with its
  // filters).
  const [defaultReforgeMode, setDefaultReforgeMode] = useSetting("reforgeMode");
  const [defaultRerollPotential, setDefaultRerollPotential] = useSetting("rerollPotential");
  // Display (edited in Settings › Display, consumed by the Builder): heatmap =
  // results-table column shading; compactCards = shorter gear cards under the
  // results; resultRows = the results table's height, also set by its slider.
  const [heatmap, setHeatmap] = useSetting("heatmap");
  const [compactCards, setCompactCards] = useSetting("compactCards");
  const [resultRows, setResultRows] = useSetting("resultRows");
  // Teams: the teams sent into the Chaos Rift kept under their boss.
  const [keepRiftTeams, setKeepRiftTeams] = useSetting("keepRiftTeams");
  // Heroes followed in Heroes › Progress — edited in Settings › Presets & heroes.
  const [trackedHeroes, setTrackedHeroes] = usePersistedState<TrackedHeroes>(TRACKED_HEROES_KEY, ALL_TRACKED, TRACKED_HEROES_CODEC);
  const [heroGoals, setHeroGoals] = usePersistedState<HeroGoals>(HERO_GOALS_KEY, NO_GOALS, HERO_GOALS_CODEC);
  // Presets screen: loss (percent) past which an associated hero's line turns
  // orange — set on that screen.
  const [presetLossWarn, setPresetLossWarn] = useSetting("presetLossWarn");
  // Hero to preselect when the Builder tab opens — set by the Builds tab's
  // "Optimize →" button, consumed (and cleared) by BuilderScreen on mount so
  // a later normal visit to the Builder doesn't re-preselect a stale hero.
  const [builderHero, setBuilderHero] = useState<string | null>(null);
  // Filters the Presets tab's "Optimize preset →" sends along with the hero,
  // cleared with it.
  const [builderPatch, setBuilderPatch] = useState<BuilderPatch | null>(null);
  // The team member the Optimizer is open on ("Optimize →" on the Teams tab),
  // null outside a team context — resolved against the live teams below, so
  // an earlier member's new build moves the exclusion at once.
  const [builderTeam, setBuilderTeam] = useState<{ teamId: string; heroUid: string } | null>(null);
  // Cross-hero gear-change queue — built from the Builder ("+ Worklist"),
  // worked through on the Worklist tab. Owned here so an add in the (kept-mounted)
  // Builder is live on the Worklist tab. Persisted to localStorage on each change.
  const [worklist, setWorklist] = useStored<WorklistEntry[]>(loadWorklist, persistWorklist);
  // Heroes with a queued entry — the Builder's "+ Worklist" then replaces it.
  const worklistHeroUids = useMemo(() => new Set(worklist.map((e) => e.heroUid)), [worklist]);
  // One entry per hero: a new build replaces the hero's entry, ticks included.
  // `note` tails the toast (the Presets tab names the pieces it left out).
  const addToWorklist = useCallback((entry: WorklistEntry, note?: string) => {
    const replaced = worklistHeroUids.has(entry.heroUid);
    setWorklist((prev) => upsertWorklistEntry(prev, withLocalLines(prev, entry, inv)));
    notify(`${replaced ? "Replaced in" : "Added to"} worklist — ${entry.heroName}${note ? ` (${note})` : ""}`);
  }, [worklistHeroUids, notify, inv, setWorklist]);
  // A team's "+ Worklist": one entry per member, each replacing its hero's
  // entry, and one toast for the team.
  const addTeamToWorklist = useCallback((teamName: string, entries: WorklistEntry[]) => {
    const replaced = entries.filter((e) => worklistHeroUids.has(e.heroUid)).length;
    setWorklist((prev) => upsertWorklistEntries(prev, entries.map((e) => withLocalLines(prev, e, inv))));
    notify(teamWorklistNotice(teamName, entries.length, replaced));
  }, [worklistHeroUids, notify, inv, setWorklist]);
  // heroUid → equipped piece uids, built once per inventory and shared by the
  // worklist helpers, the tab badges and the Worklist screen.
  const equipped = useMemo(() => equippedByHero(inv), [inv]);
  // Worklist reservations for the solver — pieceUid → claiming heroUid (unapplied
  // changes only). A claimed piece behaves as if equipped on the claiming hero,
  // so solving the NEXT hero respects what earlier builds already reserved
  // (equipped scope + rank rules apply to claims like to real equipment).
  const solverWorklistClaims = useMemo(() => worklistClaims(worklist, inv, equipped), [worklist, inv, equipped]);
  // Default ranks for the presets never offered one (the in-game order), on
  // each imported inventory — the Builder reads them without Presets opened.
  useRankDefaults({ inventory: inv, presetRank: ownPresetRank, onPresetRankChange: setOwnPresetRank, setPresetRules, setPresetHeroes });
  // The presets' pieces with their ranks, for the solver.
  const gemHoldInput = useMemo(() => (inv ? { inventory: inv, rank: presetRank, presetHeroes, references: presetReferences(presetRows(inv), presetHeroes, inv, game) } : null), [inv, presetRank, presetHeroes, game]);
  // No copy promised twice, whatever was written before that rule or changed in the game since.
  const presetGems = useMemo(() => (gemHoldInput ? settlePresetGems({ ...gemHoldInput, kept: keptGems }) : keptGems), [gemHoldInput, keptGems]);
  const solverPresetHolds = useMemo(() => (gemHoldInput
    ? { ...presetHolds(gemHoldInput.inventory, gemHoldInput.rank, gemHoldInput.references), gems: presetGemHolds({ ...gemHoldInput, kept: presetGems }) }
    : undefined), [gemHoldInput, presetGems]);
  // Pending (not-yet-applied) gear changes across all queued builds — the
  // Worklist tab badge.
  const worklistRemaining = useMemo(() => remainingChangeCount(worklist, inv, equipped), [worklist, inv, equipped]);
  // Pending Gear › Pieces drill-down from a Gear › Overview click (or a
  // Worklist "in Gear" piece) — set (+ switch to the Gear tab from the
  // Worklist); GearScreen opens Pieces, which consumes (and clears) it.
  const [invDrill, setInvDrill] = useState<InventoryDrill | null>(null);
  // The links back from the Worklist and the Gear piece card: the
  // Builder on a hero (no preset patch), or Gear › Pieces showing a piece.
  // Opening the Optimizer from another screen leaves the team context.
  const optimizeHero = useCallback((uid: string) => { setBuilderHero(uid); setBuilderPatch(null); setBuilderTeam(null); setTab("Optimizer"); }, [setTab]);
  // Heroes → a preset's name: Presets on that card.
  const [presetFocus, setPresetFocus] = useState<number | null>(null);
  const openPreset = useCallback((id: number) => { setPresetFocus(id); setTab("Presets"); }, [setTab]);
  const showPiece = useCallback((uid: string) => { setInvDrill({ pieceUid: uid }); setTab("Gear"); }, [setTab]);
  // Account-global "never use" piece UIDs — edited in Inventory (right-click),
  // consumed by the Builder's solver. Owned here so an Inventory edit is live
  // for the (kept-mounted) Builder. Durable (localStorage).
  const [excludedPieces, setExcludedPieces] = useStored<Set<string>>(loadExcludedPieces, persistExcludedPieces);
  // Stable identity so the memoized Inventory GearTiles don't all re-render on
  // every App render (only the toggled tile's `excluded` prop changes).
  const toggleExclude = useCallback((uid: string) => setExcludedPieces((prev) => toggleExcludedPiece(prev, uid)), [setExcludedPieces]);
  // Teams (the Teams tab): each one a fight's heroes in order, with their own
  // filters and retained builds. Durable (localStorage, `gs.teams`).
  const [teams, setTeams] = useStored<Team[]>(loadTeams, persistTeams, onDataPruned);
  useRiftPlayed({ fights: riftFights, inventory: inv, enabled: keepRiftTeams, setTeams, filters: () => filterDefaults(defaultReforgeMode, defaultRerollPotential), notify });
  // The inventory's pieces by uid — the team rule reads the retained Talismans' main stats there.
  const pieceByUid = useMemo(() => new Map<string, GearPiece>(inv?.gear.map((g) => [g.uid, g]) ?? []), [inv]);
  const teamPassivesOf = useMemo(() => (inv ? teamPassivesReader(inv, game?.characters) : undefined), [inv, game]);
  const builderTeamContext = useMemo(() => teamContextOf(teams, builderTeam, excludedPieces, pieceByUid, teamPassivesOf), [teams, builderTeam, excludedPieces, pieceByUid, teamPassivesOf]);
  const optimizeTeamMember = useCallback((teamId: string, heroUid: string) => {
    setBuilderHero(heroUid);
    setBuilderPatch(null);
    setBuilderTeam({ teamId, heroUid });
    setTab("Optimizer");
  }, [setTab]);
  const setTeamMemberFilters = useCallback((teamId: string, heroUid: string, filters: SolverFilters) => {
    setTeams((ts) => updateTeam(ts, teamId, (t) => setMemberFilters(t, heroUid, cloneFilters(filters))));
  }, [setTeams]);
  const retainTeamBuild = useCallback((teamId: string, heroUid: string, build: TeamBuild) => {
    setTeams((ts) => updateTeam(ts, teamId, (t) => retainBuild(t, heroUid, build)));
    setTab("Teams");
  }, [setTab, setTeams]);
  const backToTeams = useCallback(() => setTab("Teams"), [setTab]);
  const leaveTeam = useCallback(() => setBuilderTeam(null), []);
  // "Build team": one pass at a time, never while the Optimizer solves (it
  // reports its solving state here).
  const [optimizerSolving, setOptimizerSolving] = useState(false);
  const teamBuild = useTeamBuild({ teams, setTeams, inventory: inv, game, userGeasLevels: userGeas, userCodexLevel: userCodex, excludedPieces, topN: solverTopN, topK: solverTopK, notify });
  const reoptimize = useReoptimizePresets({
    inventory: inv, game, userGeasLevels: userGeas, userCodexLevel: userCodex, excludedPieces, worklistClaims: solverWorklistClaims,
    heroFilters, presetFilters, presetGems, heroPriority, presetRank, presetRules, defaultReforgeMode, defaultRerollPotential,
    topN: solverTopN, topK: solverTopK, notify, queue: addTeamToWorklist,
    // That preset's entry alone: the others are settled when read (`presetGems`),
    // never written back against a capture that may be another account's (R-609).
    onKeepGems: (preset, heroUid, gems) => setPresetGems((m) => withAppliedGems(m, preset, heroUid, gems)),
    onKeepAssociatedGems: (preset, heroUid, gems) => setPresetGems((m) => withAssociatedGems(m, preset, heroUid, gems)),
    onKeepFilters: (key, filters) => setPresetFilters((m) => withHeroFilters(m, key, filters)),
  });
  // One pass at a time (Build team, Re-optimize presets), none while the
  // Optimizer solves.
  const reoptimizeBlocked = teamBuild.pass
    ? `${teamBuild.pass.teamName} is being built — wait for it or cancel it`
    : optimizerSolving ? "A solve is running in the Optimizer — wait for it or cancel it"
    : !game || !inv ? "Game data is still loading" : null;
  // Startup import + Steam snapshot following share one state machine (the
  // last-seen user_item.json mtime, an init-before-ticks order, no overlapping
  // ticks) so launch imports exactly once — see lib/snapshotFollower.ts.
  const refreshRef = useRef(refreshInventory);
  useEffect(() => { refreshRef.current = refreshInventory; });
  const [follower] = useState(() => createSnapshotFollower({
    getCaptureStatus,
    getSteamStatus,
    refresh: async (label) => { await refreshRef.current(label, true); },
    // Polled every 5 s: an unchanged status keeps its reference (no re-render
    // of the whole app).
    onCaptureStatus: (cs) => setCapStatus((prev) => keepIfSame(prev, cs)),
    onSteamStatus: (st) => setSteam((prev) => keepIfSame(prev, st)),
  }));

  // Game data of the last import, with its `version.json` hash: a re-import
  // whose tables carry the same hash keeps it (no fetch of the tables, and
  // the same `game` reference keeps every memo built on it). A data sync that
  // wrote tables drops it: the hash doesn't cover an optional table added
  // later to a cache.
  const keptGame = useRef<KeptGameData | null>(null);
  /** Re-import; resolves to the status message it reported ("" when silent).
   *  `seeded`: the snapshot follower already took the mtimes as seen (its own
   *  imports); an explicit one (Reload, after a write by the app, a data sync)
   *  seeds it first, or its next tick would import the same files again. */
  const unknownSaid = useRef("");
  /** The last import found no capture: the next automatic one is the first. */
  const noCapture = useRef(false);
  async function refreshInventory(label: string, seeded = false): Promise<string> {
    const [version] = await Promise.all([loadDataVersion(), seeded ? null : follower.reseed()]);
    const r = await autoImport(keptGameData(version, keptGame.current));
    keptGame.current = r.game && version ? { hash: version.hash, game: r.game } : null;
    // New game data (patch synced in) → prune the stored filters of the set /
    // effect ids it no longer knows, before a Builder mount reads them.
    if (r.game && version) reconcileDataHash(version.hash, r.game);
    setGame(r.game);
    if (r.source === "unreadable") {
      // The inventory on screen stays; the follower tries again.
      const message = "Couldn't read the captured account (another program holds the file?). Trying again…";
      if (follower.missed()) report(message);
      return message;
    }
    // Most moves in game (a gold gain, a stage) leave the gear and the heroes
    // as they were: the same reference then, and nothing built on it is
    // computed again (the Optimizer's pools, the presets, the hero ranks).
    setInv((prev) => keepIfSame(prev, withLooseGems(r.inventory, looseGemsIn(r.stock?.items, r.game?.gems))));
    setUserGeas((prev) => keepIfSame(prev, r.userGeasLevels));
    setUserCodex(r.userCodexLevel);
    setStock(r.stock);
    if (r.inventory) {
      // Silent on the initial auto-import — the loaded inventory is its
      // own visual signal (tab badges fill in, tiles render). Only chime
      // when an explicit user action (Reload, Capture OK, Manual import)
      // produced the refresh.
      const unknown = unknownGearNotice(r.inventory);
      if (unknown && unknownSaid.current !== unknown) notify(unknown);
      unknownSaid.current = unknown;
      if (noCapture.current && label === "Steam capture") notify(firstCaptureNotice(r.inventory));
      noCapture.current = false;
      if (label === "Auto-import") { setStatus(""); return ""; }
      const message = `${label} · ${r.game ? "stats resolved" : "engine-only fallback"}`;
      report(message);
      return message;
    }
    noCapture.current = true;
    const message = r.game ? "Game data loaded - no capture found." : "No data. Install the capture plugin, then play to the lobby.";
    report(message);
    return message;
  }

  // Manual "Sync game data" — pulls fresh tables from the outerpedia repo,
  // then re-imports so the renderer picks them up (no window reload: a solve
  // may be running in the kept-mounted Builder). Behind Settings › Data &
  // updates' Sync button.
  const syncAsked = useRef(false);
  async function syncGameData(): Promise<DataSyncResult> {
    syncAsked.current = true;
    report("Syncing game data…");
    const r = await requestDataSync();
    if (r.status === "synced") {
      // Tables were written: read them again even at an unchanged hash (an
      // optional table the cache lacked, e.g. the Chaos ones, 12/12).
      keptGame.current = null;
      await refreshInventory("Game data synced");
    }
    announce(describeDataSync(r));
    return r;
  }

  // Auto-prune the worklist whenever the inventory changes (recapture, reload,
  // an in-game move followed live, data sync): any queued change
  // whose target piece is now on the hero (gem in its socket, for a gem line)
  // is done for real → drop it (and any entry it empties), and say so in one
  // toast per import. Not after an "Apply to snapshot": the game doesn't have
  // those swaps yet, the lines stay until a capture. Source of truth is the
  // fresh snapshot, not the manual "done" ticks. A queued piece that left the
  // inventory since the previous snapshot (eaten, sold or dissolved in-game)
  // stays listed as gone, and a toast says so once.
  // An unchanged list keeps its ref, so nothing re-renders or gets written.
  // The notice is computed outside the state updater (StrictMode runs those
  // twice), from the latest list mirrored in `worklistRef`.
  const worklistRef = useRef(worklist);
  useEffect(() => { worklistRef.current = worklist; });
  const previousInv = useRef<Inventory | null>(null);
  useEffect(() => {
    const previous = previousInv.current;
    previousInv.current = inv;
    const base = worklistRef.current;
    const r = reconcileWorklist(base, inv, equipped, previous);
    const gone = goneNotice(r.gone);
    if (gone) notify(gone);
    if (!r.changed) return;
    setWorklist((prev) => (prev === base ? r.next : reconcileWorklist(prev, inv, equipped).next));
    const notice = appliedNotice(r.applied);
    if (notice) notify(notice);
  }, [inv, equipped, notify, setWorklist]);

  useEffect(() => { void follower.init(); }, [follower]);
  // The packaged app opens before its launch-time data sync finishes: once it
  // settles, re-import if it brought new tables, and say so if it couldn't or
  // if there was no network.
  useEffect(() => {
    let alive = true;
    void waitForStartupSync().then((r) => {
      if (!alive || !r) return;
      if (r.status === "synced") {
        keptGame.current = null; // tables written: read them again (see syncGameData)
        void refreshRef.current("Game data updated").then(notify);
      }
      else if (r.status === "unavailable" || r.status === "error") announce(`Game data: ${r.message}`);
      else {
        const offline = offlineNotice(r, syncAsked.current);
        if (offline) notify(offline);
      }
    });
    return () => { alive = false; };
  }, [announce, notify]);
  useEffect(() => { void getSteamStatus().then(setSteam); }, []);
  useEffect(() => { void getGameVersion().then(setGameVersion); }, []);

  // The capture is passive: the plugin writes snapshots whenever the game
  // fetches them. Poll the plugin status + the snapshot mtime, and re-import
  // the moment user_item.json changes so the app follows the game without a
  // click. 5 s is plenty (a lobby load writes once) and the status probe is a
  // cheap tasklist + a few stat() calls.
  useEffect(() => {
    let alive = true;
    const isAlive = () => alive;
    // The first tick is a no-op until the startup import seeded the mtime.
    void follower.tick(isAlive);
    const id = setInterval(() => { void follower.tick(isAlive); }, 5000);
    return () => { alive = false; clearInterval(id); };
  }, [follower]);

  async function onFiles(input: HTMLInputElement) {
    const files = input.files;
    if (!files) return;
    try {
      const { userItem, userChar, error } = await readManualFiles(Array.from(files));
      if (error) { announce(`Manual import failed — ${error}`); return; }
      if (!userItem) { announce("Manual import: no user_item JSON (ItemList) among the picked files."); return; }
      const imported = parseFiles(game, userItem, userChar);
      const notKept = await keepManualImport(userItem, userChar);
      // Kept: read back like any capture, with what the folder had beside it.
      if (notKept === null) { notify(await refreshInventory("Manual import OK")); return; }
      // The picked files carry no gift/archive snapshot: drop the geas/codex
      // levels of whatever capture was loaded before (another account, maybe).
      setUserGeas(null);
      setUserCodex(null);
      const items = accountStock(userItem, null, game ?? undefined);
      setStock(items);
      setInv(withLooseGems(imported, looseGemsIn(items.items, game?.gems)));
      announce(`Manual import OK, until the app closes: not saved, ${notKept}.`);
    } catch (err) {
      announce(`Manual import failed — ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      // Re-picking the same file must fire onChange again.
      input.value = "";
    }
  }

  /** Copy the BepInEx plugin into the game folder (downloads BepInEx once if
   *  the game has none), streaming into the journal (Settings › Advanced). The
   *  game must be closed — the backend refuses otherwise. */
  async function runSteamInstall() {
    if (running !== "none") return;
    setRunning("steam-install");
    try {
      const { exitCode, error } = await streamCapture("/api/steam/install", pushLog);
      if (exitCode === 0) announce("Capture plugin installed — launch OUTERPLANE from Steam and play to the lobby.");
      else announce(`Plugin install failed: ${error ?? `no reason given (exit ${exitCode}) — see the log in Settings › Advanced`}`);
    } catch (err) {
      pushLog(`[client] ${err instanceof Error ? err.message : String(err)}`);
      announce("Network error during plugin install.");
    } finally {
      setRunning("none");
      void getSteamStatus().then(setSteam);
    }
  }

  async function runSteamLaunch() {
    const ok = await launchSteamGame();
    announce(ok ? "Launching OUTERPLANE through Steam — reach the lobby and the snapshot imports itself." : "Could not ask Steam to launch the game.");
  }

  return (
    <PageBackground className="flex h-screen flex-col overflow-hidden">
      <GsHeader
        active={tab}
        onTabChange={setTab}
        version={APP_VERSION}
        gameVersion={gameVersion}
        counts={{
          // Total piece count is the more useful at-a-glance figure than
          // "equipped/total" (we always know it from inv.gear.length without
          // resolving char ownership). Null while no capture has loaded yet.
          // The Chaos pieces included, like Gear › Pieces › All.
          Gear: inv ? inv.gear.length : null,
          // Heroes = number of distinct equipped characters — the keys of
          // the memoized `equipped` map.
          Heroes: inv ? equipped.size : null,
          Presets: null,
          Teams: null,
          Optimizer: null,
          Worklist: worklistRemaining || null,
        }}
        capture={{
          steam: { status: steam, onInstall: () => void runSteamInstall(), onLaunch: () => void runSteamLaunch() },
          onReload: () => {
            void refreshInventory("Reloaded inventory").then(notify);
            void getSteamStatus().then(setSteam);
          },
          busy: running !== "none",
        }}
        update={updateBadge(appUpdate.update)}
        onOpenUpdate={() => openSettings("data")}
        onSetup={() => openSettings(null)}
      />

      <SettingsModal
        open={wizardOpen}
        onboardingDone={onboardingDone}
        openOn={settingsOpenOn}
        onClose={() => setWizardOpen(false)}
        onReady={() => {
          if (onboardingGate.acceptsReady()) setOnboardingDone(true);
          // Re-poll the plugin status so the header badge flips green
          // immediately after the wizard confirms everything is set.
          void getSteamStatus().then(setSteam);
        }}
        steam={steam}
        onRefreshSteam={async () => { const st = await getSteamStatus(); setSteam(st); return st; }}
        onSteamInstall={() => void runSteamInstall()}
        onSteamLaunch={() => void runSteamLaunch()}
        steamBusy={running !== "none"}
        onResetOnboarding={() => { onboardingGate.reset(); setOnboardingDone(false); }}
        onImportFiles={(input) => void onFiles(input)}
        onAfterWipe={() => void refreshInventory("Wiped captured data")}
        onSyncData={syncGameData}
        onStatus={report}
        status={status}
        debugStatLocks={debugStatLocks}
        onToggleDebugStatLocks={() => setDebugStatLocks((v) => !v)}
        debugSolver={debugSolver}
        onToggleDebugSolver={() => setDebugSolver((v) => !v)}
        solver={{
          workerCount, setWorkerCount,
          cpuCores,
          topN: solverTopN, setTopN: setSolverTopN,
          topK: solverTopK, setTopK: setSolverTopK,
          reforgeMode: defaultReforgeMode, setReforgeMode: setDefaultReforgeMode,
          rerollPotential: defaultRerollPotential, setRerollPotential: setDefaultRerollPotential,
          level6Gems, setLevel6Gems,
        }}
        display={{
          heatmap, setHeatmap,
          compactCards, setCompactCards,
          resultRows, setResultRows,
          keepRiftTeams, setKeepRiftTeams,
        }}
        presets={{ inventory: inv, game, presetHeroes, follows: rankFollowsOrder, setFollows: setRankFollowsOrder, rank: presetRank, setRank: setOwnPresetRank, lossWarn: presetLossWarn, setLossWarn: setPresetLossWarn }}
        heroes={{ inventory: inv, game, tracked: trackedHeroes, setTracked: setTrackedHeroes }}
        update={appUpdate.update}
        onCheckUpdate={appUpdate.check}
        onInstallUpdate={appUpdate.install}
        log={log}
        onClearLog={clearLog}
      />

      {/* Fixed height (the space left under the header), not
          a min-height: every screen's `h-full` resolves against it, so a screen
          scrolls inside its own `overflow-y-auto` area and keeps its header in
          place — and the Inventory grid's virtualizer windows to the visible
          rows instead of mounting every tile. Screens without an inner scroll
          area (Worklist) get a scrolling wrapper below. */}
      {settingsSync.offer && (
        <div role="status" data-sync-offer={settingsSync.offer.pc} className="flex shrink-0 items-center gap-3 border-b border-cyan-400/30 bg-cyan-500/10 px-4 py-1.5 text-[12px] text-cyan-100">
          <span className="min-w-0">
            Settings from <strong className="text-white">{settingsSync.offer.pc}</strong> (saved there {new Date(settingsSync.offer.exportedAt).toLocaleString()}) differ from this PC's.
            {" "}Importing them changes: <span data-sync-changes="" className="text-white">{changesLine(settingsSync.offer.changes)}</span>
            {settingsSync.offer.changes.some((c) => c.gone > 0) && <span className="text-amber-200"> (− = gone from this PC)</span>}.
            <span className="text-cyan-100/65"> This PC's current ones are kept and can be restored (Settings › Backup); the worker count stays.{settingsSync.offer.first ? " Nothing of this PC goes to the folder before you choose." : ""}</span>
          </span>
          <button type="button" onClick={() => void settingsSync.accept()} className="ml-auto inline-flex h-6 shrink-0 items-center rounded-md border border-cyan-300/40 bg-cyan-500/20 px-2.5 text-[11.5px] text-white hover:bg-cyan-500/30">Import</button>
          <button type="button" onClick={settingsSync.later} className="inline-flex h-6 shrink-0 items-center rounded-md border border-white/15 px-2.5 text-[11.5px] text-zinc-200 hover:text-white">{settingsSync.offer.first ? "Keep this PC's" : "Not now"}</button>
        </div>
      )}
      <main className="min-h-0 flex-1 overflow-hidden">
        <Suspense fallback={<div className="px-6 py-10 text-center text-[12px] text-zinc-400">Loading {tab.toLowerCase()}…</div>}>
          {/* Gear / Builds are cheap to rebuild, so they stay
              conditionally rendered (and remount fresh — which also resets
              their per-screen error boundary). */}
          {tab === "Gear" && (
            <ScreenErrorBoundary>
              <GearScreen
                inventory={inv}
                game={game}
                lineups={lineupsRead ? lineups : null}
                capStatus={capStatus}
                steam={steam}
                onOpenSetup={() => openSettings("setup")}
                drill={invDrill}
                onDrill={setInvDrill}
                onDrillConsumed={() => setInvDrill(null)}
                excludedPieces={excludedPieces}
                onToggleExclude={toggleExclude}
                onOptimizeWearer={optimizeHero}
              />
            </ScreenErrorBoundary>
          )}
          {tab === "Worklist" && (
            <div className="h-full overflow-y-auto">
              <ScreenErrorBoundary>
                <WorklistScreen
                  inventory={inv}
                  game={game}
                  equipped={equipped}
                  worklist={worklist}
                  onChange={setWorklist}
                  onAfterApply={() => void refreshInventory("Applied worklist change")}
                  applyBlockedReason={applyBlockedReason(steam)}
                  onOptimize={optimizeHero}
                  onShowPiece={showPiece}
                />
              </ScreenErrorBoundary>
            </div>
          )}
          {tab === "Teams" && (
            <div className="h-full overflow-y-auto">
              <ScreenErrorBoundary>
                <TeamsScreen
                  inventory={inv}
                  loose={inv?.looseGems}
                  game={game}
                  teams={teams}
                  onTeamsChange={setTeams}
                  heroPriority={heroPriority}
                  defaultReforgeMode={defaultReforgeMode}
                  defaultRerollPotential={defaultRerollPotential}
                  onOptimizeMember={optimizeTeamMember}
                  onAddToWorklist={addTeamToWorklist}
                  teamBuild={teamBuild.pass}
                  teamBuildReasons={teamBuild.reasons}
                  optimizerSolving={optimizerSolving}
                  presetsPassRunning={reoptimize.pass != null}
                  onBuildTeam={teamBuild.start}
                  onCancelTeamBuild={teamBuild.cancel}
                  teamBuildProgress={teamBuild.progress}
                  onSuggestSupporters={teamBuild.suggest}
                  supporterProposal={teamBuild.proposal}
                  onDismissProposal={teamBuild.dismiss}
                  lineups={lineups}
                  worldBossDeck={worldBossDeck}
                  ranked={ranked}
                  userGeasLevels={userGeas}
                  userCodexLevel={userCodex}
                  rift={rift}
                  riftWins={riftWins}
                />
              </ScreenErrorBoundary>
            </div>
          )}
          {tab === "Presets" && <ScreenErrorBoundary><PresetsScreen focusPreset={presetFocus} onFocusConsumed={() => setPresetFocus(null)} inventory={inv} game={game} userGeasLevels={userGeas} userCodexLevel={userCodex} lossWarnPct={presetLossWarn} worklistHeroUids={worklistHeroUids} worklistClaims={solverWorklistClaims} excludedPieces={excludedPieces} heroFilters={heroFilters} presetFilters={presetFilters} presetGems={presetGems} presetHolds={solverPresetHolds} onForgetGems={(key) => setPresetGems((m) => withPresetGems(m, key, null))} heroPriority={heroPriority} rankFollowsOrder={rankFollowsOrder} presetRank={presetRank} presetHeroes={presetHeroes} onPresetHeroesChange={setPresetHeroes} presetRules={presetRules} onPresetRulesChange={setPresetRules} reoptimize={{ pass: reoptimize.pass, runId: reoptimize.runId, blocked: reoptimizeBlocked, onStart: reoptimize.start, onApply: reoptimize.apply, onSkip: reoptimize.skip, onStop: reoptimize.stop, onClose: reoptimize.close, onRetry: reoptimize.retry, onKeepFilters: reoptimize.setKeepFilters }} onAddToWorklist={addToWorklist} onOptimize={optimizeHero} onOptimizePreset={(uid, patch, note, preset) => { setBuilderHero(uid); setBuilderPatch({ patch, note, preset }); setBuilderTeam(null); setTab("Optimizer"); }} /></ScreenErrorBoundary>}
          {tab === "Heroes" && <ScreenErrorBoundary><HeroesScreen inventory={inv} game={game} userGeasLevels={userGeas} userCodexLevel={userCodex} heroPriority={heroPriority} debug={debugStatLocks} onOptimize={(uid) => { setBuilderHero(uid); setBuilderTeam(null); setTab("Optimizer"); }} onOpenPreset={openPreset} worklistClaims={solverWorklistClaims} onAfterEquip={() => void refreshInventory("Applied to snapshot")} applyBlockedReason={applyBlockedReason(steam)} steam={steam} onOpenSetup={() => openSettings("setup")} presetRank={presetRank} presetHeroes={presetHeroes} stock={stock} tracked={trackedHeroes} goals={heroGoals} onGoalsChange={setHeroGoals} onOpenHeroSettings={() => openSettings("heroes")} /></ScreenErrorBoundary>}
          {/* Builder stays MOUNTED once first opened (hidden via display:none
              when inactive), so its solver results survive tab switches and a
              solve can finish in the background. The `h-full` wrapper keeps the
              definite-height chain BuilderScreen's internal scroll relies on. */}
          {builderMounted && (
            <div className="h-full" style={{ display: tab === "Optimizer" ? undefined : "none" }}>
              <ScreenErrorBoundary resetKey={tab}>
                <BuilderScreen active={tab === "Optimizer"} inventory={inv} game={game} userGeasLevels={userGeas} userCodexLevel={userCodex} heroPriority={heroPriority} heroFilters={heroFilters} onHeroFiltersChange={setHeroFilters} presetFilters={presetFilters} onPresetFiltersChange={setPresetFilters} presetRules={presetRules} excludedPieceUids={excludedPieces} worklistClaims={solverWorklistClaims} presetHolds={solverPresetHolds} worklistHeroUids={worklistHeroUids} onToggleExclude={toggleExclude} initialHeroUid={builderHero} initialPatch={builderPatch} onInitialHeroConsumed={() => { setBuilderHero(null); setBuilderPatch(null); }} onAfterEquip={() => void refreshInventory("Applied to snapshot")} applyBlockedReason={applyBlockedReason(steam)} onAddToWorklist={addToWorklist} workerCount={workerCount} topN={solverTopN} topK={solverTopK} heatmap={heatmap} compactCards={compactCards} resultRows={resultRows} onResultRowsChange={setResultRows} onNotify={notify} defaultReforgeMode={defaultReforgeMode} defaultRerollPotential={defaultRerollPotential} team={builderTeamContext} onTeamFiltersChange={setTeamMemberFilters} onUseForTeam={retainTeamBuild} onBackToTeams={backToTeams} onLeaveTeam={leaveTeam} onSolvingChange={setOptimizerSolving} solveBlocked={teamBuild.pass ? `${teamBuild.pass.teamName} is being built — wait for it or cancel it (Teams)` : null} onSolveEnd={(text) => { if (tab !== "Optimizer") notify(text); }} />
              </ScreenErrorBoundary>
            </div>
          )}
        </Suspense>
      </main>

      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      {!inv && (
        <div className="px-6 py-2 text-center text-[11px] text-zinc-400">
          Manual fallback:{" "}
          <input
            type="file"
            accept="application/json"
            multiple
            onChange={(e) => void onFiles(e.currentTarget)}
            className="text-[11px] text-zinc-400"
          />
        </div>
      )}
    </PageBackground>
  );
}
