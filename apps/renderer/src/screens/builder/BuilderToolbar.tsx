/**
 * Builder toolbar — hero picker, Score | CP mode and Solve, the priority
 * banner, quick toggles and the popover buttons that open the filter panels.
 */
import type { LaunchBuffs } from "../../lib/launchBonus.js";
import { TARGET_MODES, targetInForce, targetMode, type TargetChoice, type TargetHero, type TargetHeroDef } from "../../lib/solver/target.js";
import { TargetPanel, targetLabel } from "./TargetPanel.js";
import { ContextPanel, contextCount } from "./ContextPanel.js";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Dispatch, type ReactNode } from "react";
import type { GameData, Inventory } from "@gear-solver/core";
import { effectiveCharacter } from "@gear-solver/core";
import { CharacterPortrait } from "../../design/EquipmentIcon.js";
import { cx } from "../../design/cx.js";
import type { DmgSkillInfo } from "../../lib/dmgSkill.js";
import type { ReforgeMode } from "../../lib/solver/engine.js";
import type { SolveMode } from "../../lib/solver/types.js";
import { sheetBuffsOf } from "../../lib/solver/givenBuffs.js";
import { filterDefaults, passivePickCount, type SolverAction, type SolverFilters } from "../../lib/solver/builderFilters.js";
import type { PassiveGroup } from "../../lib/singularityPassives.js";
import type { ArmorSetEntry, PassiveEntry } from "./catalogs.js";
import { displayNameOf } from "../../lib/heroes/heroName.js";
import { HeroPicker } from "../../design/HeroPicker.js";
import { OptionsPanel } from "./OptionsPanel.js";
import { StatFiltersPanel } from "./StatFiltersPanel.js";
import { RatingFiltersPanel } from "./RatingFiltersPanel.js";
import { SubstatPriorityPanel } from "./SubstatPriorityPanel.js";
import { SetsPanel } from "./SetsPanel.js";
import { UniqueGearPanel } from "./UniqueGearPanel.js";
import { uniqueGearPickCount, type UniqueColumnCatalog } from "./uniqueGear.js";
import type { ChaosRanks } from "../../lib/chaos/chaosPanel.js";
import { PassivesPanel } from "./PassivesPanel.js";
import { ChaosPanel } from "./ChaosPanel.js";
import { EmptySlotsPanel } from "./EmptySlotsPanel.js";
import { useClickOutside } from "./useClickOutside.js";
import { REFORGE_MODES } from "../../lib/solver/reforge.js";
import { PriorityBanner, type PriorityBannerState } from "./PriorityBanner.js";
import { settingDefault } from "../../lib/settings.js";
import { usePersistedState } from "../../hooks/usePersistedState.js";
import { heroCannotCrit } from "../../lib/solver/noCrit.js";
import { CaretIcon, CloseIcon } from "../../design/Icons.js";

/* ─────────────────────────────────────────────────────────────────────────
 * Builder toolbar — Direction B (toolbar + popovers). A slim top bar carries
 * the always-needed controls (hero · Score | CP · Solve · two quick toggles);
 * the heavier filters live behind labeled popovers with active-count badges,
 * so the results table below can run near edge-to-edge. Each popover reuses
 * the existing panel components verbatim — only the layout/chrome is new.
 * ───────────────────────────────────────────────────────────────────────── */
