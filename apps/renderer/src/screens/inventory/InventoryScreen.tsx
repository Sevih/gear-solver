import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import type { Character, GameData, Inventory, Lineup } from "@gear-solver/core";
import { jsonStringSet, useSessionState } from "../../hooks/usePersistedState.js";
import type { DesignRarity, SlotId } from "../../design/tokens.js";
import { toUiPiece, type UiPiece } from "../../design/adapter.js";
import type { QualityTier } from "../../lib/quality.js";
import { emptyFilters, FILTER_CODEC, FILTERS_STORAGE_KEY, TAB_SLOTS, matchesTab, matchesFilters, activeFilterCount, clearCriteria, CRITERIA, mainTokenOf, reachableTier, SCRAP_CATEGORIES, scopeSlots, strayCriteria, tabSlots, talismanEffectOf, type FilterState, type InvTab, type ScrapCategory } from "./filters.js";
import { withBetterReactors } from "../../lib/inventory/betterReactors.js";
import { isOffered, sortOut, type SortGroup } from "../../lib/inventory/sortOut.js";
import { chaosEffectPillText } from "../../lib/chaos/chaosFilter.js";
import { moduleEffectsOfClass } from "../../lib/chaos/chaosPrefs.js";
import { CHAOS_CLASS_LABEL } from "../../lib/chaos/chaosView.js";
import { withCopies } from "../../lib/inventory/copies.js";
import { pieceUses, storedUses, withNeverUsed, withUses } from "../../lib/inventory/pieceUses.js";
import { LINEUP_CONTENTS } from "../../lib/teams/gameTeams.js";
import { SortHeader, type FixedSortKey, type SortKey } from "./SortHeader.js";
import { ItemDetail } from "./ItemDetail.js";
import { SearchField } from "./SearchField.js";
import { SubTabBar, SlotBar } from "./InventoryTabs.js";
import { FilterButton, FilterModal } from "./FilterModal.js";
import { VirtualGearGrid } from "./VirtualGearGrid.js";
import { SortOutPanel } from "./SortOutPanel.js";
import { SortOutView, type SortKind } from "./SortOutView.js";
import { ScrapCard } from "./ScrapCard.js";
import { hasScrapFields, scrapValue } from "../../lib/inventory/scrapValue.js";
import { addAll, materialRows, pruneSelection, pruneShown, scrapScope, toggleSelection } from "../../lib/inventory/scrapCard.js";
import { scrapDefaultPresets } from "../../lib/storage/inventoryFilterPresets.js";
import { addRule, clampRuleIndex, defaultRules, offeredBy, offeredOn, removeRule, ruleLabel, rulesCodec, setRule, withBetterKept, type ScrapRules } from "../../lib/inventory/scrapRules.js";
import { passiveOfUiPiece } from "../../lib/singularityPassives.js";
import { cx } from "../../design/cx.js";

// The Scrap value card's selection, kept for the session as a list of uids.
const SELECTION_CODEC = jsonStringSet();

// Gear › Scrap's two lists of rules, what each opens on (session key empty) and
// the link puts back: one rule per Scrap default set (the category's
// built-in ones unless the user picked others with Use for Scrap).
const GEAR_RULES = { codec: rulesCodec("gear"), initial: () => defaultRules("gear") };
const SPECIAL_RULES = { codec: rulesCodec("special"), initial: () => defaultRules("special") };
const CATEGORY_LABEL: Record<ScrapCategory, string> = { gear: "Gear", special: "Special" };
const NO_FILTERS = emptyFilters();
const NO_SLOTS: ReadonlySet<SlotId> = new Set();
/** `set` with `s` in or out, the other way round. */
const toggled = (set: ReadonlySet<SlotId>, s: SlotId): Set<SlotId> => {
  const next = new Set(set);
  if (!next.delete(s)) next.add(s);
  return next;
};

// ── screen ──────────────────────────────────────────────────────────────

/** A drill-down request from Gear › Overview — clicking a quality tier /
 *  slot / armor set there opens Gear › Pieces pre-filtered to exactly that
 *  facet (filters reset first, so the result is the clean subset the number
 *  represented). One facet at a time. Or, from the Worklist, `pieceUid`: show
 *  that piece in the detail panel — the view is left as it is when the piece
 *  is visible in it, reset to the defaults (All, no filter) when the current
 *  tab or filters hide it. */
export interface InventoryDrill {
  quality?: QualityTier;
  slot?: SlotId;
  armorSet?: string;
  pieceUid?: string;
}

/** The view an Overview click (or a piece asked from elsewhere) replaced, to go
 *  back to: its tab and filters (`FILTER_CODEC`), and the filters put in their
 *  place, to tell a second click from a view changed since. */
interface ViewBefore {
  tab: InvTab;
  filters: string;
  drilled: string;
}

export interface InventoryScreenProps {
  inventory: Inventory | null;
  game: GameData | null;
  /** The lineups saved in the game, whose pieces "Not in a preset" keeps;
   *  null while they aren't all read. */
  lineups: readonly Lineup[] | null;
  /** The modes whose lineups the plugin never read (`lineupsNeverRead`): Scrap
   *  can offer their pieces, and says so. */
  lineupsNeverRead?: readonly string[];
  /** Pending drill from Gear › Overview — consumed once on change (filters replaced with
   *  the facet, tab reset to "all"), then `onDrillConsumed` clears it so a
   *  later plain visit doesn't re-apply a stale filter. */
  drill?: InventoryDrill | null;
  onDrillConsumed?: () => void;
  /** Account-global solver exclusions (App-owned) + a STABLE toggle handler
   *  (useCallback) so the memoized `GearTile`s don't re-render on every change. */
  excludedPieces?: Set<string>;
  onToggleExclude?: (uid: string) => void;
  /** Open the Builder on the shown piece's wearer (the card's portrait and
   *  "Optimize wearer →"). */
  onOptimizeWearer?: (heroUid: string) => void;
  /** Gear › Pieces (default) or Gear › Scrap: Scrap keeps its own filter
   *  rules, one list for Gear (`gs.gear.scrap.filters`) and one for Special
   *  Gear (`.specialFilters`); a piece shows when it matches any rule of its
   *  own category, and the active rule is the one the Filter modal
   *  edits, the SlotBar only filtering the view; the All tab shows both lists)
   *  and select mode (`gs.gear.scrap.selectMode`, on by default), and always
   *  shows the Scrap value card. Sub-tab, sort, piece shown and selection are
   *  shared by both. Estimates only: nothing here acts on the game. */
  mode?: "pieces" | "scrap";
}

