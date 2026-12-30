/**
 * Presets screen — the in-game equipment presets, read-only. One card per
 * preset: its 7 pieces (EE never part of it), the heroes currently wearing it,
 * a reference hero (whose outfit the preset is) and the heroes associated with
 * it (who wear it as-is, tuned by their own EE). For each of them the preset is
 * scored on that hero (`lib/presets/evaluate.ts`); an associated hero is
 * compared to their best known outfit and flagged past the loss threshold
 * (set in this screen's header), and any hero overshooting the crit rate / penetration
 * cap (`presetOvercap`) is flagged. Each hero's line proposes the gems of their own EE that
 * score best with the outfit (`lib/presets/eeGems.ts`) and scores with them;
 * "+ Worklist" queues the outfit and those gems as the hero's entry,
 * "Optimize →" opens the Builder on the hero — on the reference hero's line,
 * "Optimize preset →" also sends the outfit's effects (required) and priority
 * substats from the outfit and outerpedia's reco (`lib/presets/optimize.ts`),
 * plus the sets checked in its set choice (the outfit's checked by default).
 *
 * The pieces are laid out like the game's equipment screen (`HERO_GRID`, 5 × 2
 * with the Chaos reactor and module), the EE cell showing the reference hero's
 * own EE, dimmed. On a wide window an
 * open card puts the pieces left of the hero lines.
 *
 * Cards come in the in-game editor's order (`presetRows`), always (sevih
 * 16/12: one order shown, the game's); the class chips filter them
 * (`presetClasses`, `filterPresets`). "Expand all" / "Collapse all" open or close every card,
 * in-game and local, filtered or not; a card toggled by hand since keeps its
 * own state (`cardOpen`). The chips, the last command and the cards toggled by
 * hand are view state: they survive a tab switch (sessionStorage,
 * `gs.presets.classFilter` / `.forced` / `.open`), not a relaunch.
 * The preset ranks — the order presets are processed in, not shown on the
 * cards — are edited in the « Re-optimize order » panel (⠿ drag, arrow
 * keys; `ReoptimizeOrderPanel`), unless they follow the order shown (default). App owns them (`gs.presets.rank`) and the
 * solver reads them through `presetHolds`: "Optimize preset →" never takes
 * the pieces of a better-ranked preset (no lock any more: sevih, 16/12 17:23). A
 * preset never offered a rank gets one in the in-game order, set by App on
 * import (`useRankDefaults`).
 *
 * Under them, the local presets (`lib/storage/localPresets.ts`, kept in GS
 * only): saved from a Builder result or copied from an in-game card ("Copy as
 * local preset"), most recent first, on the same card built from a synthetic
 * row (`localPresetRows`) — a "Local" badge, Rename and Delete in place of the
 * rank, lock and favorite, and their reference hero's line without the
 * associated heroes, the Worklist or "Optimize preset →". They hold no piece
 * for the solver (`presetHolds` reads the in-game presets only).
 *
 * Nothing is written to the game: the groups are local (`gs.presetHeroes`).
 * The priority is the one kept on the preset for its reference hero (once tuned
 * in the Builder, `presetFilters.ts`), else the one the Builder keeps for the hero (App's `heroFilters`,
 * live: a weight changed in the Builder shows here at the next render), else
 * the one of the hero's most recent saved build (`priorityOf`).
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { Character, GameData, GearPiece, GearSlot, Inventory, UserGeasLevels } from "@gear-solver/core";
import { effectiveCharacter } from "@gear-solver/core";
import { CharacterPortrait, SlotMini } from "../../design/EquipmentIcon.js";
import { GearCardBody } from "../../design/GearCard.js";
import { RichTooltip } from "../../design/RichTooltip.js";
import { Pill } from "../../design/Chips.js";
import { CyanButton } from "../../design/Shell.js";
import { cx } from "../../design/cx.js";
import { Stepper, stepBy } from "../../design/settings/SettingsControls.js";
import { toUiPiece } from "../../design/adapter.js";
import { toDesignSlot, toEngineSlot } from "../../design/tokens.js";
import { GearGrid } from "../../design/GearGrid.js";
import {
  presetOutfit, filterPresets, localPresetRows, presetClasses, presetGearClass, presetRows, unwearablePieces, type PresetPiece, type PresetRef, type PresetRow,
} from "../../lib/presets/presetRows.js";
import { CLASSES } from "../../lib/gear/overviewStats.js";
import {
  bestKnownFor, eeOf, evaluatePresetFor, heroBases, presetLoss, presetOvercap, withGearIndex, type PresetEvalContext,
} from "../../lib/presets/evaluate.js";
import { overcapText } from "../../lib/overcap.js";
import { bestEeGemsFor, eeGemLineKey, eeGemProposals, type EeGems } from "../../lib/presets/eeGems.js";
import { presetWorklistFor } from "../../lib/presets/presetWorklist.js";
import { pendingSetChoice, PRESET_KEPT_NOTE, presetOptimizeNote, presetOptimizePatch, setPlanLabel, withSetChoices, type BuilderPatch, type PendingSetChoice, type PresetOptimize } from "../../lib/presets/optimize.js";
import { presetQuality, presetRolls, type PresetRoll } from "../../lib/presets/presetQuality.js";
import { cardChoice, cardOpen, CHOICES_CODEC, forceCards, FORCED_CODEC, initialCardCommand, type CardChoices, type CardOpenCommand } from "../../lib/presets/cardOpen.js";
import { jsonStringSet, useSessionState } from "../../hooks/usePersistedState.js";
import type { PresetRank } from "../../lib/storage/presetPriority.js";
import { orderDiffers, reoptimizeOrderRows } from "../../lib/presets/reoptimizeOrder.js";
import { ReoptimizeOrderPanel } from "./ReoptimizeOrderPanel.js";
import { fetchRecoForHero, fetchRecoTwice } from "../../lib/reco/fetchReco.js";
import { talismanFamilyKeys } from "../../lib/reco/translateReco.js";
import { gemsText, worklistGem } from "../../lib/worklist/changes.js";
import type { WorklistEntry } from "../../lib/storage/worklist.js";
import { onBackupImported } from "../../lib/storage/transfer.js";
import {
  addPresetAssociated, presetHeroesFor, removePresetAssociated, setPresetReference,
  type PresetHeroesMap,
} from "../../lib/storage/presetHeroes.js";
import { loadSavedBuilds } from "../../lib/storage/savedBuilds.js";
import {
  addLocalPreset, LOCAL_PRESET_NAME_MAX, loadLocalPresets, localCopyOf, removeLocalPreset, renameLocalPreset, validLocalPresetName,
  type LocalPreset,
} from "../../lib/storage/localPresets.js";
import type { HeroFiltersMap } from "../../lib/storage/heroFilters.js";
import type { SolverFilters } from "../../lib/solver/builderFilters.js";
import { scoredContext } from "../../lib/presets/reoptimize.js";
import { presetFiltersKey, type PresetFiltersMap } from "../../lib/storage/presetFilters.js";
import type { PresetHolds } from "../../lib/presets/presetHolds.js";
import { associatedNeeds, type SharedLine } from "./associatedLine.js";
import { needsText } from "./needsText.js";
import { missedNeeds, needsOfHero } from "../../lib/presets/presetNeeds.js";
import { associatedGemsFor, presetGemsFor, type PresetGemsMap } from "../../lib/storage/presetGems.js";
import { effectivePriority, priorityOf } from "../../lib/heroPriority/weights.js";
import { rankOrder } from "../../lib/storage/rankPriority.js";
import { HeroPicker } from "../../design/HeroPicker.js";
import { displayNameOf } from "../../lib/heroes/heroName.js";
import { heroListOrder } from "../../lib/heroes/heroListOrder.js";
import type { HeroPriority } from "../../lib/storage/heroPriority.js";
import { SETTINGS, settingRange } from "../../lib/settings.js";
import { classMismatchReason, heroesElsewhere, heroesOnSeveral, presetReferences, reoptimizeEmptyReason, storedPresetRule, withPresetRule, type PresetRules } from "../../lib/presets/reoptimize.js";
import { defaultRuleOfClass, type PickRule } from "../../lib/solver/pickRule.js";
import { RulePicker } from "../../design/RulePicker.js";
import { ReoptimizeWindow, type ReoptimizeHook } from "./ReoptimizeWindow.js";
import { scrollOnDragOver } from "../../lib/ui/dragAutoScroll.js";
import { presetId } from "../../lib/presets/presetId.js";
import { numberedPresets, presetRefLabel } from "../../lib/presets/presetNumber.js";
import { PresetNumber, presetNumberTitle } from "./PresetNumber.js";
import { num } from "../../lib/format.js";

interface PresetsScreenProps {
  /** Preset to open and scroll to (`presetId`) — a name clicked in Heroes. */
  focusPreset?: number | null;
  /** Called once `focusPreset` is taken, so a later visit doesn't replay it. */
  onFocusConsumed?: () => void;
  inventory: Inventory | null;
  game: GameData | null;
  userGeasLevels: UserGeasLevels | null;
  userCodexLevel: number | null;
  /** Loss (percent) past which an associated hero's line turns orange. */
  lossWarnPct: number;
  /** Set that threshold (App's `presetLossWarn` setting, `lib/settings.ts`) —
   *  the stepper in the header. */
  onLossWarnChange: Dispatch<SetStateAction<number>>;
  /** Heroes with a queued worklist entry — "+ Worklist" then replaces it. */
  worklistHeroUids?: ReadonlySet<string>;
  /** Queue an entry (one per hero, App's `addToWorklist` — toast included). */
  onAddToWorklist?: (entry: WorklistEntry, note?: string) => void;
  /** pieceUid → claiming heroUid of the unapplied worklist entries (App's
   *  `solverWorklistClaims`, as Builder / Builds get it) — the EE gem pool
   *  leaves a free piece reserved for another hero out. */
  worklistClaims?: Readonly<Record<string, string>>;
  /** App's « Never use » pieces — their gems are never proposed for an EE. */
  excludedPieces?: ReadonlySet<string>;
  /** Builder filters kept per hero (App-owned, written by the Builder at every
   *  change) — the hero's priority is read from them first (`priorityOf`). */
  heroFilters: HeroFiltersMap;
  /** Filters kept per preset: its reference hero is scored with their priority,
   *  and "Optimize preset →" reopens on them. */
  presetFilters?: PresetFiltersMap;
  /** The gems kept per preset (`presetGems.ts`), and how to forget a preset's. */
  presetGems?: PresetGemsMap;
  /** What the in-game presets hold, for the EE gems proposed (App's). */
  presetHolds?: PresetHolds;
  onForgetGems?: (key: string) => void;
  /** App's hero ranks — order of the Reference / Associated pickers
   *  (`heroListOrder`: rank, then capture). */
  heroPriority: HeroPriority;
  /** The Re-optimize order is the preset order (`gs.presets.rankFollowsOrder`). */
  rankFollowsOrder: boolean;
  onRankFollowsOrderChange: (next: boolean) => void;
  /** The preset ranks in use (preset num → unique rank, `effectivePresetRank`)
   *  and App's setter of the player's own ones. */
  presetRank: PresetRank;
  onPresetRankChange: Dispatch<SetStateAction<PresetRank>>;
  /** Each preset's reference and associated heroes (App-owned,
   *  `gs.presetHeroes`: the hero ranks come from them) and App's setter. */
  presetHeroes: PresetHeroesMap;
  onPresetHeroesChange: Dispatch<SetStateAction<PresetHeroesMap>>;
  /** Each preset's rule for « Re-optimize presets » (App-owned,
   *  `gs.presets.rules`) and App's setter. */
  presetRules?: PresetRules;
  onPresetRulesChange?: Dispatch<SetStateAction<PresetRules>>;
  /** « Re-optimize presets » (App's `useReoptimizePresets`). */
  reoptimize?: ReoptimizeHook;
  /** Open the Builder on a hero (App's `setBuilderHero` + tab switch). */
  onOptimize?: (heroUid: string) => void;
  /** Open the Builder on a preset's reference hero with filters overlaid, the
   *  status line to show and the preset optimized ("Optimize preset →"). */
  onOptimizePreset?: (heroUid: string, patch: BuilderPatch["patch"], note: BuilderPatch["note"], preset: BuilderPatch["preset"]) => void;
}