export function BuilderToolbar({
  heroes, game, heroClass = null, selectedUid, onSelect,
  armorSets, uniqueGear = [], passiveCatalog, chaosAvailable, chaosOwned, onLoadChaosReco,
  filters, dispatch,
  defaultReforgeMode = settingDefault("reforgeMode"), defaultRerollPotential = settingDefault("rerollPotential"),
  solving, canSolve, solveBlocked = null, solveMode, setSolveMode, onSolve, onCancelSolve, recoLoading,
  priorityBanner, onLoadReco, onUseCp,
  canFilter, filterActive, onFilter, onClearFilter, dmgSkill, scopeLock = null, statsFromTeam, teamTarget, teamMembers = null, targetHero, targetKit, targetGear, targetReads,
}: {
  heroes: Inventory["characters"];
  game: GameData | null;
  /** Picked hero's class (`CCT_*`), null without a hero: the Chaos panel's
   *  module effects. */
  heroClass?: string | null;
  /** Picked hero's best-skill factor (Rating filters tooltips). */
  dmgSkill: DmgSkillInfo | null;
  selectedUid: string | null;
  onSelect: (uid: string | null) => void;
  armorSets: ArmorSetEntry[];
  /** Unique gear panel: per slot, the main stats and the unique pieces of
   *  the hero's class (`uniqueGearCatalog`). */
  uniqueGear?: readonly UniqueColumnCatalog[];
  /** Chaos panel: best rank per reactor line and module effect, among what the
   *  solve may take and among all owned. */
  chaosAvailable?: ChaosRanks;
  chaosOwned?: ChaosRanks;
  /** Chaos panel's Load reco: the reco's Chaos part alone. */
  onLoadChaosReco?: () => void;
  /** +15 passive families the inventory carries, per group (+15 passives panel). */
  passiveCatalog?: Record<PassiveGroup, PassiveEntry[]>;
  filters: SolverFilters;
  dispatch: Dispatch<SolverAction>;
  /** Reforge mode and Transistone potential of a hero's first solve
   *  (Settings › Solver) — named in the tooltips, and what « reset filters »
   *  goes back to. */
  defaultReforgeMode?: ReforgeMode;
  defaultRerollPotential?: boolean;
  solving: boolean;
  canSolve: boolean;
  /** Why no solve can start now (a "Build team" pass runs), or null. */
  solveBlocked?: string | null;
  /** SOLVE mode (Score | CP control) — lifted so the parent's cartesian
   *  estimate can prepare pools for the mode that will fire. */
  solveMode: SolveMode;
  setSolveMode: (m: SolveMode) => void;
  onSolve: (mode: SolveMode) => void;
  onCancelSolve: () => void;
  /** SOLVE is fetching the hero's reco for its default priority. */
  recoLoading: boolean;
  /** Priority banner under the hero row, null = hidden (the hero has their
   *  own weights, or no hero). */
  priorityBanner: PriorityBannerState | null;
  /** Load the whole reco (the Library's Load reco). */
  onLoadReco: () => void;
  /** Switch to CP mode and solve. */
  onUseCp: () => void;
  /** Whether the post-solve Filter action can run (results stored + a band set). */
  canFilter: boolean;
  /** Whether a client filter is currently narrowing the stored results. */
  filterActive: boolean;
  onFilter: () => void;
  onClearFilter: () => void;
  /** Why the "Equipped items" scope is pinned to All (team context), null
   *  when it is editable. */
  scopeLock?: string | null;
  /** Team context: what the team passives add to each stat (Stat filters). */
  statsFromTeam?: Record<string, string>;
  /** Target panel: the target of the team's place, and the team's members. */
  teamTarget?: TargetChoice;
  teamMembers?: readonly TargetHero[] | null;
  /** What the target reads of the selected hero, absent: the game data alone. */
  targetHero?: TargetHeroDef | null;
  targetKit?: LaunchBuffs;
  /** The unique effects of the weapons and accessories the search can take (`targetGearOf`). */
  targetGear?: ReadonlyMap<string, string>;
  /** The stats the hero's damage is drawn from. */
  targetReads?: readonly string[];
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  /** The second row, what a solve rarely needs: kept as left. */
  const [moreOpen, setMoreOpen] = usePersistedState("gs.builder.moreOpen", false);
  const close = () => setOpenKey(null);
  const toggle = (k: string) => setOpenKey((cur) => (cur === k ? null : k));

  // Active-count badges — how many constraints each popover currently holds,
  // so the user can see what's set without opening every one.
  const statCount = Object.keys(filters.statFilters).length;
  const ratingCount = Object.keys(filters.ratingFilters).length;
  const priorityCount = Object.keys(filters.priority).length;
  const setCount = filters.setPlans.filter((p) => p.length > 0).length + filters.excludedSets.length;
  const uniqueCount = uniqueGearPickCount(uniqueGear, filters);
  const passiveCount = passivePickCount(filters.passivePicks);
  const chaosCount = (filters.chaos?.reactor.flat().length ?? 0) + (filters.chaos?.module.length ?? 0);
  // Options badge counts only the constraints that deviate from the defaults
  // (equipped scope off its "lower" baseline either way, keep-current on,
  // broken-sets disallowed, min-quality set, plus each excluded hero).
  const optionCount =
    (filters.options.equippedScope !== "lower" ? 1 : 0) +
    (filters.options.keepCurrent ? 1 : 0) +
    (filters.options.allowBrokenSets ? 0 : 1) +
    (filters.minQuality ? 1 : 0) +
    filters.excludedHeroes.size;

  const selectedHero = selectedUid ? heroes.find((c) => c.uid === selectedUid) ?? null : null;
  // Fused hero: the fusion's portrait and sheet, as on the Builds card.
  const selectedDisplay = selectedHero ? effectiveCharacter(selectedHero, game?.characters) : null;
  const selectedMeta = selectedDisplay?.def ?? null;
  const target = targetLabel(game, targetInForce(filters.target, teamTarget));
  const context = { buffs: filters.buffs, picked: filters.target, ofTeam: teamTarget, hero: targetHero ?? selectedMeta, kit: targetKit, gear: targetGear, team: teamMembers, game };

  const reforge = filters.options.reforgeMode === "disable" ? null : REFORGE_MODES.find((m) => m.value === filters.options.reforgeMode)?.label;
  const buffCount = contextCount(context);
  const emptyCount = (filters.options.emptySlots?.length ?? 0) + (filters.options.noGems ? 1 : 0);
  const inForce = [
    reforge && `Reforge ${reforge}`,
    filters.options.onlyMaxed && "Maxed only",
    filters.options.rerollPotential && "Transistone potential",
    optionCount > 0 && `Options ${optionCount}`,
    ratingCount > 0 && `Ratings ${ratingCount}`,
    passiveCount > 0 && `+15 passives ${passiveCount}`,
    emptyCount > 0 && `Empty slots ${emptyCount}`,
    target,
    buffCount > 0 && `Context ${buffCount}`,
  ].filter((x): x is string => !!x);

  return (
    <div className="relative flex shrink-0 flex-col gap-2 rounded-lg border border-white/8 bg-bg-elev-2 px-2.5 py-2">
      {/* Row 1 — selected hero (portrait + search) and the primary actions on
       *  the left, the seven filter popovers on one line on the right; a narrow
       *  window wraps the popover group onto its own line rather than hiding
       *  any. */}
      <div className="flex flex-wrap items-center gap-2">
        {selectedHero ? (
          <CharacterPortrait
            charId={selectedDisplay!.charId}
            name={displayNameOf(selectedHero, selectedMeta)}
            cls={selectedMeta?.cls}
            element={selectedMeta?.element}
            size={36}
          />
        ) : (
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-dashed border-white/12 bg-black/20 text-[14px] text-white/30">?</div>
        )}
        <div className="w-52 shrink-0">
          <HeroPicker mode="single" heroes={heroes} game={game} value={selectedUid} onChange={onSelect} />
        </div>
        <SolveModeControl value={solveMode} onChange={setSolveMode} disabled={solving || recoLoading} />
        <SolveButton solving={solving} canSolve={canSolve} blocked={solveBlocked} loading={recoLoading} onSolve={() => onSolve(solveMode)} onCancelSolve={onCancelSolve} />
        {/* Post-solve client filter: re-applies the stat/rating bands to the
         *  stored results without re-solving (instant after the first solve). */}
        {(canFilter || filterActive) && <button
          type="button"
          onClick={onFilter}
          disabled={!canFilter || solving}
          title="Filter the existing results by the stat/rating bands — no re-solve (instant after the first solve)."
          className={cx(
            "h-9 shrink-0 rounded-lg border px-3.5 text-[12px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40",
            filterActive
              ? "border-amber-400/50 bg-amber-400/12 text-amber-200 hover:bg-amber-400/20"
              : "border-white/12 bg-white/4 text-white/85 hover:text-white",
          )}
        >
          Filter results
        </button>}
        {filterActive && (
          <button
            type="button"
            onClick={onClearFilter}
            title="Show all stored results again."
            className="h-9 shrink-0 rounded-lg px-1 text-[12px] text-white/65 hover:text-white/80"
          >
            <CloseIcon className="h-3 w-3" />
          </button>
        )}
        {/* What each solve asks for, on one line on the right, then « More »
         *  (the group wraps under the hero in a narrow window, still flush
         *  right). Unique gear and Chaos open from their right edge so
         *  their panel stays inside the toolbar's width; the others fit from
         *  their left edge. */}
        <div className="ml-auto flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <PopoverButton label="Stat filters" count={statCount} openKey={openKey} myKey="stat" onToggle={toggle} onClose={close}>
            <StatFiltersPanel filters={filters.statFilters} dispatch={dispatch} fromTeam={statsFromTeam} chcBuff={sheetBuffsOf(filters.buffs)[0]?.value} />
          </PopoverButton>
          <PopoverButton label="Priority" count={priorityCount} accent="violet" openKey={openKey} myKey="priority" onToggle={toggle} onClose={close}>
            <SubstatPriorityPanel priority={filters.priority} topPct={filters.topPct} dispatch={dispatch} noCrit={heroCannotCrit(game, heroes, selectedUid)} />
          </PopoverButton>
          <PopoverButton label="Sets" count={setCount} accent="violet" openKey={openKey} myKey="sets" onToggle={toggle} onClose={close}>
            <SetsPanel sets={armorSets} setPlans={filters.setPlans} excludedSets={filters.excludedSets} dispatch={dispatch} />
          </PopoverButton>
          <PopoverButton label="Unique gear" count={uniqueCount} align="right" openKey={openKey} myKey="unique" onToggle={toggle} onClose={close}>
            <UniqueGearPanel catalog={uniqueGear} filters={filters} heroClass={heroClass} dispatch={dispatch} />
          </PopoverButton>
          <PopoverButton label="Chaos" count={chaosCount} align="right" openKey={openKey} myKey="chaos" onToggle={toggle} onClose={close}>
            <ChaosPanel chaos={filters.chaos} game={game} heroClass={heroClass} available={chaosAvailable} owned={chaosOwned} onLoadReco={selectedUid ? onLoadChaosReco : undefined} dispatch={dispatch} />
          </PopoverButton>
          <button
            type="button"
            onClick={() => { close(); setMoreOpen(!moreOpen); }}
            aria-expanded={moreOpen}
            title="Reforge, options, ratings, target… what a solve rarely needs"
            className={cx("flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-medium transition-colors", moreOpen ? "border-white/20 bg-white/10 text-white" : "border-white/10 bg-white/4 text-white/80 hover:text-white")}
          >
            More
            <CaretIcon open={moreOpen} className="h-2.5 w-2.5 text-white/65" />
          </button>
        </div>
      </div>
      {/* « More » folded: what it holds that is set, in words. */}
      {!moreOpen && inForce.length > 0 && (
        <button type="button" onClick={() => setMoreOpen(true)} data-more-set="" title="Set under More: click to change" className="w-fit rounded px-1 text-left text-[12.5px] text-cyan-200 hover:text-white">
          Also set: {inForce.join(" · ")}
        </button>
      )}

      {/* Priority banner — where the Score's weights come from when the hero
       *  has none of their own; visible with the popovers closed. */}
      {priorityBanner && (
        <PriorityBanner
          state={priorityBanner}
          mode={solveMode}
          onLoadReco={onLoadReco}
          onSetPriority={() => setOpenKey("priority")}
          onUseCp={onUseCp}
          onClear={() => dispatch({ type: "clearPriority" })}
        />
      )}

      {/* Row 2 — the Options popover (its panel opens under the row, from the
       *  toolbar's left edge), reforge mode, the two quick toggles and
       *  "reset filters". */}
      {moreOpen && <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-white/8 pt-2">
        <PopoverButton label="Options" count={optionCount} openKey={openKey} myKey="options" onToggle={toggle} onClose={close}>
          <OptionsPanel options={filters.options} minQuality={filters.minQuality} excludedHeroes={filters.excludedHeroes} heroes={heroes} game={game} dispatch={dispatch} scopeLock={scopeLock} />
        </PopoverButton>
        <ReforgeModeControl value={filters.options.reforgeMode} defaultMode={defaultReforgeMode} dispatch={dispatch} />
        <ToolbarToggle
          label="Maxed only"
          on={filters.options.onlyMaxed}
          onClick={() => dispatch({ type: "setOption", key: "onlyMaxed", value: !filters.options.onlyMaxed })}
          title="No extrapolation — only pieces ALREADY at their own ceiling in the reforge mode (or better), scored on their real rolls. Off mode: any piece as-is · +10R6: enhance ≥10 & ≥6 reforges · +10R9: enhance ≥10 & ≥9 reforges · +15R9: +15 & ≥9 reforges. A piece that can't ascend (under 6★, or a 6★ that isn't Unique) only needs +10 and its own reforges (its star, 6 for a 6★)."
        />
        <ToolbarToggle
          label="Transistone potential"
          on={filters.options.rerollPotential ?? false}
          onClick={() => dispatch({ type: "setOption", key: "rerollPotential", value: !(filters.options.rerollPotential ?? false) })}
          title={`Project the best eligible substat line up to tier 4 — a 6★ Legendary without a tier-4 line can reroll one line to tier 4 by Transistone (a 5 % draw per pass; reforge ticks are kept); one that already has a tier-4 line can still raise one line to tier 3. The line: the hero's highest-priority substat, else the largest roll. Works with or without a reforge mode; ignored under Maxed only (no extrapolation). Default for a hero's first solve: ${defaultRerollPotential ? "on" : "off"} — Settings › Solver.`}
        />
        <PopoverButton label="Ratings" count={ratingCount} openKey={openKey} myKey="rating" onToggle={toggle} onClose={close}>
          <RatingFiltersPanel filters={filters.ratingFilters} dispatch={dispatch} dmgSkill={dmgSkill} />
        </PopoverButton>
        <PopoverButton label="+15 passives" count={passiveCount} align="left" openKey={openKey} myKey="passives" onToggle={toggle} onClose={close}>
          <PassivesPanel passives={passiveCatalog} passivePicks={filters.passivePicks} game={game} dispatch={dispatch} />
        </PopoverButton>
        <PopoverButton label="Empty slots" count={emptyCount} openKey={openKey} myKey="emptySlots" onToggle={toggle} onClose={close}>
          <EmptySlotsPanel emptySlots={filters.options.emptySlots} noGems={filters.options.noGems ?? false} dispatch={dispatch} />
        </PopoverButton>
        {TARGET_MODES.some((m) => targetMode(game, m)) && <PopoverButton label="Target" count={target ? 1 : 0} fit openKey={openKey} myKey="target" onToggle={toggle} onClose={close}>
          <TargetPanel picked={filters.target} ofTeam={teamTarget} hero={targetHero ?? selectedMeta} kit={targetKit} team={teamMembers} game={game} ratingFilters={filters.ratingFilters} dispatch={dispatch} />
        </PopoverButton>}
        <PopoverButton label="Context" count={buffCount} fit openKey={openKey} myKey="context" onToggle={toggle} onClose={close}>
          <ContextPanel {...context} reads={targetReads} dispatch={dispatch} />
        </PopoverButton>
        {target && <span className="text-[12px] text-cyan-200/90" data-target-label="">{target}</span>}
        <button
          type="button"
          onClick={() => dispatch({ type: "resetAll", to: filterDefaults(defaultReforgeMode, defaultRerollPotential) })}
          className="ml-auto shrink-0 text-[12px] text-white/70 underline-offset-2 hover:text-white/80 hover:underline"
        >
          Reset filters
        </button>
      </div>}
    </div>
  );
}

/** SOLVE mode — Score | CP. Picking a segment changes the mode (kept in the
 *  screen's `solveMode` state, Score at each launch) without solving. */
const SOLVE_MODES: { value: SolveMode; label: string; desc: string }[] = [
  { value: "score", label: "Score", desc: "Maximize a priority-weighted Score" },
  { value: "cp", label: "CP", desc: "Maximize in-game Combat Power. Substat priorities are ignored, filters still apply." },
];
function SolveModeControl({ value, onChange, disabled }: { value: SolveMode; onChange: (m: SolveMode) => void; disabled: boolean }) {
  return (
    <div role="group" aria-label="Solve mode" className="flex h-9 shrink-0 items-center gap-0.5 rounded-lg border border-white/10 bg-white/4 p-1">
      {SOLVE_MODES.map((m) => {
        const on = value === m.value;
        return (
          <button
            key={m.value}
            type="button"
            onClick={() => onChange(m.value)}
            disabled={disabled}
            aria-pressed={on}
            title={m.desc}
            className={cx(
              "h-full rounded px-2.5 text-[12px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60",
              on ? "bg-cyan-400/20 text-cyan-200" : "text-white/70 hover:text-white/80",
            )}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );
}

/** SOLVE — runs the current mode; "Loading reco…" while it fetches the
 *  hero's reco for a default priority; a Cancel button while solving. */
function SolveButton({ solving, canSolve, blocked, loading, onSolve, onCancelSolve }: {
  solving: boolean;
  canSolve: boolean;
  blocked: string | null;
  loading: boolean;
  onSolve: () => void;
  onCancelSolve: () => void;
}) {
  if (solving) {
    return (
      <button
        type="button"
        onClick={onCancelSolve}
        className="h-9 shrink-0 rounded-lg border border-rose-400/40 bg-rose-500/10 px-5 text-[12.5px] font-bold text-rose-200 transition-colors hover:bg-rose-500/20"
      >
        Cancel
      </button>
    );
  }
  const grad = { background: "linear-gradient(180deg,#22d3ee,#0bb6d4)", boxShadow: "0 0 0 1px rgba(34,211,238,0.5),0 6px 16px -6px rgba(34,211,238,0.6)" };
  return (
    <button
      type="button"
      onClick={onSolve}
      disabled={!canSolve || loading || blocked != null}
      title={blocked ?? "Enter also starts it, outside a field"}
      style={grad}
      className="h-9 shrink-0 rounded-lg px-5 text-[12.5px] font-bold text-[#06262b] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {loading ? "Loading reco…" : "Solve"}
    </button>
  );
}

/** Reforge-mode segmented control — Off / +10R6 / +10R9 / +15R9. Replaces the
 *  old binary "Reforged" toggle: each chip projects pool pieces to a different
 *  endgame ceiling (see REFORGE_MODES). The active chip is highlighted; the
 *  whole strip carries a label so it reads as one control; the label's tooltip
 *  names the default set in Settings › Solver. */
function ReforgeModeControl({ value, defaultMode, dispatch }: { value: ReforgeMode; defaultMode: ReforgeMode; dispatch: Dispatch<SolverAction> }) {
  const defaultLabel = REFORGE_MODES.find((m) => m.value === defaultMode)?.label ?? defaultMode;
  return (
    <div className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/4 pl-2.5 pr-1">
      <span className="text-[12px] text-white/70" title={`Default for a hero's first solve: ${defaultLabel} — Settings › Solver`}>Reforge</span>
      <div className="flex items-center gap-0.5">
        {REFORGE_MODES.map((m) => {
          const on = value === m.value;
          return (
            <button
              key={m.value}
              type="button"
              onClick={() => dispatch({ type: "setReforgeMode", value: m.value })}
              aria-pressed={on}
              title={m.hint}
              className={cx(
                "h-6 rounded px-2 text-[12px] font-semibold transition-colors",
                on ? "bg-cyan-400/20 text-cyan-200" : "text-white/70 hover:text-white/80",
              )}
            >
              {m.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Compact inline toggle pill (the two always-visible quick options). */
function ToolbarToggle({ label, on, onClick, title }: { label: string; on: boolean; onClick: () => void; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      title={title}
      className={cx(
        "flex h-8 shrink-0 items-center gap-2 rounded-lg border px-2.5 text-[12px] transition-colors",
        on ? "border-cyan-400/50 bg-cyan-400/10 text-cyan-200" : "border-white/10 bg-white/4 text-white/85 hover:text-white",
      )}
    >
      <span
        className={cx(
          "relative h-4 w-7 shrink-0 rounded-full border transition-colors",
          on ? "border-cyan-400/55 bg-cyan-400/25" : "border-white/10 bg-zinc-700",
        )}
      >
        <span
          className={cx(
            "absolute top-px h-3 w-3 rounded-full transition-all",
            on ? "left-3.25 bg-cyan-300" : "left-px bg-zinc-400",
          )}
        />
      </span>
      {label}
    </button>
  );
}

/** Where a popover under the button `at` stays in the window: its height down
 *  to the footer, and how far left it slides so its right edge shows. */
export function heldInWindow(at: { left: number; bottom: number }, width: number, win: { width: number; height: number }): { maxHeight: number; left: number } {
  const GAP = 8, FOOTER = 36;
  return { maxHeight: Math.max(160, win.height - at.bottom - GAP - FOOTER), left: Math.min(0, Math.max(GAP - at.left, win.width - GAP - width - at.left)) };
}

/** Toolbar popover trigger — a labeled pill with an optional active-count
 *  badge that floats its children (an existing filter panel) below on click.
 *  Only one popover is open at a time (driven by the parent's `openKey`);
 *  outside-click and Escape close it. `accent` tints the active state /
 *  badge (cyan default, violet for priority/sets). `align="right"` anchors
 *  the floating panel to the trigger's right edge so right-side popovers
 *  don't overflow the viewport. `fit`: the panel can be taller than the window
 *  (Target, Context), so it is held inside it and scrolls. */
function PopoverButton({
  label, count, accent = "cyan", align = "left", fit = false, openKey, myKey, onToggle, onClose, children,
}: {
  label: string;
  count: number;
  accent?: "cyan" | "violet";
  align?: "left" | "right";
  fit?: boolean;
  openKey: string | null;
  myKey: string;
  onToggle: (k: string) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const open = openKey === myKey;
  const ref = useClickOutside<HTMLDivElement>(open, onClose);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [held, setHeld] = useState<CSSProperties>({});
  useLayoutEffect(() => {
    if (!open || !fit) return;
    const place = () => {
      const at = ref.current?.getBoundingClientRect(), panel = panelRef.current;
      if (at && panel) setHeld(heldInWindow(at, panel.offsetWidth, { width: window.innerWidth, height: window.innerHeight }));
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, fit, ref]);
  const activeTone = accent === "violet"
    ? "border-violet-400/50 bg-violet-400/12 text-violet-200 shadow-[0_0_16px_-4px_rgba(157,81,255,0.5)]"
    : "border-cyan-400/50 bg-cyan-400/12 text-cyan-200 shadow-[0_0_16px_-4px_rgba(34,211,238,0.5)]";
  const badgeTone = accent === "violet" ? "bg-violet-400/25 text-violet-200" : "bg-cyan-400/20 text-cyan-200";
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => onToggle(myKey)}
        aria-expanded={open}
        className={cx(
          "flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-medium transition-colors",
          open ? activeTone : "border-white/10 bg-white/4 text-white/85 hover:text-white",
        )}
      >
        {label}
        {count > 0 && (
          <span className={cx("rounded px-1.5 text-[12px] tabular-nums", badgeTone)}>{count}</span>
        )}
        <CaretIcon open={open} className="h-2.5 w-2.5 text-white/65" />
      </button>
      {open && (
        <div ref={panelRef} style={fit ? held : undefined} data-popover={myKey} className={cx("absolute top-[calc(100%+8px)] z-40 rounded-lg bg-bg-elev-1 shadow-2xl shadow-black/70", align === "right" ? "right-0" : "left-0", fit && "overflow-y-auto overscroll-contain")}>
          {children}
        </div>
      )}
    </div>
  );
}