export function InventoryScreen({ inventory, game, lineups, lineupsNeverRead = [], drill = null, onDrillConsumed, excludedPieces, onToggleExclude, onOptimizeWearer, mode = "pieces" }: InventoryScreenProps) {
  const scrapMode = mode === "scrap";
  // Session-scoped view state — filters / sort / sub-tab survive remounting on
  // a tab swap (sessionStorage) but reset to their defaults on the next app
  // launch, so each session starts from a clean inventory view rather than last
  // session's leftover sort+filters. The piece shown (`selectedId`) and the
  // Scrap value card's selection (+ its mode) too: the pieces no longer in the
  // inventory are dropped on the first render (below).
  // Pieces and Scrap each keep their filters and select mode; the view's
  // pair is the one in use.
  const [piecesF, setPiecesF] = useSessionState<FilterState>(FILTERS_STORAGE_KEY, emptyFilters, FILTER_CODEC);
  const [storedTab, setTabState] = useSessionState<InvTab>("gs.inv.tab", "all");
  // A tab of an older build (the Chaos tab, gone since its pieces joined
  // Special Gear) falls back to All.
  const tab: InvTab = Object.hasOwn(TAB_SLOTS, storedTab) ? storedTab : "all";
  // Scrap holds two lists of rules; `f` / `setF` there are the active rule, so
  // everything below edits one FilterState on both views. The tab says which
  // list, All keeping the one last used. A list may be empty: no active rule,
  // `f` at rest and nothing to edit.
  const [gearRules, setGearRules] = useSessionState<ScrapRules>("gs.gear.scrap.filters", GEAR_RULES.initial, GEAR_RULES.codec);
  const [specialRules, setSpecialRules] = useSessionState<ScrapRules>("gs.gear.scrap.specialFilters", SPECIAL_RULES.initial, SPECIAL_RULES.codec);
  const [gearRuleIdx, setGearRuleIdx] = useSessionState<number>("gs.gear.scrap.rule", 0);
  const [specialRuleIdx, setSpecialRuleIdx] = useSessionState<number>("gs.gear.scrap.specialRule", 0);
  const [storedCategory, setCategory] = useSessionState<ScrapCategory>("gs.gear.scrap.category", "gear");
  const allRules = useMemo(() => ({ gear: gearRules, special: specialRules }), [gearRules, specialRules]);
  const setRulesOf = { gear: setGearRules, special: setSpecialRules };
  const setRuleIdxOf = { gear: setGearRuleIdx, special: setSpecialRuleIdx };
  // On All, a list without a rule leaves the hand to the other.
  const kept: ScrapCategory = storedCategory === "special" ? "special" : "gear";
  const category: ScrapCategory = tab !== "all" ? tab : allRules[kept].length > 0 ? kept : kept === "gear" && specialRules.length > 0 ? "special" : "gear";
  const scrapRules = allRules[category];
  const storedRuleIdx = category === "gear" ? gearRuleIdx : specialRuleIdx;
  const ruleIdx = clampRuleIndex(storedRuleIdx, scrapRules.length);
  const scrapF = scrapRules[ruleIdx] ?? NO_FILTERS;
  const noRule = scrapMode && scrapRules.length === 0;
  // The slots the filters are about: the tab's, the active rule's category on Scrap.
  const view: InvTab = scrapMode ? category : tab;
  const viewSlots = tabSlots(view, scrapMode);
  const setScrapF = useCallback((next: SetStateAction<FilterState>) => {
    (category === "gear" ? setGearRules : setSpecialRules)((prev) => {
      const i = clampRuleIndex(storedRuleIdx, prev.length);
      const cur = prev[i];
      if (!cur) return prev;
      const value = typeof next === "function" ? next(cur) : next;
      return value === cur ? prev : setRule(prev, i, value);
    });
  }, [category, storedRuleIdx, setGearRules, setSpecialRules]);
  const f = scrapMode ? scrapF : piecesF;
  const setF = scrapMode ? setScrapF : setPiecesF;
  // Whether Scrap highlights the active rule's pieces (a click on its chip). A
  // visual aid only: neither the selection nor the Scrap value card reads it.
  // Off each time Scrap opens (Pieces is the same component) or the tab changes.
  const [ruleLit, setRuleLit] = useState(false);
  if (!scrapMode && ruleLit) setRuleLit(false);
  // Scrap's slot chips narrow what is shown, and only that: the rules, their
  // counts and what is stored never change with them (a rule's own slots are
  // set in its Filter window). They go with the view, like the highlight.
  const [scrapSlots, setScrapSlots] = useState<ReadonlySet<SlotId>>(NO_SLOTS);
  if (!scrapMode && scrapSlots.size > 0) setScrapSlots(NO_SLOTS);
  // Sort out (Pieces only) takes the place of the filters and the grid.
  const [sortOutOpen, setSortOutOpen] = useSessionState("gs.inv.sortOut", false);
  const [sortKind, setSortKind] = useSessionState<SortKind>("gs.inv.sortOutKind", "reactors");
  const [sortGroup, setSortGroup] = useSessionState<SortGroup>("gs.inv.sortOutGroup", "outclassed");
  const sorting = !scrapMode && sortOutOpen;
  const [sort, setSort] = useSessionState<SortKey>("gs.inv.sort", "enhance");
  const [dir, setDir] = useSessionState<"asc" | "desc">("gs.inv.dir", "desc");
  const [selectedId, setSelectedId] = useSessionState<string | null>("gs.inv.selected", null);
  const [selection, setSelection] = useSessionState<Set<string>>("gs.inv.selection", () => new Set(), SELECTION_CODEC);
  const [piecesSelectMode, setPiecesSelectMode] = useSessionState("gs.inv.selectMode", false);
  const [scrapSelectMode, setScrapSelectMode] = useSessionState("gs.gear.scrap.selectMode", true);
  // Scrap without the tables' scrap fields has no card to select for: a click
  // just shows the piece.
  const selectMode = scrapMode ? scrapSelectMode && !!game && hasScrapFields(game.equipment) : piecesSelectMode;
  const setSelectMode = scrapMode ? setScrapSelectMode : setPiecesSelectMode;
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [before, setBefore] = useSessionState<ViewBefore | null>("gs.inv.before", null);
  const [scrollTo, setScrollTo] = useState<string | null>(null);
  const onScrolled = useCallback(() => setScrollTo(null), []);
  // The slot bar's link names the Scrap default sets, re-read when the filter
  // modal (where they are set) opens or closes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const scrapDefaults = useMemo(() => (scrapMode ? { gear: scrapDefaultPresets("gear"), special: scrapDefaultPresets("special") } : null), [scrapMode, filterModalOpen]);

  // The grid's pieces, the Chaos reactors / modules among them (Special Gear).
  const stored = storedUses();
  const uses = useMemo(() => (inventory ? pieceUses(inventory, stored, lineups) : null), [inventory, stored, lineups]);
  const known = useMemo<UiPiece[]>(() => (inventory ? withCopies(withUses(inventory.gear.map((g) => toUiPiece(g, game)), uses)) : []), [inventory, game, uses]);
  const owned = useMemo(() => withNeverUsed(known, excludedPieces), [known, excludedPieces]);
  // Whether a Reactor is outclassed depends, on Scrap, on what the other rules offer.
  const ui = useMemo(() => (scrapMode ? withBetterKept(owned, specialRules) : withBetterReactors(owned)), [scrapMode, owned, specialRules]);
  // No inventory yet is not an empty one: until it loads, `ui` is empty and
  // every availability with it, so the auto-prune below waits for this flag.
  const inventoryReady = inventory !== null;
  // The filter last applied from the modal: the auto-prune leaves it whole
  // when the Apply itself changes the scope (a preset's slots, the switch to
  // All), so a value without a piece stays greyed in the modal, removable with
  // a click, instead of vanishing. A tab switch, a slot chip or a drill (the
  // user changing the scope by hand) drops it, and prunes as before; so does
  // any other filter taking its place (another Scrap rule, the other view).
  const appliedRef = useRef<FilterState | null>(null);

  // Tab buckets — counted off the raw inventory so the badge stays meaningful
  // when the user has narrowed the view with other filters.
  const tabCounts = useMemo<Record<InvTab, number>>(() => ({
    all:     ui.filter((p) => !scrapMode || p.slot !== "exclusive").length,
    gear:    ui.filter((p) => matchesTab(p, "gear")).length,
    special: ui.filter((p) => matchesTab(p, "special") && (!scrapMode || p.slot !== "exclusive")).length,
  }), [ui, scrapMode]);

  // Switching tab prunes any slot chip that doesn't belong to the new tab, and
  // any criterion that speaks of none of its slots — otherwise a "weapon" chip
  // or a Base rolls pattern set on Gear would silently zero out the grid when
  // the user switches to Special Gear. Scrap has a list of rules per tab: its
  // rules never change with it.
  const setTab = useCallback((next: InvTab) => {
    appliedRef.current = null;
    setTabState(next);
    if (!scrapMode) setSortOutOpen(false);
    setRuleLit(false);
    setScrapSlots(NO_SLOTS);
    if (scrapMode) return;
    setF((prev) => {
      const allowed = new Set(TAB_SLOTS[next]);
      const pruned = new Set([...prev.slots].filter((s) => allowed.has(s)));
      const next1 = pruned.size === prev.slots.size ? prev : { ...prev, slots: pruned };
      return clearCriteria(next1, strayCriteria(next1, scopeSlots(next, pruned)));
    });
  }, [scrapMode, setTabState, setSortOutOpen, setF]);

  // Consume an Overview drill-down: replace the filters with the single requested
  // facet (so the grid shows exactly the subset the clicked number counted),
  // reset to the "all" tab, drop any selection, then clear the request. A
  // piece drill (Worklist) shows the piece instead, touching the view only
  // when it hides the piece; an unknown uid (no inventory yet, piece gone)
  // changes nothing. The view replaced is kept for "Back to the previous
  // filters", a second drill in a row keeping the first one's.
  useEffect(() => {
    if (!drill) return;
    appliedRef.current = null;
    setSortOutOpen(false);
    const replaceView = (next: FilterState) => {
      const now = FILTER_CODEC.serialize!(f);
      const drilled = FILTER_CODEC.serialize!(next);
      if (before && tab === "all" && now === before.drilled) setBefore({ ...before, drilled });
      else setBefore(tab === "all" && f.slots.size === 0 && activeFilterCount(f) === 0 ? null : { tab, filters: now, drilled });
      setF(next);
      setTabState("all");
    };
    if (drill.pieceUid) {
      const p = ui.find((x) => x.id === drill.pieceUid);
      if (p) {
        if (!(matchesTab(p, tab) && matchesFilters(p, f))) replaceView(emptyFilters());
        setSelectedId(p.id);
        setScrollTo(p.id);
      }
      onDrillConsumed?.();
      return;
    }
    const next = emptyFilters();
    if (drill.quality) next.quality = new Set([drill.quality]);
    if (drill.slot) next.slots = new Set([drill.slot]);
    if (drill.armorSet) next.armorSets = new Set([drill.armorSet]);
    replaceView(next);
    setSelectedId(null);
    onDrillConsumed?.();
  }, [drill, ui, tab, f, before, setBefore, setF, setTabState, setSortOutOpen, setSelectedId, onDrillConsumed]);
  const backToBefore = () => {
    if (!before) return;
    const prev = FILTER_CODEC.deserialize!(before.filters);
    appliedRef.current = prev; // whole, like filters applied from the modal
    setF(prev);
    setTabState(before.tab);
    setBefore(null);
  };

  // Apply from the filter modal. A loaded filter preset may carry a slot the
  // current tab doesn't show (saved on another tab): the view switches to
  // All, so the SlotBar shows that chip instead of a grid emptied by an
  // invisible criterion.
  const applyFilters = useCallback((next: FilterState) => {
    appliedRef.current = next;
    setF(next);
    if (!scrapMode && [...next.slots].some((s) => !TAB_SLOTS[tab].includes(s))) setTabState("all");
  }, [scrapMode, tab, setF, setTabState]);

  // The search above the grid: one more criterion, the filter applied from the
  // modal stays whole under it.
  const search = useCallback((query: string) => {
    const next = { ...f, query };
    if (appliedRef.current === f) appliedRef.current = next;
    setF(next);
  }, [f, setF]);

  const toggleSlot = useCallback((s: SlotId) => {
    if (scrapMode) {
      setScrapSlots((prev) => toggled(prev, s));
      return;
    }
    appliedRef.current = null;
    setF((prev) => {
      const next = toggled(prev.slots, s);
      const f1 = { ...prev, slots: next };
      return clearCriteria(f1, strayCriteria(f1, scopeSlots(tab, next)));
    });
  }, [scrapMode, tab, setF]);

  // Index characters by uid once — every gear row resolves its `equippedBy`
  // against this map (was a linear `.find` per row × 100+ rows × every
  // selection/filter change).
  const charsByUid = useMemo(() => {
    const m = new Map<string, Character>();
    for (const c of inventory?.characters ?? []) m.set(c.uid, c);
    return m;
  }, [inventory]);

  // Sort out: computed on Pieces whatever its tab, for the count on its name.
  const sortedOut = useMemo(() => {
    if (scrapMode) return null;
    const cct = new Map(Object.entries(CHAOS_CLASS_LABEL).map(([id, name]) => [name, id]));
    return sortOut(owned, {
      effectsOf: (name) => (cct.has(name) ? moduleEffectsOfClass(game, cct.get(name)!) : []).map((e) => ({ effect: e.effect, text: chaosEffectPillText(e.desc, e.effect) })),
      heroName: (uid) => charsByUid.get(uid)?.name ?? null,
    });
  }, [scrapMode, owned, game, charsByUid]);

  // Scrap offers the union of its rules, each on its own category, and shows
  // those of the slots picked.
  const offered = useMemo(
    () => (sorting ? (sortedOut?.[sortKind] ?? []).filter((s) => isOffered(s.group)).map((s) => s.piece)
      : scrapMode ? offeredOn(ui, tab, allRules) : ui.filter((p) => matchesTab(p, tab) && matchesFilters(p, f))),
    [ui, tab, f, scrapMode, allRules, sorting, sortedOut, sortKind],
  );
  const filtered = useMemo(
    () => (scrapMode && scrapSlots.size > 0 ? offered.filter((p) => p.slot && scrapSlots.has(p.slot)) : offered),
    [scrapMode, scrapSlots, offered],
  );

  // How many pieces each Scrap rule offers, for its chip.
  const ruleCounts = useMemo(() => {
    if (!scrapMode) return null;
    const count = (c: ScrapCategory) => allRules[c].map((r) => ui.reduce((n, p) => n + Number(offeredBy(p, c, [r])), 0));
    return { gear: count("gear"), special: count("special") };
  }, [scrapMode, ui, allRules]);
  // The active rule's pieces while it is highlighted, so they follow its edits.
  const highlighted = useMemo(
    () => (scrapMode && ruleLit && !noRule ? new Set(filtered.filter((p) => offeredBy(p, category, [scrapF])).map((p) => p.id)) : undefined),
    [scrapMode, ruleLit, noRule, filtered, category, scrapF],
  );
  // Pieces matching the CURRENT view + slot filter, ignoring the main/sub
  // filter — used to compute which stat pills should appear in the Main /
  // Sub filter groups + the Sub-sort dropdown. We deliberately scope BEFORE
  // mains/subs so toggling a chip never makes the rest of the chips
  // disappear (only the higher-level navigation does).
  const scopedForStats = useMemo(() => ui.filter((p) => {
    if (!matchesTab(p, view) || (scrapMode && p.slot === "exclusive")) return false;
    if (f.slots.size > 0 && (!p.slot || !f.slots.has(p.slot))) return false;
    return true;
  }), [ui, view, scrapMode, f.slots]);

  // Filter-pill availability — which chips can possibly match in the current
  // scope, so the modal disables (or omits) chips that would zero out the grid.
  // Computed in ONE pass over `scopedForStats` (was 7 separate useMemos each
  // re-walking the same list; the quality one in particular ran a whole pass
  // on its own). Destructured below so every downstream consumer keeps its
  // individual `availableX` binding unchanged.
  const {
    availableMains, mainNames, availableSubs, availableArmorSets, availableClasses, availableTalismans,
    availableStars, availableRarities, availableQualities, availableReachable, availablePassives,
    availableChaosLines, availableChaosEffects,
  } = useMemo(() => {
    const mains = new Set<string>();
    // The game's words for an EE main against an element ("DMG Increase vs Fire").
    const names = new Map<string, string>();
    const talismans = new Set<string>();
    const subs = new Set<string>();
    // Armor 4-pc set IDs present in the scope, paired with their localized
    // name (from game.sets) for the pill labels.
    const armorSets = new Map<string, string>();
    // Class-restricted pieces — class name set (the modal maps name → icon).
    const classes = new Set<string>();
    // Star / Grade / Quality — pills outside these render disabled so the
    // player never picks a chip guaranteed to zero out the grid.
    const stars = new Set<number>();
    const rarities = new Set<DesignRarity>();
    const qualities = new Set<QualityTier>();
    const reachable = new Set<QualityTier>();
    // +15 passive families (Singularity option names) carried in the scope.
    const passives = new Set<string>();
    // Chaos reactor line tokens and module effects carried in the scope.
    const chaosLines = new Set<string>();
    const chaosEffects = new Set<string>();
    for (const p of scopedForStats) {
      for (const m of p.main) {
        mains.add(m.stat);
        const token = mainTokenOf(m);
        if (token === null) continue;
        mains.add(token);
        if (m.name) names.set(token, m.name);
      }
      const effect = talismanEffectOf(p);
      if (effect !== null) talismans.add(effect);
      for (const sub of p.subs) subs.add(sub.stat);
      if (p.armorSetId && !armorSets.has(p.armorSetId)) {
        const def = game?.sets?.[p.armorSetId];
        armorSets.set(p.armorSetId, def?.name ?? `Set #${p.armorSetId}`);
      }
      if (p.classLimit) classes.add(p.classLimit);
      stars.add(p.stars);
      rarities.add(p.rarity);
      if (p.quality) qualities.add(p.quality.tier);
      const rt = reachableTier(p);
      if (rt) reachable.add(rt);
      const passive = passiveOfUiPiece(p);
      if (passive) passives.add(passive.family);
      if (p.chaos) {
        for (const l of p.chaos.lines) chaosLines.add(l.token);
        if (p.chaos.effect) chaosEffects.add(p.chaos.effect);
      }
    }
    return {
      availableMains: mains, mainNames: names, availableTalismans: talismans, availableSubs: subs, availableArmorSets: armorSets,
      availableClasses: classes, availableStars: stars,
      availableRarities: rarities, availableQualities: qualities,
      availableReachable: reachable, availablePassives: passives,
      availableChaosLines: chaosLines, availableChaosEffects: chaosEffects,
    };
  }, [scopedForStats, game]);

  // Auto-prune any selection that becomes unavailable when the scope
  // narrows, so a chip the user can no longer see can't silently zero out
  // the grid. Runs whenever any availability set changes (tab / slot
  // toggle, or the inventory itself when capture updates). Skipped while an
  // Overview drill is pending: on mount both effects run in the same commit and
  // the availabilities here are still those of the tab and slots the drill
  // replaces — the prune runs on the next render, in the drill's own scope.
  // Skipped too until the inventory has loaded (a loaded empty one prunes),
  // and while the filter is the one applied from the modal (kept whole).
  // Never on Scrap: a rule that lost a criterion would offer more pieces than
  // it was written for ("5★ only" with no 5★ left would list every 6★).
  useEffect(() => {
    if (scrapMode || drill || !inventoryReady) return;
    setF((prev) => {
      // Still the filter applied from the modal: nothing to drop.
      if (prev === appliedRef.current) return prev;
      const nextMains = new Set([...prev.mains].filter((s) => availableMains.has(s)));
      const nextSubs = new Set([...prev.subs].filter((s) => availableSubs.has(s)));
      const nextArmorSets = new Set([...prev.armorSets].filter((id) => availableArmorSets.has(id)));
      const nextClasses = new Set([...prev.classes].filter((c) => availableClasses.has(c)));
      const nextTalismans = new Set([...prev.talismans].filter((e) => availableTalismans.has(e)));
      const nextStars = new Set([...prev.stars].filter((n) => availableStars.has(n)));
      const nextRarities = new Set([...prev.rarities].filter((r) => availableRarities.has(r)));
      const nextQuality = new Set([...prev.quality].filter((q) => availableQualities.has(q)));
      const nextReachable = new Set([...prev.reachable].filter((q) => availableReachable.has(q)));
      const nextPassives = new Set([...prev.passives].filter((fam) => availablePassives.has(fam)));
      const nextChaosLines = new Set([...prev.chaosLines].filter((t) => availableChaosLines.has(t)));
      const nextChaosEffects = new Set([...prev.chaosEffects].filter((e) => availableChaosEffects.has(e)));
      if (nextMains.size === prev.mains.size
        && nextSubs.size === prev.subs.size
        && nextArmorSets.size === prev.armorSets.size
        && nextClasses.size === prev.classes.size
        && nextTalismans.size === prev.talismans.size
        && nextStars.size === prev.stars.size
        && nextRarities.size === prev.rarities.size
        && nextQuality.size === prev.quality.size
        && nextReachable.size === prev.reachable.size
        && nextPassives.size === prev.passives.size
        && nextChaosLines.size === prev.chaosLines.size
        && nextChaosEffects.size === prev.chaosEffects.size) return prev;
      return {
        ...prev,
        mains: nextMains, subs: nextSubs, armorSets: nextArmorSets, classes: nextClasses, talismans: nextTalismans,
        stars: nextStars, rarities: nextRarities, quality: nextQuality,
        reachable: nextReachable, passives: nextPassives,
        chaosLines: nextChaosLines, chaosEffects: nextChaosEffects,
      };
    });
  }, [scrapMode, drill, inventoryReady, availableMains, availableSubs, availableArmorSets, availableClasses, availableTalismans, availableStars, availableRarities, availableQualities, availableReachable, availablePassives, availableChaosLines, availableChaosEffects, setF]);

  // Active criteria that speak of none of the slots shown (a filter set or a
  // Scrap rule brought them): no section of the modal shows them, the line above
  // the grid and the modal's own name them.
  const stray = useMemo(() => strayCriteria(f, scopeSlots(view, f.slots, scrapMode)), [f, view, scrapMode]);

  // Selected values without a piece in the scope — the pills the modal greys
  // ("No piece in the current view"), counted for the line above the grid.
  const unavailableCount = useMemo(() => {
    const missing = <T,>(selected: Set<T>, available: { has(v: T): boolean }) => [...selected].filter((v) => !available.has(v)).length;
    const g = clearCriteria(f, stray);
    return missing(g.mains, availableMains) + missing(g.subs, availableSubs)
      + missing(g.armorSets, availableArmorSets) + missing(g.classes, availableClasses)
      + missing(g.talismans, availableTalismans)
      + missing(g.stars, availableStars) + missing(g.rarities, availableRarities)
      + missing(g.quality, availableQualities) + missing(g.reachable, availableReachable)
      + missing(g.passives, availablePassives)
      + missing(g.chaosLines, availableChaosLines) + missing(g.chaosEffects, availableChaosEffects);
  }, [f, stray, availableMains, availableSubs, availableArmorSets, availableClasses, availableTalismans, availableStars, availableRarities, availableQualities, availableReachable, availablePassives, availableChaosLines, availableChaosEffects]);

  const sorted = useMemo(() => {
    const out = [...filtered];
    // Each piece's value is read once, not at every comparison.
    const subSortStat = sort.startsWith("sub:") ? sort.slice(4) : null;
    const subValue = (p: UiPiece) => {
      const s = p.subs.find((x) => x.stat === subSortStat);
      // Pieces without the requested sub get a 0 floor so they sink to the
      // bottom in desc (highest first) and float to the top in asc — same
      // behaviour as a missing stat being "least invested".
      return s ? parseFloat(s.value) : 0;
    };
    const subOf = subSortStat ? new Map(out.map((p) => [p.id, subValue(p)])) : null;
    out.sort((a, b) => {
      let cmp = 0;
      if (subOf) {
        cmp = subOf.get(a.id)! - subOf.get(b.id)!;
      } else switch (sort) {
        case "stars": cmp = a.stars - b.stars; break;
        // Default sort cascade: enhance (+N) → reforge (x/9) → tier (x/4) —
        // mirrors how the user mentally ranks an item (how much invested
        // first, then how well-rolled, then how broken-through).
        case "enhance":
          cmp = a.enhance - b.enhance;
          if (cmp === 0) cmp = a.reforge.n - b.reforge.n;
          if (cmp === 0) cmp = a.bt - b.bt;
          break;
        case "bt": cmp = a.bt - b.bt; break;
      }
      // Final tiebreak: ascended first (purple > gold).
      if (cmp === 0) cmp = Number(a.singularity) - Number(b.singularity);
      return dir === "desc" ? -cmp : cmp;
    });
    return out;
  }, [filtered, sort, dir]);

  // Derive from `ui` (the full list), NOT `sorted` — a filter that hides the
  // selected piece shouldn't silently blank its detail panel while
  // `selectedId` is still active. The memoized uid→piece map also drops the
  // per-render O(n) `.find`.
  const uiById = useMemo(() => {
    const m = new Map<string, UiPiece>();
    for (const p of ui) m.set(p.id, p);
    return m;
  }, [ui]);
  // One selection for both views. On Scrap, only what the rules offer on the open
  // tab can be priced (`scrapScope`): the rest stays selected, and the card says
  // how many it leaves out.
  // On Sort out, the free Chaos pieces, whatever their group.
  const selectable = useMemo(() => {
    const pieces = sorting ? (sortedOut ? [...sortedOut.reactors, ...sortedOut.modules] : []).filter((s) => s.group !== "protected").map((s) => s.piece) : scrapMode ? offered : null;
    return pieces ? new Map(pieces.map((p) => [p.id, p] as const)) : uiById;
  }, [sorting, sortedOut, scrapMode, offered, uiById]);
  const scope = useMemo(() => scrapScope(selection, filtered, selectable), [selection, filtered, selectable]);
  const selected = selectedId ? uiById.get(selectedId) ?? null : null;

  // The card's selection and the piece shown lose the pieces that left the
  // inventory (sold, dissolved, new capture), like the filters' auto-prune —
  // adjusted during render when the inventory changes rather than in an
  // effect, so the card never prices a stale id for one frame. Also on the
  // first render with an inventory: what the session kept from the last visit
  // may name pieces sold since.
  const [prunedFor, setPrunedFor] = useState<Map<string, UiPiece> | null>(null);
  if (inventory && prunedFor !== uiById) {
    setPrunedFor(uiById);
    setSelection((prev) => pruneSelection(prev, uiById));
    setSelectedId((cur) => pruneShown(cur, uiById));
  }

  const filterCount = activeFilterCount(f);
  // Every slot the filters keep is of the other category (a filter set loaded
  // into a Scrap rule): they show nothing.
  const offTab = f.slots.size > 0 && ![...f.slots].some((s) => viewSlots.includes(s));
  const scrapReady = !!game && hasScrapFields(game.equipment);
  const showScrap = scrapReady && (scrapMode || sorting || filterCount > 0 || selection.size > 0 || selectMode);

  // Scrap value card — the pieces of `scope`. Always shown on Scrap,
  // on Pieces once a filter or a selection exists. Older tables without the
  // scrap fields: no card (Scrap says why above the grid).
  const scrapCard = useMemo(() => {
    if (!showScrap || !game) return null;
    // With the gold of their Astral Prisms, which leave with them.
    const prismsOf = new Map((inventory?.gear ?? []).flatMap((g) => (g.prisms ? [[g.uid, g.prisms] as const] : [])));
    const withPrisms = scope.pieces.map((p) => ({ ...p, prisms: prismsOf.get(p.id) }));
    const scrap = scrapValue(withPrisms, game.equipment, game.items, game.chaosEquipment);
    return { scrap,
      // Sort out shows one group, the card prices every offered one of the list open (Reactors or Modules).
      label: sorting && scope.selected === 0 ? `${scope.pieces.length} offered` : scope.label, materials: materialRows(scrap, game.items) };
  }, [showScrap, game, inventory, scope, sorting]);

  // Stable handlers — referentially stable across selection changes (the
  // click handler changes with the mode only) so memoized `GearTile`s skip
  // re-renders when other tiles change.
  // A click shows the piece in the detail panel (a second click clears it);
  // in selection mode it also toggles the piece's selection and keeps it shown.
  const columnOpen = selected !== null || showScrap;
  const onSelect = useCallback((id: string) => {
    if (selectMode) {
      setSelection((prev) => toggleSelection(prev, id));
      setSelectedId(id);
    } else {
      setSelectedId((cur) => (cur === id ? null : id));
    }
    // The panel may open beside the grid, which then has fewer columns: the
    // piece clicked stays in view.
    if (!columnOpen) setScrollTo(id);
  }, [selectMode, columnOpen, setSelection, setSelectedId]);
  const onToggleSelect = useCallback((id: string) => {
    setSelection((prev) => toggleSelection(prev, id));
  }, [setSelection]);
  // Astral Prisms go with their piece: the "Select …" buttons leave those pieces
  // out, to be ticked one by one, and the card says how many.
  const [prismLeft, setPrismLeft] = useState<string[]>([]);
  const selectMany = useCallback((pieces: UiPiece[]) => {
    setSelection((prev) => addAll(prev, pieces.filter((p) => !p.prisms).map((p) => p.id)));
    setPrismLeft(pieces.filter((p) => p.prisms).map((p) => p.id));
  }, [setSelection]);
  const onTickMany = useCallback((pieces: UiPiece[], on: boolean) => {
    if (on) return selectMany(pieces);
    const ids = new Set(pieces.map((p) => p.id));
    setSelection((prev) => new Set([...prev].filter((id) => !ids.has(id))));
  }, [selectMany, setSelection]);
  const onSelectShown = useCallback(() => selectMany(filtered), [filtered, selectMany]);
  const onSelectExcluded = useCallback(() => {
    if (!excludedPieces) return;
    selectMany([...excludedPieces].flatMap((id) => selectable.get(id) ?? []));
  }, [excludedPieces, selectable, selectMany]);

  // Scrap's rule chips: pick the active rule, remove one, add an empty one
  // (made active, the modal opened on it). Back to the Scrap default: the rules
  // of the lists shown, the first active.
  const shownCategories = SCRAP_CATEGORIES.filter((c) => tab === "all" || tab === c);
  const pickScrapRule = (c: ScrapCategory, i: number) => {
    setCategory(c);
    setRuleIdxOf[c](i);
  };
  // A click on a chip also highlights the rule's pieces, a second one stops.
  const clickScrapRule = (c: ScrapCategory, i: number) => {
    setRuleLit(!(ruleLit && c === category && i === ruleIdx));
    pickScrapRule(c, i);
  };
  const addScrapRule = (c: ScrapCategory) => {
    setRulesOf[c]((prev) => addRule(prev, emptyFilters()));
    pickScrapRule(c, allRules[c].length);
    setRuleLit(false);
    setFilterModalOpen(true);
  };
  const removeScrapRule = (c: ScrapCategory, i: number) => {
    setRulesOf[c]((prev) => removeRule(prev, i));
    const active = clampRuleIndex(c === "gear" ? gearRuleIdx : specialRuleIdx, allRules[c].length);
    if (c === category && i === active) setRuleLit(false);
    if (i < active) setRuleIdxOf[c](active - 1);
    else if (i === active) setRuleIdxOf[c](Math.max(0, i - 1));
  };
  const resetScrapRules = () => {
    setRuleLit(false);
    for (const c of shownCategories) {
      setRulesOf[c](defaultRules(c));
      setRuleIdxOf[c](0);
    }
  };
  const shownDefaults = scrapDefaults ? shownCategories.flatMap((c) => scrapDefaults[c]) : [];
  const shownRuleCount = shownCategories.reduce((n, c) => n + allRules[c].length, 0);

  function toggleSort(k: FixedSortKey) {
    if (sort === k) setDir(dir === "desc" ? "asc" : "desc");
    else { setSort(k); setDir("desc"); }
  }

  /** Sub-stat picker handler — empty value reverts to the default sort.
   *  Picking a new stat starts at desc (highest tick value first), which
   *  matches the dominant "show me my best-rolled X pieces" use case. */
  function onSubSort(stat: string | null) {
    if (!stat) {
      setSort("enhance");
      setDir("desc");
      return;
    }
    const next: SortKey = `sub:${stat}`;
    if (sort === next) setDir(dir === "desc" ? "asc" : "desc");
    else { setSort(next); setDir("desc"); }
  }

  // GearScreen shows the first-capture steps while nothing is captured.
  if (!inventory) return null;

  // 2-column layout: [ItemDetail (once a piece is picked) + Scrap value card] | [tabs + slot bar + sort header + grid]. The old right-
  // side FilterPanel was replaced by a game-style modal triggered from the
  // SubTabBar's right slot — same source of truth (`f` + `setF`), just a
  // different surface.
  return (
    <div className="flex h-full min-h-0 flex-1 gap-3 px-4 py-3">
      {(selected || scrapCard) && <div className="flex w-80 shrink-0 flex-col gap-3 min-h-0">
        {selected && <div className="flex min-h-0 flex-1">
          {sorting ? (
            <SortOutPanel
              row={sortedOut && selectedId ? [...sortedOut.reactors, ...sortedOut.modules].find((r) => r.piece.id === selectedId) ?? null : null}
              selected={!!selectedId && selection.has(selectedId)}
              onToggleSelect={onToggleSelect}
            />
          ) : (
            <ItemDetail
              piece={selected}
              equippedChar={selected?.equippedBy ? charsByUid.get(selected.equippedBy) ?? null : null}
              game={game}
              excluded={selected ? (excludedPieces?.has(selected.id) ?? false) : false}
              onToggleExclude={onToggleExclude}
              onOptimizeWearer={onOptimizeWearer}
            />
          )}
        </div>}
        {scrapCard && (
          <ScrapCard
            scrap={scrapCard.scrap}
            label={scrapCard.label}
            materials={scrapCard.materials}
            selectMode={selectMode}
            selectedCount={scope.selected}
            hiddenCount={scrapMode ? scope.hidden : 0}
            notOfferedCount={scope.notOffered}
            prismSelected={scope.selected > 0 ? scope.pieces.filter((p) => p.prisms).length : 0}
            prismLeft={prismLeft.filter((id) => selectable.has(id) && !selection.has(id)).length}
            onToggleMode={sorting ? undefined : () => setSelectMode((m) => !m)}
            onSelectShown={sorting ? undefined : onSelectShown}
            onSelectExcluded={excludedPieces && !sorting ? onSelectExcluded : undefined}
            offeredOnly={scrapMode}
            onClear={() => { setSelection(new Set()); setPrismLeft([]); }}
          />
        )}
      </div>}
      <div className="min-w-0 flex-1 flex flex-col min-h-0">
        <div className="flex items-center justify-between">
          <SubTabBar
            tab={tab} setTab={setTab} counts={tabCounts}
            sortOut={scrapMode ? undefined : { active: sorting, count: sortedOut && [...sortedOut.reactors, ...sortedOut.modules].filter((s) => isOffered(s.group)).length, onOpen: () => setSortOutOpen(true) }}
          />
          {!scrapMode && !sorting && <SearchField value={f.query} onChange={search} className="ml-auto mr-2 w-64" />}
          {/* The search shows in its own field: not counted on the button. */}
          {!sorting && <FilterButton onClick={() => (noRule ? addScrapRule(category) : setFilterModalOpen(true))} count={filterCount - (!scrapMode && f.query.trim() ? 1 : 0)} />}
        </div>
        {sorting ? (
          <SortOutView
            sorted={sortedOut}
            unread={lineups
              ? "Your presets, teams or Worklist couldn't be read: nothing is sorted, a piece you use could be offered."
              : "The lineups saved in the game couldn't be read: nothing is sorted, a piece you use could be offered. Restart the app, or open the team screens of their modes in the game again (World Boss and Guild Raid only have one while they are running)."}
            kind={sortKind} onKind={(k) => { setSortKind(k); setSelectedId(null); }}
            group={sortGroup} onGroup={(g) => { setSortGroup(g); setSelectedId(null); }}
            selection={selection} onToggleSelect={onToggleSelect} onTickMany={onTickMany}
            selectedId={selectedId} onShow={setSelectedId}
            lineupsNeverRead={lineupsNeverRead}
          />
        ) : (<>
        <div className="flex items-center justify-between gap-3">
          {scrapMode && shownRuleCount === 0 ? <span /> : <SlotBar tab={tab} scrap={scrapMode} selected={scrapMode ? scrapSlots : f.slots} onToggle={toggleSlot} />}
          {shownDefaults.length > 0 && (
            <button
              type="button"
              onClick={resetScrapRules}
              title={`Back to the filters Gear › Scrap opens on${shownDefaults.map((d) => (d.title ? ` — ${d.title}` : "")).join("")}`}
              className="min-w-0 flex-1 text-right text-[12px] text-cyan-300 underline-offset-2 hover:underline"
            >
              {shownDefaults.map((d) => d.name).join(" + ")}
            </button>
          )}
        </div>
        {scrapMode && (
          <div className="flex flex-wrap items-center gap-1 pb-2">
            {shownCategories.flatMap((c) => allRules[c].map((r, i) => (
              <span
                key={`${c}${i}`}
                className={cx(
                  "inline-flex h-7 items-center rounded-md border text-[12px] font-medium transition-colors",
                  c === category && i === ruleIdx
                    ? highlighted ? "border-emerald-400 bg-emerald-500/30 text-emerald-100 ring-1 ring-emerald-400/60" : "border-cyan-400 bg-cyan-500/30 text-cyan-100 ring-1 ring-cyan-400/60"
                    : "border-white/7 bg-black/25 text-white hover:bg-white/10",
                )}
              >
                <button
                  type="button"
                  onClick={() => clickScrapRule(c, i)}
                  aria-current={c === category && i === ruleIdx}
                  aria-pressed={!!highlighted && c === category && i === ruleIdx}
                  title={c !== category || i !== ruleIdx ? "Highlight this rule's pieces, and edit it with Filter"
                    : highlighted ? "Stop highlighting. Filter edits this rule"
                    : "Highlight this rule's pieces. Filter edits this rule"}
                  className="h-full px-2"
                >
                  {`${tab === "all" ? `${CATEGORY_LABEL[c]} ` : ""}${i + 1} · ${ruleLabel(r)}`}
                  <span className="ml-1.5 text-[12px] opacity-70">{ruleCounts?.[c][i]}</span>
                </button>
                <button
                  type="button"
                  onClick={() => removeScrapRule(c, i)}
                  title="Remove this rule"
                  aria-label="Remove this rule"
                  className="h-full pr-2 pl-0.5 text-white/60 hover:text-white"
                >
                  ×
                </button>
              </span>
            )))}
            {shownCategories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => addScrapRule(c)}
                title={`Add a rule for ${c === "gear" ? "Gear" : "Special Gear"}: the grid shows the pieces matching any rule`}
                className="inline-flex h-7 items-center rounded-md border border-white/7 bg-black/25 px-2 text-[12px] font-medium text-white transition-colors hover:bg-white/10"
              >
                {tab === "all" ? `+ ${CATEGORY_LABEL[c]} rule` : "+ Rule"}
              </button>
            ))}
            {shownRuleCount > 1 && (
              <span className="ml-2 text-[12px] text-white/60">Pieces matching any rule</span>
            )}
          </div>
        )}
        {scrapMode && inventory && !uses && (
          <p role="alert" className="pb-2 text-[12.5px] text-amber-200">
            {lineups
              ? <>Your presets, teams or Worklist couldn&apos;t be read: the rules with &quot;Not in a preset&quot; offer nothing.</>
              : <>The lineups saved in the game couldn&apos;t be read: the rules with &quot;Not in a preset&quot; offer nothing. Restart the app, or open the team screens of their modes in the game again (World Boss and Guild Raid only have one while they are running).</>}
          </p>
        )}
        {scrapMode && uses && lineupsNeverRead.length > 0 && [...gearRules, ...specialRules].some((r) => r.notInPreset) && (
          <p className="pb-2 text-[12px] text-zinc-400">
            Lineups not read yet: {lineupsNeverRead.join(", ")}. Their pieces can be offered here until you open the mode&apos;s team screen in the game.
            {LINEUP_CONTENTS.some((c) => c.during && lineupsNeverRead.includes(c.name)) && " World Boss and Guild Raid only have one while they are running: until then, check the pieces you use there yourself."}
          </p>
        )}
        {scrapMode && !scrapReady && (
          <p className="pb-2 text-[12.5px] text-amber-200">
            The loaded game data has no scrap prices — sync game data in Settings › Data &amp; updates.
          </p>
        )}
        {scrapMode && shownRuleCount === 0 && (
          <p className="pb-2 text-[12.5px] text-white/70">
            No {tab === "special" ? "Special Gear " : tab === "gear" ? "Gear " : ""}rule: no piece is offered. Add one to list the pieces you want to sell or dissolve.
          </p>
        )}
        {!scrapMode && before && (
          <p className="flex items-center gap-2 pb-2 text-[12.5px]">
            <button type="button" onClick={backToBefore} className="text-cyan-300 underline-offset-2 hover:underline">← Back to the previous filters</button>
            <button type="button" onClick={() => setBefore(null)} aria-label="Forget the previous filters" title="Forget them" className="text-white/60 hover:text-white">×</button>
          </p>
        )}
        {offTab && (
          <p className="pb-2 text-[12.5px] text-amber-200">
            {scrapMode
              ? `This rule keeps none of the slots ${category === "gear" ? "Gear" : "Special Gear"}'s list offers: it shows nothing.`
              : "The filters keep slots this tab doesn't show."}
          </p>
        )}
        {!offTab && stray.length > 0 && (
          <p className="pb-2 text-[12.5px] text-amber-200">
            {stray.map((id) => CRITERIA[id].label).join(", ")}: active, but not for the slots shown.
            {/* A Scrap rule only loses a criterion from its own window. */}
            {!scrapMode && (
              <>
                {" "}
                <button type="button" onClick={() => setF((prev) => clearCriteria(prev, stray))} className="text-cyan-300 underline-offset-2 hover:underline">Remove</button>
              </>
            )}
          </p>
        )}
        {/* Not on Scrap: a standing rule waits for pieces, it isn't mistaken. */}
        {!scrapMode && inventoryReady && !offTab && unavailableCount > 0 && (
          <p className="pb-2 text-[12.5px] text-amber-200">
            {unavailableCount} {unavailableCount === 1 ? "filter" : "filters"} without an available piece
          </p>
        )}
        <SortHeader
          sort={sort} dir={dir} total={sorted.length} of={offered.length}
          onSort={toggleSort} onSubSort={onSubSort}
          availableSubs={availableSubs}
        />
        <VirtualGearGrid
          items={sorted}
          selectedId={selectedId}
          onSelect={onSelect}
          charsByUid={charsByUid}
          excludedPieces={excludedPieces}
          onToggleExclude={onToggleExclude}
          selection={scrapReady ? selection : undefined}
          onToggleSelect={scrapReady ? onToggleSelect : undefined}
          highlighted={highlighted}
          warnPrisms={scrapMode}
          scrollTo={scrollTo}
          onScrolled={onScrolled}
        />
        </>)}
      </div>
      <FilterModal
        open={filterModalOpen}
        onClose={() => setFilterModalOpen(false)}
        current={f}
        onApply={applyFilters}
        scrapMode={scrapMode}
        tab={view}
        availableMains={availableMains}
        mainNames={mainNames}
        availableTalismans={availableTalismans}
        availableSubs={availableSubs}
        availableArmorSets={availableArmorSets}
        availableClasses={availableClasses}
        availableStars={availableStars}
        availableRarities={availableRarities}
        availableQualities={availableQualities}
        availableReachable={availableReachable}
        availablePassives={availablePassives}
        availableChaosLines={availableChaosLines}
        availableChaosEffects={availableChaosEffects}
        armorSetName={(id) => game?.sets?.[id]?.name ?? `Set #${id}`}
        game={game}
      />
    </div>
  );
}