/** How a hero line is scored — the hover text of the loss threshold. */
const LOSS_SCORE_TITLE = "Scores use the priority each hero has in the Optimizer (else their latest saved build's) with the EE gems proposed for them, in real rolls on both sides: a saved build is recomposed from its pieces as captured, with the gems it allocated. A line turns orange past this loss.";

/** Hover help of « Re-optimize presets ». */
const REOPTIMIZE_TITLE = "Solve again every in-game preset with a reference hero, as Optimize preset → does (the outfit's effects and sets, the hero's stat filters and +15 passives), by hero rank then preset rank; a preset never takes a piece of a preset solved before it, applied or skipped, nor of one ranked above it. Each preset gets the best result on its rule (Pick on the card). One preset at a time: Apply sends its new outfit to the Worklist at once, Skip keeps it as it is, Stop ends the pass.";


/** Same rounding as the Builder's results table. */
function fmtNum(v: number | null | undefined): string {
  if (v == null) return "—";
  return Math.abs(v) >= 100 ? num(Math.round(v)) : String(Math.round(v * 10) / 10);
}

interface HeroView {
  char: Character;
  name: string;
  displayCharId: number;
  cls: string | null;
  element: string | null;
}

const classLabel = (id: string): string | null => CLASSES.find((c) => c.id === id)?.label ?? null;

export function PresetsScreen({ focusPreset = null, onFocusConsumed, inventory, game, userGeasLevels, userCodexLevel, lossWarnPct, onLossWarnChange, worklistHeroUids, worklistClaims, excludedPieces, heroFilters, presetFilters, presetGems, presetHolds, onForgetGems, heroPriority, rankFollowsOrder, onRankFollowsOrderChange, presetRank, onPresetRankChange, presetHeroes, onPresetHeroesChange: setPresetHeroes, presetRules = {}, onPresetRulesChange, reoptimize, onAddToWorklist, onOptimize, onOptimizePreset }: PresetsScreenProps) {
  // Read once per mount — the screen remounts on every tab switch, so a build
  // saved in the Builder is picked up on the way back. The Builder's kept
  // filters come live from App (`heroFilters`).
  const [savedBuilds] = useState(loadSavedBuilds);
  // Local presets: each edit writes storage, then the list is read back; a
  // backup imported while the tab is open (Settings modal) reloads them.
  const [locals, setLocals] = useState<LocalPreset[]>(loadLocalPresets);
  useEffect(() => onBackupImported(() => {
    setLocals(loadLocalPresets());
  }), []);
  // View state, kept for the session (a tab switch remounts the screen).
  const [classFilter, setClassFilter] = useSessionState<Set<string>>("gs.presets.classFilter", () => new Set(), CLASS_FILTER_CODEC);
  // « Re-optimize order » panel, open or closed.
  const [orderOpen, setOrderOpen] = useState(false);
  // "Expand all" / "Collapse all": the last command, every card (in-game and
  // local, filtered or not) — a card opened or closed by hand since keeps it
  // (`choices`, by card key; a new command clears them).
  const [forced, setForced] = useSessionState<CardOpenCommand | null>("gs.presets.forced", initialCardCommand, FORCED_CODEC);
  const [choices, setChoices] = useSessionState<CardChoices>("gs.presets.open", {}, CHOICES_CODEC);
  const chooseOpen = useCallback((key: string, open: boolean) => {
    setChoices((c) => ({ ...c, [key]: open }));
  }, [setChoices]);

  const rows = useMemo(() => (inventory ? presetRows(inventory) : []), [inventory]);
  const numbered = useMemo(() => numberedPresets(rows.map(({ preset }) => ({ id: presetId(preset), name: preset.name }))), [rows]);
  const roster = useMemo(() => new Set(inventory?.characters.map((c) => c.uid) ?? []), [inventory]);
  // Hero picker order (Reference / Associated): rank, then capture — the
  // screen holds no CP for the whole roster.
  const pickerHeroes = useMemo(() => heroListOrder(inventory?.characters ?? [], { rank: heroPriority }), [inventory, heroPriority]);
  const heroes = useMemo(() => {
    const m = new Map<string, HeroView>();
    for (const c of inventory?.characters ?? []) {
      const { charId, def } = effectiveCharacter(c, game?.characters);
      m.set(c.uid, { char: c, name: displayNameOf(c, def), displayCharId: charId, cls: def?.cls ?? null, element: def?.element ?? null });
    }
    return m;
  }, [inventory, game]);
  const classOf = useCallback((uid: string) => heroes.get(uid)?.cls ?? null, [heroes]);
  // « Re-optimize presets » with nothing to solve: the button says why (F1).
  const reoptimizeEmpty = useMemo(
    () => reoptimizeEmptyReason(rows, presetHeroes, roster, classOf),
    [rows, presetHeroes, roster, classOf],
  );
  const evalCtx = useMemo<PresetEvalContext | null>(() => {
    if (!inventory) return null;
    const bases = heroBases(inventory, game, userGeasLevels, userCodexLevel, (uid) => priorityOf(uid, { heroFilters, savedBuilds }));
    // Indexed: the cards and the Re-optimize window read many outfits (R-160).
    return withGearIndex({ inventory, game, heroes: bases, savedBuilds, worklistClaims, excludedPieces, ...(presetHolds ? { presetHolds } : {}) });
  }, [inventory, game, userGeasLevels, userCodexLevel, heroFilters, savedBuilds, worklistClaims, excludedPieces, presetHolds]);
  // « Don't take from… » of each hero on each preset: the filters kept for it,
  // else the hero's own, as « Re-optimize presets » reads them.
  const ctx = useMemo<PresetEvalContext | null>(() => {
    if (!evalCtx) return null;
    const presetOf = new Map(rows.map((r) => [presetId(r.preset), r.preset]));
    return {
      ...evalCtx,
      excludedHeroesFor: (heroUid, num) => {
        const preset = num == null ? undefined : presetOf.get(num);
        return ((preset && presetFilters?.[presetFiltersKey(preset, heroUid)]) ?? heroFilters[heroUid])?.excludedHeroes;
      },
    };
  }, [evalCtx, rows, presetFilters, heroFilters]);
  const cards = useMemo(() => rows.map((row) => {
    const stored = presetHeroesFor(presetHeroes, presetId(row.preset), roster);
    return { row, stored, classes: presetClasses(row, stored, (uid) => heroes.get(uid)?.cls ?? null) };
  }), [rows, presetHeroes, roster, heroes]);
  // The EE gems proposed, best-ranked preset first: no copy on two cards.
  const eeProposals = useMemo(() => {
    if (!ctx || !inventory) return undefined;
    const references = presetReferences(rows, presetHeroes, inventory, game);
    const ranked = [...rows].sort((a, b) => rankOrder(presetRank, String(presetId(a.preset))) - rankOrder(presetRank, String(presetId(b.preset))));
    return eeGemProposals(ranked.flatMap((r) => {
      const id = presetId(r.preset);
      const reference = references.get(id);
      const heroUids = new Set([reference, ...(presetHeroes[String(id)]?.associatedUids ?? [])].filter((u) => u != null));
      const outfit = presetOutfit(r);
      const shared: SharedLine | null = reference ? { referenceUid: reference, kept: presetGemsFor(presetGems, r.preset, reference, [...r.presentPieces, eeOf(reference, ctx)]), filters: presetFilters?.[presetFiltersKey(r.preset, reference)] } : null;
      return [...heroUids].map((heroUid) => {
        const own = heroUid === reference ? null : shared;
        const priority = heroUid === reference ? effectivePriority(presetFilters?.[presetFiltersKey(r.preset, heroUid)]?.priority) : null;
        return {
          preset: id, heroUid, outfit, ctx: priority ? scoredContext(ctx, heroUid, priority) : ctx,
          kept: own ? !!associatedGemsFor(presetGems, r.preset, own.referenceUid, heroUid, eeOf(heroUid, ctx)) : !!presetGemsFor(presetGems, r.preset, heroUid, [eeOf(heroUid, ctx)])?.ee,
          ...(own ? { referenceUid: own.referenceUid, needs: (proposed) => associatedNeeds(own, proposed, outfit, ctx), ...(own.kept?.talisman ? { talisman: own.kept.talisman } : {}) } : {}),
        };
      });
    }));
  }, [ctx, inventory, game, rows, presetHeroes, presetRank, presetFilters, presetGems]);
  const references = useMemo(() => (inventory ? presetReferences(rows, presetHeroes, inventory, game) : undefined), [rows, presetHeroes, inventory, game]);
  const several = useMemo(() => (references ? heroesOnSeveral(rows, presetHeroes, references) : undefined), [rows, presetHeroes, references]);
  const shown = useMemo(() => filterPresets(cards, classFilter), [cards, classFilter]);
  // The preset asked for: its card opens, whatever the class filter hides, and
  // the list scrolls to it once it is rendered.
  const [focused, setFocused] = useState<number | null>(null);
  useEffect(() => {
    if (focusPreset == null) return;
    if (!shown.some((c) => presetId(c.row.preset) === focusPreset)) setClassFilter(new Set());
    chooseOpen(String(focusPreset), true);
    setFocused(focusPreset);
    onFocusConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusPreset]);
  useEffect(() => {
    if (focused == null) return;
    document.querySelector(`[data-preset-card="${focused}"]`)?.scrollIntoView({ block: "start" });
    const t = window.setTimeout(() => setFocused(null), 2500);
    return () => window.clearTimeout(t);
  }, [focused]);
  const orderRows = useMemo(
    () => reoptimizeOrderRows(rows, presetRank, presetHeroes, roster, classOf),
    [rows, presetRank, presetHeroes, roster, classOf],
  );
  // Said on the button too: the two orders can drift apart with the panel closed.
  const orderOff = !rankFollowsOrder && orderDiffers(orderRows, rows);
  // Local presets: same class filter, always in their own order (newest first).
  const localCards = useMemo(() => {
    if (!inventory) return [];
    const rowsOf = localPresetRows(locals, inventory);
    return rowsOf.map((row, i) => {
      const heroUid = locals[i]!.heroUid;
      const stored = { referenceUid: heroUid && roster.has(heroUid) ? heroUid : null, associatedUids: [] };
      return { row, stored, classes: presetClasses(row, stored, (uid) => heroes.get(uid)?.cls ?? null) };
    });
  }, [inventory, locals, roster, heroes]);
  const localShown = useMemo(() => filterPresets(localCards, classFilter), [localCards, classFilter]);
  const slotByUid = useMemo(() => new Map(inventory?.gear.map((g) => [g.uid, g.slot] as const) ?? []), [inventory]);
  const copyAsLocal = useCallback((row: PresetRow, heroUid: string | null): boolean => {
    const saved = addLocalPreset({ ...localCopyOf(row.preset, (uid) => slotByUid.get(uid)), heroUid });
    if (saved) setLocals(loadLocalPresets());
    return saved != null;
  }, [slotByUid]);
  const toggleClass = (id: string) => setClassFilter((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  if (!inventory || !ctx) {
    return <Empty title="No capture yet" subtitle="Install the capture plugin (Settings, top right) and play OUTERPLANE to the lobby: your in-game presets import by themselves." />;
  }
  if (rows.length === 0 && locals.length === 0) {
    return <Empty title="No presets" subtitle="This capture holds no equipment preset. Save one in-game, then reload." />;
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-3 px-6 pt-4 text-[11.5px]">
        <span className="font-mono uppercase tracking-wider text-zinc-400">Presets</span>
        {/* The loss threshold only — what a preset is, the game says (16/12).
         *  How a line is scored stays in the hover text. */}
        <span className="text-zinc-400" title={LOSS_SCORE_TITLE}>
          Orange past{" "}
          <span className="inline-flex align-middle" title={`${SETTINGS.presetLossWarn.help} ${settingRange("presetLossWarn")}`}>
            <Stepper
              value={lossWarnPct}
              onDec={() => onLossWarnChange(stepBy("presetLossWarn", -1))}
              onInc={() => onLossWarnChange(stepBy("presetLossWarn", 1))}
            />
          </span>{" "}
          % loss.
        </span>
        <div className="flex gap-1">
          {CLASSES.map((cl) => {
            const active = classFilter.has(cl.id);
            return (
              <button
                key={cl.id}
                type="button"
                onClick={() => toggleClass(cl.id)}
                title={cl.label}
                aria-pressed={active}
                className={cx(
                  "inline-flex h-6 w-6 items-center justify-center rounded-md border transition-colors",
                  active ? "border-cyan-400/40 bg-cyan-500/10" : "border-white/7 bg-black/25 opacity-55 hover:opacity-100",
                )}
              >
                <ClassIcon label={cl.label} />
              </button>
            );
          })}
        </div>
        <div className="inline-flex items-center gap-1">
          {([[true, "Expand all", "Open every preset card (in-game and local)"], [false, "Collapse all", "Close every preset card"]] as const).map(([open, label, title]) => (
            <button
              key={label}
              type="button"
              onClick={() => { setForced((f) => forceCards(f, open)); setChoices({}); }}
              title={title}
              className="inline-flex h-6 items-center rounded px-2 text-[11px] text-zinc-400 transition-colors hover:text-zinc-200"
            >{label}</button>
          ))}
        </div>
        {classFilter.size > 0 && (
          <button type="button" onClick={() => setClassFilter(new Set())} className="text-[11px] text-cyan-300 hover:text-cyan-200">Clear</button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {rows.length > 0 && (
            <button
              type="button"
              onClick={() => setOrderOpen((o) => !o)}
              aria-expanded={orderOpen}
              title={`The order presets are processed in — Re-optimize presets, and which preset Optimize preset → may take from.${orderOff ? " It is not your preset order: open to see it, or to follow the preset order." : ""}`}
              className={cx(
                "inline-flex h-7 items-center rounded-md border px-2 text-[11px] transition-colors",
                orderOff ? "border-amber-400/40 bg-amber-500/10 text-amber-200"
                  : orderOpen ? "border-cyan-400/40 bg-cyan-500/10 text-cyan-200" : "border-white/8 bg-white/3 text-zinc-400 hover:text-zinc-200",
              )}
            >Re-optimize order{orderOff ? " ≠ preset order" : ""}</button>
          )}
          {reoptimize && (
            <>
              {reoptimizeEmpty && reoptimize.pass == null && (
                <span className="text-[11px] italic text-zinc-400" data-reoptimize-empty="">{reoptimizeEmpty}</span>
              )}
              <span title={reoptimize.blocked ?? reoptimizeEmpty ?? REOPTIMIZE_TITLE}>
                <CyanButton
                  size="sm"
                  disabled={reoptimize.pass != null || reoptimize.blocked != null || reoptimizeEmpty != null}
                  onClick={() => { reoptimize.onClose(); reoptimize.onStart(); }}
                >Re-optimize presets</CyanButton>
              </span>
            </>
          )}
          <Pill tone="emerald">
            {rows.filter((r) => !r.empty).length} used · {rows.length} total{shown.length < rows.length ? ` · ${shown.length} shown` : ""}
          </Pill>
        </div>
      </div>
      {/* Dragging in Re-optimize order near an edge scrolls the tab. */}
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-6 pb-6 pt-3" onDragOver={scrollOnDragOver} data-drag-scroll="">
        {orderOpen && rows.length > 0 && (
          <ReoptimizeOrderPanel
            follows={rankFollowsOrder}
            onFollowsChange={onRankFollowsOrderChange}
            differs={orderOff}
            rows={orderRows}
            numbered={numbered}
            rank={presetRank}
            onRankChange={(next) => onPresetRankChange(next)}
            heroName={(uid) => heroes.get(uid)?.name ?? "Unknown hero"}
          />
        )}
        {reoptimize && (
          <ReoptimizeWindow
            key={reoptimize.runId}
            hook={reoptimize}
            game={game}
            hero={(uid) => heroes.get(uid) ?? null}
          />
        )}
        {rows.length === 0
          ? <span className="text-[11.5px] italic text-zinc-400">This capture holds no in-game preset.</span>
          : shown.length === 0 && <span className="text-[11.5px] italic text-zinc-400">No preset of the selected classes.</span>}
        {shown.map(({ row, stored, classes }) => (
          <PresetCard
            key={presetId(row.preset)}
            highlighted={focused === presetId(row.preset)}
            numbered={numbered}
            row={row}
            classes={classes}
            game={game}
            ctx={ctx}
            heroes={heroes}
            roster={pickerHeroes}
            stored={stored}
            lossWarnPct={lossWarnPct}
            forced={forced}
            choice={cardChoice(choices, String(presetId(row.preset)), forced)}
            onChoose={(open) => chooseOpen(String(presetId(row.preset)), open)}
            worklist={{ heroUids: worklistHeroUids, onAdd: onAddToWorklist }}
            onOptimize={onOptimize}
            onOptimizePreset={onOptimizePreset}
            presetFilters={presetFilters}
            presetGems={presetGems}
            several={several?.get(presetId(row.preset))}
            elsewhere={references && heroesElsewhere(presetId(row.preset), rows, presetHeroes, references)}
            eeProposals={eeProposals}
            onForgetGems={onForgetGems}
            rule={storedPresetRule(presetRules, presetId(row.preset))}
            onSetRule={onPresetRulesChange ? (rule) => onPresetRulesChange((r) => withPresetRule(r, presetId(row.preset), rule)) : undefined}
            onSetReference={(uid) => setPresetHeroes((m) => setPresetReference(m, presetId(row.preset), uid))}
            onAddAssociated={(uid) => setPresetHeroes((m) => addPresetAssociated(m, presetId(row.preset), uid))}
            onRemoveAssociated={(uid) => setPresetHeroes((m) => removePresetAssociated(m, presetId(row.preset), uid))}
            onCopyLocal={(heroUid) => copyAsLocal(row, heroUid)}
          />
        ))}

        <div className="mt-3 flex items-center gap-2 text-[11.5px]">
          <span className="font-mono uppercase tracking-wider text-zinc-400">Local presets</span>
          <Pill tone="neutral">{locals.length}{localShown.length < locals.length ? ` · ${localShown.length} shown` : ""}</Pill>
          <span className="text-zinc-400">Kept in GS only — nothing is sent to the game, and they keep no piece away from a solve.</span>
        </div>
        {locals.length === 0 ? (
          <span className="text-[11.5px] italic text-zinc-400">No local preset yet — save one from an Optimizer result (Save as local preset…) or copy an in-game preset.</span>
        ) : localShown.length === 0 && (
          <span className="text-[11.5px] italic text-zinc-400">No local preset of the selected classes.</span>
        )}
        {localShown.map(({ row, stored, classes }) => (
          <PresetCard
            key={row.localId}
            row={row}
            classes={classes}
            game={game}
            ctx={ctx}
            heroes={heroes}
            roster={pickerHeroes}
            stored={stored}
            lossWarnPct={lossWarnPct}
            forced={forced}
            choice={cardChoice(choices, row.localId!, forced)}
            onChoose={(open) => chooseOpen(row.localId!, open)}
            worklist={NO_WORKLIST}
            onOptimize={onOptimize}
            onSetReference={noop}
            onAddAssociated={noop}
            onRemoveAssociated={noop}
            local={{
              onRename: (name) => {
                const ok = renameLocalPreset(row.localId!, name);
                if (ok) setLocals(loadLocalPresets());
                return ok;
              },
              onDelete: () => {
                removeLocalPreset(row.localId!);
                setLocals(loadLocalPresets());
              },
            }}
          />
        ))}
      </div>
    </div>
  );
}

/** What a hero line needs to queue its entry. */
interface WorklistHook {
  heroUids?: ReadonlySet<string>;
  onAdd?: (entry: WorklistEntry, note?: string) => void;
}

// Session codecs of the view state: a stored value the screen no longer knows
// reads as the default.
const CLASS_FILTER_CODEC = jsonStringSet();

/** A local preset's card queues nothing. */
const NO_WORKLIST: WorklistHook = {};
const noop = () => {};

/** A local preset's card actions — set only on those cards. */
interface LocalActions {
  /** Rename; false when the name is refused (`validLocalPresetName`). */
  onRename: (name: string) => boolean;
  onDelete: () => void;
}

const NO_NUMBER: ReadonlySet<number> = new Set();

function PresetCard({
  row, classes, game, ctx, heroes, roster, stored, lossWarnPct, forced, choice, onChoose, worklist, onOptimize, onOptimizePreset, presetFilters, presetGems, onForgetGems,
  onSetReference, onAddAssociated, onRemoveAssociated,
  onCopyLocal, local, rule = null, onSetRule, highlighted = false, numbered = NO_NUMBER, several = [], elsewhere, eeProposals,
}: {
  /** `eeGemProposals` of the in-game cards. */
  eeProposals?: ReadonlyMap<string, EeGems | null>;
  /** Its heroes who are on other presets too, and which (`heroesOnSeveral`). */
  several?: ReadonlyArray<{ uid: string; others: PresetRef[] }>;
  /** The heroes of the other presets (`heroesElsewhere`): not offered as associated. */
  elsewhere?: ReadonlySet<string>;
  /** The presets whose number shows (`numberedPresets`). */
  numbered?: ReadonlySet<number>;
  /** Just opened from Heroes: its border says which card it is. */
  highlighted?: boolean;
  row: PresetRow;
  /** Raw `CCT_*` ids (`presetClasses`), empty when unknown. */
  classes: readonly string[];
  game: GameData | null;
  ctx: PresetEvalContext;
  heroes: ReadonlyMap<string, HeroView>;
  roster: Character[];
  stored: { referenceUid: string | null; associatedUids: string[] };
  lossWarnPct: number;
  /** The screen's last "Expand all" / "Collapse all" (`cardOpen`). */
  forced: CardOpenCommand | null;
  /** This card's own last click, kept by the screen (`cardChoice`). */
  choice: CardOpenCommand | null;
  onChoose: (open: boolean) => void;
  worklist: WorklistHook;
  onOptimize?: (heroUid: string) => void;
  onOptimizePreset?: (heroUid: string, patch: BuilderPatch["patch"], note: BuilderPatch["note"], preset: BuilderPatch["preset"]) => void;
  presetFilters?: PresetFiltersMap;
  presetGems?: PresetGemsMap;
  onForgetGems?: (key: string) => void;
  /** This preset's own rule for « Re-optimize presets » (null = the class
   *  default of its reference hero) and its setter; absent on a local card. */
  rule?: PickRule | null;
  onSetRule?: (rule: PickRule | null) => void;
  onSetReference: (uid: string | null) => void;
  onAddAssociated: (uid: string) => void;
  onRemoveAssociated: (uid: string) => void;
  /** In-game card: save its pieces as a local preset, the hero shown as its
   *  reference with them. False when nothing was saved. */
  onCopyLocal?: (heroUid: string | null) => boolean;
  /** Set on a local preset's card: no rank, favorite, associated heroes,
   *  Worklist or "Optimize preset →"; a "Local" badge, Rename and Delete. */
  local?: LocalActions;
}) {
  const { preset, pieces, wearerUids } = row;
  const open = cardOpen(forced, choice, !row.empty);
  const [copied, setCopied] = useState(false);
  // A unique current wearer is proposed as the reference until one is picked
  // (in-game presets only — a local preset keeps the hero it was saved with).
  // Only a hero of the preset's class (its weapon / accessory, sevih 16/12).
  const gearClass = local ? null : presetGearClass(row);
  const wearsIt = (uid: string) => unwearablePieces(row, heroes.get(uid)?.cls).length === 0;
  const suggested = !local && stored.referenceUid == null && wearerUids.length === 1 && wearsIt(wearerUids[0]!) ? wearerUids[0]! : null;
  const referenceUid = stored.referenceUid ?? suggested;
  const ee = referenceUid ? eeOf(referenceUid, ctx) : null;
  const eeInBag = ee != null && !ee.equippedBy;
  const referenceHeroes = gearClass ? roster.filter((c) => heroes.get(c.uid)?.cls === gearClass || c.uid === referenceUid) : roster;
  const mismatchOf = (uid: string) => (local ? null : classMismatchReason(row, heroes.get(uid)?.name ?? "This hero", heroes.get(uid)?.cls ?? null));
  const referenceMismatch = stored.referenceUid ? mismatchOf(stored.referenceUid) : null;
  const associatedUids = stored.associatedUids.filter((u) => u !== referenceUid);
  // Associated heroes: the same class rule as the reference (sevih 16/12), and on no other preset (30/12).
  const candidates = roster.filter((c) => c.uid !== referenceUid && !associatedUids.includes(c.uid) && !elsewhere?.has(c.uid) && (!gearClass || heroes.get(c.uid)?.cls === gearClass));
  const sharedWith = [...new Map(pieces.flatMap((p) => p.sharedWith).map((r) => [r.id, r])).values()];

  return (
    // No backdrop-filter on the card: it would make it a stacking context, and
    // the HeroPicker list (z-30) would then slide under the next card.
    <section
      data-preset-card={local ? undefined : presetId(preset)}
      className={cx("relative flex scroll-mt-2 flex-col gap-2.5 rounded-xl border bg-bg-elev-2 px-3 py-2.5", highlighted ? "border-cyan-400/60" : "border-white/7")}
    >
      <header className="flex flex-wrap items-center gap-2">
        {/* No rank on the card: it lives in « Re-optimize order ». */}
        {local && (
          <span className="shrink-0 rounded border border-cyan-400/40 bg-cyan-500/12 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-cyan-200" title="Kept in GS only — not an in-game preset">Local</span>
        )}
        <button
          type="button"
          onClick={() => onChoose(!open)}
          title={local ? undefined : presetNumberTitle(preset.num)}
          className="flex items-center gap-2 text-left"
          aria-expanded={open}
        >
          <span className={cx("inline-block text-[9px] text-zinc-400 transition-transform", open && "rotate-90")}>▸</span>
          {!local && <PresetNumber num={preset.num} shown={numbered.has(presetId(preset))} className="text-[11px] tabular-nums" />}
          {classes.map((id) => {
            const label = classLabel(id);
            return label ? <ClassIcon key={id} label={label} /> : null;
          })}
          <span className="font-display text-[13px] font-semibold text-white">{preset.name.trim() || "Unnamed preset"}</span>
          {preset.favorite && <span className="text-[12px] text-amber-300" title="Favorite in-game">★</span>}
        </button>
        {row.empty && <span className="text-[11px] italic text-zinc-400">Empty preset</span>}
        {wearerUids.length > 0 && (
          <div className="flex items-center gap-1">
            <span className="text-[11px] uppercase tracking-wider text-zinc-400">Worn by</span>
            {wearerUids.map((uid) => {
              const h = heroes.get(uid);
              return h ? <CharacterPortrait key={uid} charId={h.displayCharId} name={h.name} cls={h.cls} element={h.element} size={28} /> : null;
            })}
          </div>
        )}
        {local ? <LocalPresetActions name={preset.name} actions={local} /> : (
          <>
        {onCopyLocal && (
          <button
            type="button"
            onClick={() => { if (onCopyLocal(referenceUid)) setCopied(true); }}
            disabled={row.empty}
            title="Save this preset's pieces as a local preset (kept in GS only, listed under Local presets), with the hero shown as its reference. The EE is left out; the name is cut to 12 characters."
            className="ml-auto inline-flex h-7 items-center rounded-md border border-white/8 bg-white/3 px-2 text-[11px] text-zinc-400 transition-colors hover:text-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
          >{copied ? "Copied ✓" : "Copy as local preset"}</button>
        )}
        {/* As soon as the card has a reference — picked, or the unique current
         *  wearer the pass now takes (R-155). */}
        {onSetRule && referenceUid && (
          <RulePicker
            rule={rule}
            fallback={defaultRuleOfClass(heroes.get(referenceUid)?.cls)}
            onChange={onSetRule}
            label="How Re-optimize presets picks this preset's outfit"
            title="How Re-optimize presets picks this preset's outfit among the results: the best Damage, DPS, EHP or EHP × SPD, or the first by Score. By default, the one of the reference hero's class."
          />
        )}
          </>
        )}
      </header>

      {open && (
        <>
          {(row.missingCount > 0 || sharedWith.length > 0 || several.length > 0 || eeInBag) && (
            <div className="flex flex-col gap-1 rounded-md border border-amber-400/30 bg-amber-500/8 px-2 py-1 text-[11px] text-amber-100">
              {row.missingCount > 0 && (
                <span>{row.missingCount} piece{row.missingCount === 1 ? " is" : "s are"} no longer in your inventory — scores use the remaining pieces.</span>
              )}
              {sharedWith.length > 0 && (
                <span title={sharedWith.map((r) => `#${r.num} ${r.name}`.trim()).join(", ")}>
                  {row.sharedCount} piece{row.sharedCount === 1 ? "" : "s"} shared with {sharedWith.map((r) => presetRefLabel(r, numbered)).join(", ")} — two presets can't be worn at once.
                </span>
              )}
              {eeInBag && <span data-ee-not-worn="">{heroes.get(referenceUid!)?.name ?? "The hero"}'s EE isn't worn: equip it in the game. It is counted here.</span>}
              {several.map(({ uid, others }) => (
                <span key={uid} data-hero-several="" title="Their EE and its gems follow the best-ranked of these presets">
                  {heroes.get(uid)?.name ?? "A hero"} is also on {others.map((r) => presetRefLabel(r, numbered)).join(", ")} — keep each hero on one preset.
                </span>
              ))}
            </div>
          )}

          {/* Wide: pieces left of the hero lines; the lines keep a floor
              (R-151) and drop below the pieces when the row is too narrow. */}
          <div className="flex flex-col gap-2.5 xl:flex-row xl:flex-wrap xl:items-start xl:gap-4">
            <PresetPieces pieces={pieces} chaosPieces={row.chaosPieces} game={game} ee={ee} />
            <PresetSummary pieces={pieces} />

            {local ? (
              <div className="flex min-w-0 flex-1 flex-col gap-1.5 xl:min-w-[28rem]">
                <span className="text-[11px] uppercase tracking-wider text-zinc-400">Reference</span>
                {referenceUid
                  ? <HeroLine uid={referenceUid} row={row} ctx={ctx} heroes={heroes} lossWarnPct={lossWarnPct} worklist={worklist} onOptimize={onOptimize} reference />
                  : <span className="text-[11.5px] italic text-zinc-400">No reference hero — saved without one, or no longer in your roster.</span>}
              </div>
            ) : (
            <div className="flex min-w-0 flex-1 flex-col gap-2.5 xl:min-w-[28rem]">
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-20 text-[11px] uppercase tracking-wider text-zinc-400">Reference</span>
                  <div className="w-56">
                    <HeroPicker mode="single" heroes={referenceHeroes} game={game} value={referenceUid} onChange={onSetReference} />
                  </div>
                  {suggested && <span className="text-[11.5px] italic text-zinc-400">current wearer</span>}
                  {stored.referenceUid && (
                    <button type="button" onClick={() => onSetReference(null)} className="text-[11px] text-cyan-300 hover:text-cyan-200">Clear</button>
                  )}
                </div>
                {referenceMismatch && (
                  <span className="text-[11px] text-amber-200" data-reference-mismatch="">{referenceMismatch} — pick a hero of its class.</span>
                )}
                {referenceUid && <HeroLine key={referenceUid} uid={referenceUid} row={row} ctx={ctx} eeProposals={eeProposals} heroes={heroes} lossWarnPct={lossWarnPct} worklist={worklist} onOptimize={onOptimize} onOptimizePreset={onOptimizePreset} kept={presetFilters?.[presetFiltersKey(row.preset, referenceUid)]} presetGems={presetGems} onForgetGems={onForgetGems} reference nameAbove />}
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-20 text-[11px] uppercase tracking-wider text-zinc-400">Associated</span>
                  <div className="w-56">
                    <HeroPicker mode="single" heroes={candidates} game={game} value={null} onChange={(uid) => { if (uid) onAddAssociated(uid); }} />
                  </div>
                  {associatedUids.length === 0 && <span className="text-[11.5px] italic text-zinc-400">Add the heroes who will share this preset</span>}
                </div>
                {associatedUids.map((uid) => {
                  const mismatch = mismatchOf(uid);
                  return (
                    <Fragment key={uid}>
                      {mismatch && <span className="text-[11px] text-amber-200" data-associated-mismatch="">{mismatch} — remove it, or pick a hero of its class.</span>}
                      <HeroLine uid={uid} row={row} ctx={ctx} eeProposals={eeProposals} heroes={heroes} lossWarnPct={lossWarnPct} worklist={worklist} onOptimize={onOptimize} referenceUid={referenceUid} kept={referenceUid ? presetFilters?.[presetFiltersKey(row.preset, referenceUid)] : undefined} presetGems={presetGems} onRemove={() => onRemoveAssociated(uid)} />
                    </Fragment>
                  );
                })}
              </div>
            </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** Rename (inline field, 12 characters) and Delete (one more click: the button
 *  turns into "Delete?") on a local preset's card. */
function LocalPresetActions({ name, actions }: { name: string; actions: LocalActions }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const valid = draft != null ? validLocalPresetName(draft) : null;
  const submit = () => {
    if (valid && actions.onRename(valid)) setDraft(null);
  };
  return (
    <div className="ml-auto flex items-center gap-1.5">
      {draft != null ? (
        <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <input
            autoFocus
            value={draft}
            maxLength={LOCAL_PRESET_NAME_MAX}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") setDraft(null); }}
            aria-label="Local preset name"
            className="h-7 w-32 rounded-md border border-white/8 bg-black/30 px-1.5 text-[11px] text-white focus:border-cyan-400/40 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!valid}
            className="inline-flex h-7 items-center rounded-md border border-cyan-400/40 bg-cyan-500/15 px-2 text-[11px] text-cyan-100 hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >Save</button>
          <button type="button" onClick={() => setDraft(null)} className="px-1 text-[11px] text-zinc-400 hover:text-zinc-200">Cancel</button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setDraft(name)}
          title={`Rename (${LOCAL_PRESET_NAME_MAX} characters max, the in-game limit)`}
          className="inline-flex h-7 items-center rounded-md border border-white/8 bg-white/3 px-2 text-[11px] text-zinc-400 transition-colors hover:text-zinc-200"
        >Rename</button>
      )}
      <button
        type="button"
        onClick={() => { if (confirm) actions.onDelete(); else setConfirm(true); }}
        onBlur={() => setConfirm(false)}
        title={confirm ? "Click again to delete this local preset" : "Delete this local preset"}
        className={cx(
          "inline-flex h-7 items-center rounded-md border px-2 text-[11px] transition-colors",
          confirm ? "border-rose-400/50 bg-rose-500/15 text-rose-200" : "border-white/8 bg-white/3 text-zinc-400 hover:text-rose-300",
        )}
      >{confirm ? "Delete?" : "Delete"}</button>
    </div>
  );
}

/** The EE isn't part of the preset (`PRESET_SLOTS`): its cell in the game's
 *  equipment grid (`HERO_GRID`) shows the reference hero's own. */
const EE_NOTE = "EE isn't part of a preset — each hero keeps their own";

/** The preset's pieces on the game's 5 × 2 grid (`GearGrid`), its Chaos
 *  reactor and module included, the existing tile + hover detail per piece, flagged
 *  when missing from the inventory or shared with another preset; `ee` (the
 *  reference hero's) dimmed in the EE cell. Pieces
 *  of unknown slot follow the grid. Nothing under the tiles (16/12): the
 *  hover detail tells the mains and the set. */
function PresetPieces({ pieces, chaosPieces = [], game, ee }: { pieces: PresetPiece[]; chaosPieces?: PresetPiece[]; game: GameData | null; ee: GearPiece | null }) {
  const bySlot = new Map([...pieces, ...chaosPieces].filter((p) => p.slot).map((p) => [p.slot!, p]));
  const unknown = pieces.filter((p) => !p.slot);
  const cell = (key: string, slot: string, p: PresetPiece | null) => {
    const ui = p?.piece ? toUiPiece(p.piece, game) : null;
    const tile = <SlotMini slot={slot} piece={ui?.iconPiece ?? null} size={55} lock />;
    return (
      <div key={key} className="flex w-16 flex-col items-center gap-0.5">
        <div className={cx("relative rounded-lg", p?.missing && "ring-1 ring-rose-400/60", p && p.sharedWith.length > 0 && "ring-1 ring-amber-400/60")}>
          {ui ? <RichTooltip placement="right" className="cursor-help" content={<GearCardBody piece={ui} game={game} effects="card" inTooltip />}>{tile}</RichTooltip> : tile}
          {p?.missing && <Badge tone="rose" title="This piece is no longer in your inventory">missing</Badge>}
          {p && !p.missing && p.sharedWith.length > 0 && (
            <Badge tone="amber" title={`Shared with ${p.sharedWith.map((r) => `#${r.num} ${r.name}`).join(", ")}`}>shared</Badge>
          )}
        </div>
      </div>
    );
  };
  const eeCell = () => {
    const ui = ee ? toUiPiece(ee, game) : null;
    const tile = <SlotMini slot="exclusive" piece={ui?.iconPiece ?? null} size={55} lock />;
    return (
      <div key="exclusive" className="flex w-16 flex-col items-center gap-0.5 opacity-60">
        {ui ? (
          <RichTooltip
            placement="right"
            className="cursor-help"
            content={<div className="flex flex-col gap-1.5"><span className="text-[11px] italic text-zinc-300">{EE_NOTE}</span><GearCardBody piece={ui} game={game} effects="card" inTooltip /></div>}
          >{tile}</RichTooltip>
        ) : <div title={EE_NOTE}>{tile}</div>}
      </div>
    );
  };
  return (
    <div className="flex shrink-0 flex-col gap-2">
      <GearGrid gap="gap-2" cell={(d) => {
        const s = toEngineSlot(d);
        return s === "exclusive" ? eeCell() : cell(s, toDesignSlot(s) ?? s, bySlot.get(s) ?? null);
      }} />
      {unknown.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {unknown.map((p) => cell(p.uid, "weapon", p))}
        </div>
      )}
    </div>
  );
}

const slotLabel = (slot: GearSlot): string => slot.charAt(0).toUpperCase() + slot.slice(1);

/** One letter per slot ("–" without a +15 roll), colored like the game's
 *  grade; the title names each slot's option. */
function RollGrades({ rolls }: { rolls: PresetRoll[] }) {
  const title = rolls
    .map((r) => (r.grade ? `${slotLabel(r.slot)} ${r.grade}${r.name ? ` (${r.name})` : ""}` : `${slotLabel(r.slot)}: no +15 roll`))
    .join(" · ");
  return (
    <span title={title}>
      {rolls.map((r, i) => (
        <Fragment key={r.slot}>
          {i > 0 && " / "}
          <span style={r.color ? { color: r.color } : undefined}>{r.grade ?? "–"}</span>
        </Fragment>
      ))}
    </span>
  );
}

/** Quality of the preset out of 6 × 23, then the +15 grades of its weapon /
 *  accessory and of its four armor pieces (`presetQuality`, `presetRolls`) —
 *  a column between the pieces and the hero lines. */
function PresetSummary({ pieces }: { pieces: PresetPiece[] }) {
  const q = presetQuality(pieces);
  const rolls = presetRolls(pieces);
  return (
    <div className="flex w-max shrink-0 flex-col gap-0.5">
      <Metric
        label="Quality"
        value={q.counted === 0 ? "—" : `${q.current} / ${q.max}`}
        title={`Sum of the six pieces' rolled ticks vs 6 × 23 (ascended + fully reforged). Cap for the current investment: ${q.investedMax}.`}
      />
      <Metric label="Offensive" value={<RollGrades rolls={rolls.offensive} />} />
      <Metric label="Defensive" value={<RollGrades rolls={rolls.defensive} />} />
    </div>
  );
}

function Badge({ tone, title, children }: { tone: "rose" | "amber"; title: string; children: string }) {
  return (
    <span
      title={title}
      className={cx(
        "pointer-events-none absolute -top-1.5 left-1/2 -translate-x-1/2 rounded px-1 text-[8.5px] font-semibold uppercase tracking-wider",
        tone === "rose" ? "bg-rose-500/90 text-white" : "bg-amber-500/90 text-black",
      )}
    >{children}</span>
  );
}

/** Hover help of a hero line's metrics. */
const SCORE_TITLE = "Sum of the final stats weighted by this hero's Optimizer priority (the Optimizer's own score). \"—\" when no priority is set.";
const DMG_TITLE = "Expected damage of the strongest skill hit vs a DEF 2000 target, crit-weighted, PEN included.";
const DMGS_TITLE = "Dmg × SPD at the rotation's average factor per turn.";

/** One hero of the preset — the EE gems proposed for them, the preset's score
 *  (with those gems) and offensive ratings on them; for an associated hero,
 *  the loss against their best known outfit; a badge per capped stat the
 *  outfit overshoots (orange line from `OVERCAP_WARN_PTS` of waste); "+ Worklist" for both, then
 *  "Optimize preset →" for the reference hero, "Optimize →" for the others. */
function HeroLine({
  uid, row, ctx: heroCtx, heroes, lossWarnPct, worklist, onOptimize, onOptimizePreset, kept, presetGems, onForgetGems, eeProposals, reference = false, referenceUid = null, nameAbove = false, onRemove,
}: {
  /** `eeGemProposals` of the in-game cards. */
  eeProposals?: ReadonlyMap<string, EeGems | null>;
  uid: string;
  row: PresetRow;
  ctx: PresetEvalContext;
  heroes: ReadonlyMap<string, HeroView>;
  lossWarnPct: number;
  worklist: WorklistHook;
  onOptimize?: (heroUid: string) => void;
  onOptimizePreset?: (heroUid: string, patch: BuilderPatch["patch"], note: BuilderPatch["note"], preset: BuilderPatch["preset"]) => void;
  /** The Optimizer filters kept for this hero on this preset. */
  kept?: SolverFilters;
  /** The gems kept per preset (`presetGems.ts`): this hero's, on this one, count
   *  in place of the socketed ones. */
  presetGems?: PresetGemsMap;
  onForgetGems?: (key: string) => void;
  reference?: boolean;
  /** The hero's name is already shown right above (the in-game card's
   *  Reference HeroPicker): portrait only. */
  nameAbove?: boolean;
  /** An associated hero's line: the preset's reference hero. */
  referenceUid?: string | null;
  onRemove?: () => void;
}) {
  const h = heroes.get(uid);
  // Tuned on this preset: scored with that priority, not the hero's own.
  const keptPriority = reference ? effectivePriority(kept?.priority) : null;
  const ctx = useMemo(() => (keptPriority ? scoredContext(heroCtx, uid, keptPriority) : heroCtx), [heroCtx, uid, keptPriority]);
  // Its Chaos pieces included, as Re-optimize presets reads it (R-592).
  const outfit = useMemo(() => presetOutfit(row), [row]);
  // An associated hero's line: the preset's reference, and what it asks of them.
  const shared = useMemo((): SharedLine | null => (reference || !referenceUid ? null : {
    referenceUid, kept: presetGemsFor(presetGems, row.preset, referenceUid, [...row.presentPieces, eeOf(referenceUid, heroCtx)]), filters: kept,
  }), [reference, referenceUid, presetGems, row, heroCtx, kept]);
  const { eeGems, needs } = useMemo(() => {
    const num = row.localId ? null : presetId(row.preset);
    const proposalFor = (heroUid: string) => (num == null ? undefined : eeProposals?.get(eeGemLineKey(num, heroUid)));
    const asked = shared ? associatedNeeds(shared, proposalFor(shared.referenceUid) ?? null, outfit, heroCtx) : [];
    const proposed = proposalFor(uid);
    return {
      needs: asked,
      eeGems: proposed !== undefined ? proposed : bestEeGemsFor(uid, outfit, ctx, num, { needs: asked, ...(shared ? { referenceUid: shared.referenceUid } : {}), ...(shared?.kept?.talisman ? { talisman: shared.kept.talisman } : {}) }),
    };
  }, [uid, outfit, ctx, heroCtx, row, eeProposals, shared]);
  const keptGems = useMemo(() => {
    if (reference || !shared) return presetGemsFor(presetGems, row.preset, uid, [...row.presentPieces, eeOf(uid, ctx)]);
    const ee = associatedGemsFor(presetGems, row.preset, shared.referenceUid, uid, eeOf(uid, ctx));
    const talisman = shared.kept?.talisman;
    return ee || talisman ? { ...(talisman ? { talisman } : {}), ...(ee ? { ee } : {}) } : null;
  }, [presetGems, row, uid, ctx, reference, shared]);
  // The gems kept for the preset, else the EE's proposed ones.
  const gems = useMemo(() => (keptGems ? { ...keptGems, ...(!keptGems.ee && eeGems ? { ee: eeGems.ee } : {}) } : eeGems), [keptGems, eeGems]);
  const evalPreset = useMemo(() => evaluatePresetFor(uid, outfit, ctx, gems), [uid, outfit, ctx, gems]);
  const asSocketed = useMemo(() => (gems ? evaluatePresetFor(uid, outfit, ctx) : null), [uid, outfit, ctx, gems]);
  const best = useMemo(() => (reference ? null : bestKnownFor(uid, ctx)), [uid, ctx, reference]);
  const missed = useMemo(() => { const own = ctx.heroes.get(uid); return own ? missedNeeds(needsOfHero(needs, own), evalPreset) : []; }, [needs, evalPreset, ctx, uid]);
  const overcap = useMemo(() => presetOvercap(evalPreset, asSocketed), [evalPreset, asSocketed]);
  const queued = useMemo(() => presetWorklistFor(uid, row, gems, ctx.inventory, ctx.game), [uid, row, gems, ctx]);
  // The line's hero while it is mounted — a reco answering after the
  // reference changed or the card went away is dropped.
  const liveUid = useRef<string | null>(uid);
  useEffect(() => {
    liveUid.current = uid;
    return () => { liveUid.current = null; };
  }, [uid]);
  const [optimizing, setOptimizing] = useState(false);
  // "Optimize preset →" waiting for the set choice (only when there is one),
  // with the hero and outfit it was made for: a new reference or a changed
  // outfit (new snapshot) closes it, never sending one hero's reco to another.
  const [pending, setPending] = useState<PendingSetChoice<PresetRow> | null>(null);
  const setChoice = pendingSetChoice(pending, uid, row);
  if (!h) return null;
  const canOptimizePreset = reference && !!onOptimizePreset && !!ctx.game;
  const optimizePreset = async () => {
    const game = ctx.game;
    if (!onOptimizePreset || !game) return;
    setOptimizing(true);
    const r = await fetchRecoForHero(uid, h.char.charId, () => liveUid.current, fetchRecoTwice);
    setOptimizing(false);
    if (r === null) return;
    const result = presetOptimizePatch({
      pieces: outfit,
      reco: r.status === "ok" ? r.reco : null,
      recoFailed: r.status === "error",
      game,
      talismanFamily: talismanFamilyKeys(game.equipment),
    });
    if (result.setChoices.length > 0) setPending({ r: result, uid, row });
    else sendOptimize(result);
  };
  const sendOptimize = (result: PresetOptimize) => {
    setPending(null);
    onOptimizePreset?.(uid, result.patch, presetOptimizeNote(result, ctx.game?.sets), row.preset);
  };
  const openKept = () => {
    setPending(null);
    onOptimizePreset?.(uid, null, PRESET_KEPT_NOTE, row.preset);
  };
  const fromSaved = !keptPriority && ctx.heroes.get(uid)?.prioritySource === "saved";
  const gemNames = (keptGems?.ee ? null : eeGems)?.ee.filter((id) => id).map((id) => worklistGem(id, ctx.game).name) ?? [];
  const socketedScore = asSocketed?.score != null && fmtNum(asSocketed.score) !== fmtNum(evalPreset?.score) ? fmtNum(asSocketed.score) : null;
  const replaces = worklist.heroUids?.has(uid) ?? false;
  const addToWorklist = () => {
    if (!worklist.onAdd || queued.changes.length === 0) return;
    worklist.onAdd({
      id: crypto.randomUUID(),
      heroUid: uid,
      heroName: h.name,
      charId: h.displayCharId,
      mode: "preset",
      cp: null,
      upg: queued.upg,
      changes: queued.changes,
      createdAt: Date.now(),
    }, queued.missing > 0 ? `${queued.missing} preset piece${queued.missing === 1 ? "" : "s"} not in your inventory, left out` : undefined);
  };
  const loss = best ? presetLoss(evalPreset?.score ?? null, best.score) : null;
  const lossPct = loss != null ? Math.round(loss * 100) : null;
  const warn = lossPct != null && lossPct > lossWarnPct;
  const vs = best?.source === "saved" ? "saved build" : "loadout";
  const lossTitle = `Best known: score ${fmtNum(best?.score)} (${vs}), in real rolls on both sides — ${
    best?.source === "saved"
      ? "the saved build recomposed from its pieces as captured, with the gems it allocated"
      : "no saved build, or one of its pieces is no longer in your inventory"
  }`;
  return (
    <div className={cx(
      "flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border px-2 py-1.5",
      warn || overcap.some((o) => o.warn) ? "border-orange-400/50 bg-orange-500/10" : "border-white/6 bg-black/20",
    )}>
      <div className={cx("flex items-center gap-2", !nameAbove && "w-56")}>
        <CharacterPortrait charId={h.displayCharId} name={h.name} cls={h.cls} element={h.element} size={32} />
        {!nameAbove && <span className="truncate text-[12px] text-white">{h.name}</span>}
      </div>
      {!evalPreset ? (
        <span className="text-[11px] italic text-zinc-400">Stats unavailable for this hero (missing game data).</span>
      ) : (
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-6 gap-y-1">
          <Metric label="Score" value={evalPreset.score == null ? "—" : fmtNum(evalPreset.score)} title={SCORE_TITLE} />
          {socketedScore && <span className="font-mono text-[11.5px] tabular-nums text-zinc-400" title="Score with the gems as socketed today">({socketedScore} as socketed)</span>}
          <Metric label="Dmg" value={fmtNum(evalPreset.ratings.dmg)} title={DMG_TITLE} />
          <Metric label="DmgS" value={fmtNum(evalPreset.ratings.dmgs)} title={DMGS_TITLE} />
          {evalPreset.score == null ? (
            <span className="text-[11px] text-zinc-300">no priority set for {h.name} — set one in the Optimizer</span>
          ) : !reference && (
            lossPct == null ? (
              <span className="text-[11px] text-zinc-400">no score to compare against</span>
            ) : warn ? (
              <span className="text-[11.5px] font-medium text-orange-200" title={lossTitle}>{h.name} loses {lossPct} % vs their {vs}</span>
            ) : (
              <span className="font-mono text-[11px] tabular-nums text-zinc-300" title={lossTitle}>
                {lossPct > 0 ? `−${lossPct}` : `+${-lossPct}`} % vs {vs}
              </span>
            )
          )}
          {fromSaved && <span className="text-[11.5px] italic text-zinc-400" title="No Optimizer priority kept for this hero — scored with the priority their most recent saved build was solved with">priority from saved build</span>}
          {overcap.map((o) => (
            <span
              key={o.key}
              title={`${o.fromGems ? "Further over the cap with the proposed EE gems than as socketed. " : ""}Overflow past the cap is dead weight — it could go to another stat.`}
              className={cx(
                "rounded-md border px-1.5 py-0.5 text-[11px]",
                o.warn ? "border-orange-400/50 bg-orange-500/15 text-orange-200" : "border-amber-400/40 bg-amber-500/10 text-amber-200",
              )}
            >{overcapText(o)}</span>
          ))}
        </div>
      )}
      {worklist.onAdd && (
        <button
          type="button"
          onClick={addToWorklist}
          disabled={queued.changes.length === 0}
          title={queued.changes.length === 0
            ? `${h.name} already wears this preset with these EE gems`
            : replaces ? `Replace ${h.name}'s worklist entry with this preset` : `Queue this preset and the EE gems for ${h.name}`}
          className="ml-auto rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] text-cyan-200 hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-40"
        >+ Worklist</button>
      )}
      {canOptimizePreset ? (
        <>
          {kept && (
            <button
              type="button"
              onClick={() => void optimizePreset()}
              disabled={optimizing || setChoice != null}
              title="Replace the filters and priority you set on this preset with its own effects and sets and the outerpedia reco"
              className={cx("text-[11px] text-cyan-300 hover:text-cyan-200 disabled:opacity-40", !worklist.onAdd && "ml-auto")}
            >{optimizing ? "Fetching…" : "Start over"}</button>
          )}
          <CyanButton
            size="sm"
            className={cx(!worklist.onAdd && !kept && "ml-auto")}
            disabled={optimizing || setChoice != null}
            onClick={() => { if (kept) openKept(); else void optimizePreset(); }}
          >
            {optimizing && !kept ? "Fetching…" : "Optimize preset →"}
          </CyanButton>
        </>
      ) : onOptimize && (
        <CyanButton size="sm" className={cx(!worklist.onAdd && "ml-auto")} onClick={() => onOptimize(uid)}>Optimize →</CyanButton>
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          title={`Remove ${h.name} from this preset`}
          className={cx("grid h-6 w-6 place-items-center rounded-md border border-white/7 bg-black/40 text-[11px] text-white hover:bg-black/60", !worklist.onAdd && !onOptimize && !canOptimizePreset && "ml-auto")}
        >✕</button>
      )}
      {setChoice && (
        <SetChoicePanel
          choice={setChoice}
          sets={ctx.game?.sets}
          onChange={(r) => setPending({ r, uid, row })}
          onGo={() => sendOptimize(setChoice)}
          onCancel={() => setPending(null)}
        />
      )}
      {evalPreset && keptGems && (reference || keptGems.ee) && (
        <span className="flex basis-full flex-wrap items-baseline gap-x-2 pl-10 text-[11px] text-zinc-300" data-preset-gems="" title="Kept in the app when you applied its new outfit in Re-optimize presets: the game keeps no gems in a preset. They count here, and + Worklist queues them">
          <span className="text-[9px] uppercase tracking-wider text-cyan-300">Preset gems:</span>
          <span>{([["Talisman", reference ? keptGems.talisman : undefined], ["EE", keptGems.ee]] as const).flatMap(([slot, ids]) => (ids ? [`${slot}: ${gemsText(ids, ctx.game)}`] : [])).join(" · ")}</span>
          {onForgetGems && <button type="button" onClick={() => onForgetGems(presetFiltersKey(row.preset, uid))} title="Go back to the gems as socketed" className="text-cyan-300 hover:text-cyan-200">Forget</button>}
        </span>
      )}
      {missed.length > 0 && (
        <span className="basis-full pl-10 text-[11px] text-amber-200" data-preset-needs="" title="What the preset asks: the stat minimums of its filters, and the CHC its reference hero reaches with this outfit. The gems on offer for this hero's EE don't get there">
          Still short: {needsText(missed)}
        </span>
      )}
      {evalPreset && gemNames.length > 0 && (
        <span className="basis-full pl-10 text-[11px] text-zinc-300" title={`The gems of their own EE that ${reference ? "score best with this preset" : "reach what the preset asks — the stat minimums of its filters, its reference's CHC — then score best"} — the Talisman's stay as they are (part of the preset). Picked among all the gems you own, except those a preset ranked above holds, those on heroes in this preset's "Don't take from…", and those on "Never use" pieces`}>
          <span className="text-[9px] uppercase tracking-wider text-zinc-400">EE gems:</span> {gemNames.join(", ")}
        </span>
      )}
    </div>
  );
}

/** "Optimize preset →" set choice: the outfit's sets (checked) and the reco's
 *  plans; the checked ones are required in the Builder (any one of them),
 *  none = sets open. */
function SetChoicePanel({ choice, sets, onChange, onGo, onCancel }: {
  choice: PresetOptimize;
  sets: GameData["sets"] | undefined;
  onChange: (next: PresetOptimize) => void;
  onGo: () => void;
  onCancel: () => void;
}) {
  const from = (c: PresetOptimize["setChoices"][number]) =>
    c.sources.map((src) => (src === "preset" ? "preset" : `reco "${choice.build ?? ""}"`)).join(" + ");
  const toggle = (i: number) => onChange(withSetChoices(choice, choice.setChoices.map((c, j) => (j === i ? !c.checked : c.checked))));
  const checked = choice.setChoices.filter((c) => c.checked).length;
  return (
    <div className="flex basis-full flex-wrap items-center gap-x-4 gap-y-1 pl-10 text-[11px] text-zinc-300" role="group" aria-label="Sets to require">
      <span className="text-[9px] uppercase tracking-wider text-zinc-400" title="Checked sets are required in the Optimizer (any one of them when several are checked); none checked leaves the sets open">Sets to require:</span>
      {choice.setChoices.map((c, i) => (
        <label key={i} className="flex cursor-pointer items-center gap-1.5">
          <input type="checkbox" checked={c.checked} onChange={() => toggle(i)} className="accent-cyan-400" />
          <span className="text-white">{setPlanLabel(c.plan, sets)}</span>
          <span className="text-zinc-400">({from(c)})</span>
        </label>
      ))}
      <span className="ml-auto flex items-center gap-2">
        <span className="text-zinc-400">{checked === 0 ? "sets open" : checked === 1 ? "required" : "any one required"}</span>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-white/7 bg-black/40 px-2 py-0.5 text-[11px] text-white hover:bg-black/60"
        >Cancel</button>
        <CyanButton size="sm" onClick={onGo}>Optimize →</CyanButton>
      </span>
    </div>
  );
}

/** Same class icon as the Builds tab's chips. */
function ClassIcon({ label }: { label: string }) {
  return (
    <img
      src={`/img/ui/class/IG_Turn_Class_${label}.webp`}
      alt={label}
      title={label}
      className="h-4 w-4 object-contain"
      loading="lazy"
      draggable={false}
    />
  );
}

/** Fixed minimum width so the metrics line up from one hero line to the next;
 *  `title` = hover help (help cursor). */
function Metric({ label, value, title }: { label: string; value: ReactNode; title?: string }) {
  return (
    <span title={title} className={cx("flex min-w-24 items-baseline gap-1 font-mono text-[11.5px] tabular-nums", title && "cursor-help")}>
      <span className="text-[9px] uppercase tracking-wider text-zinc-400">{label}</span>
      <span className="text-white">{value}</span>
    </span>
  );
}

function Empty({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-24 text-center">
      <h2 className="font-display text-[18px] font-semibold text-zinc-100">{title}</h2>
      <p className="max-w-sm text-[12.5px] leading-relaxed text-zinc-400">{subtitle}</p>
    </div>
  );
}
