/**
 * Inventory filter modal — the toolbar's Filter button and the modal with its
 * pill / checkbox / mode controls.
 */
import type { GameData } from "@gear-solver/core";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { cx } from "../../design/cx.js";
import { StatIcon } from "../../design/EquipmentIcon.js";
import { RARITY, SLOTS, STAT, type DesignRarity } from "../../design/tokens.js";
import { SlotBar } from "./InventoryTabs.js";
import { QUALITY_REACHABLE_HELP, QUALITY_TIERS, type QualityTier } from "../../lib/quality.js";
import { QUALITY_TONE } from "../../design/gearCardText.js";
import { passiveLabel } from "../../lib/singularityPassives.js";
import { GradePicker } from "../../design/GradePicker.js";
import {
  CRITERIA, GEAR_STATS, SCRAP_CATEGORIES, TAB_SLOTS, clearCriteria, criterionSpeaksOf, emptyFilters, scopeSlots, strayCriteria, categoryOf,
  type BaseRollsFilter, type CriterionId, type FilterState, type InvTab, type ScrapCategory,
} from "./filters.js";
import { MAX_BETTER_REACTORS } from "../../lib/inventory/betterReactors.js";
import { MAX_COPIES_KEPT } from "../../lib/inventory/copies.js";
import {
  CHAOS_LINE_STATS, CHAOS_LINE_TOKENS, CHAOS_MIN_RANKS, REACTOR_RANKS_WHICH, type ReactorLineKind, type ReactorRanks, chaosCriteriaActive, chaosEffectPillText, chaosTokenLabel, chaosTokenTitle, splitChaosToken,
} from "../../lib/chaos/chaosFilter.js";
import { CHAOS_CLASS_LABEL } from "../../lib/chaos/chaosView.js";
import { Modal } from "../../design/Modal.js";
import {
  BUILTINS_OF, PRESET_NAME_MAX, addScrapDefault, builtinScrapSet, deleteInventoryFilterPreset, loadInventoryFilterPresets,
  removeScrapDefault, saveInventoryFilterPreset, scrapDefaultPresets, validPresetName, type InventoryFilterPreset,
} from "../../lib/storage/inventoryFilterPresets.js";

// ── filter pieces ───────────────────────────────────────────────────────
function FPill({
  children, active, color, className, title, onClick,
}: { children: React.ReactNode; active?: boolean; color?: string; className?: string; title?: string; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={cx(
        "inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[10.5px] font-medium transition-colors",
        active ? "text-white" : "border-white/7 bg-black/25 text-white hover:bg-white/5",
        className,
      )}
      style={active ? { borderColor: (color ?? "#22d3ee") + "66", background: (color ?? "#22d3ee") + "1f", color: color ?? "#a5f3fc" } : undefined}
    >
      {children}
    </button>
  );
}

function Checkbox({
  label, sub, title, checked, tone = "cyan", onChange,
}: { label: string; sub?: string; title?: string; checked: boolean; tone?: "cyan" | "emerald" | "violet"; onChange: () => void }) {
  const toneClass = tone === "emerald" ? "border-emerald-400/60 bg-emerald-500/30"
                    : tone === "violet" ? "border-violet-400/60 bg-violet-500/30"
                    : "border-cyan-400/60 bg-cyan-500/30";
  return (
    <button
      onClick={onChange}
      title={title}
      className="flex w-full items-start gap-2 rounded px-1 py-1 text-left hover:bg-white/3"
    >
      <span
        className={cx(
          "mt-0.5 grid h-3.5 w-3.5 shrink-0 place-items-center rounded-[3px] border transition-colors",
          checked ? toneClass : "border-white/15 bg-black/40",
        )}
      >
        {checked && (
          <svg viewBox="0 0 10 10" className="h-2.5 w-2.5 text-white" fill="none" stroke="currentColor" strokeWidth={2}>
            <path d="M2 5 L4 7 L8 3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <div className="text-[11.5px] text-white">{label}</div>
        {sub && <div className="text-[10px] text-white/60">{sub}</div>}
      </span>
    </button>
  );
}

/** Compact stat pill — icon + short label. Used by the Main / Sub filter
 *  groups, which list every gear-rollable stat from the STAT token table.
 *  A stat in `unavailable` (selected, no piece in the view) renders marked. */
function StatPillGrid({
  stats, selected, unavailable, onToggle,
}: { stats: string[]; selected: Set<string>; unavailable: Set<string>; onToggle: (s: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {stats.map((s) => {
        const meta = STAT[s];
        const active = selected.has(s);
        const missing = unavailable.has(s);
        return (
          <button
            key={s}
            onClick={() => onToggle(s)}
            title={missing ? UNAVAILABLE_TITLE : meta?.longLabel ?? s}
            className={cx(
              "inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[10.5px] font-medium transition-colors",
              active
                ? "border-cyan-400/60 bg-cyan-500/15 text-cyan-200"
                : "border-white/7 bg-black/25 text-white hover:bg-white/5",
              missing && UNAVAILABLE_CLASS,
            )}
          >
            <StatIcon stat={s} size={12} />
            {meta?.label ?? s.toUpperCase()}
          </button>
        );
      })}
    </div>
  );
}

/** A value selected in the draft (a loaded filter preset) that no piece of
 *  the current view carries: still rendered, dimmed, and clickable so the
 *  criterion never filters the grid without a visible pill to remove. */
const UNAVAILABLE_TITLE = "No piece in the current view";
const UNAVAILABLE_CLASS = "opacity-50";

/** Class for a fixed-list pill (Star / Grade / Quality / Reachable): an
 *  available value is plain, an unavailable selected one is marked, an
 *  unavailable unselected one is disabled. */
function pillAvailability(enabled: boolean, active: boolean): { className?: string; title?: string } {
  if (enabled) return {};
  return active ? { className: UNAVAILABLE_CLASS, title: UNAVAILABLE_TITLE } : { className: "pointer-events-none opacity-30" };
}

/** The selected values missing from `available`. */
function missingFrom<T>(selected: Set<T>, available: { has: (v: T) => boolean }): Set<T> {
  return new Set([...selected].filter((v) => !available.has(v)));
}

/** Non-interactive "OR" badge — communicates that the selection uses OR
 *  semantics (used on the Main filter where AND would be unsemantic since
 *  each gear piece has only one main). */
function ModeBadge({ mode }: { mode: "or" | "and" }) {
  return (
    <span className="rounded border border-white/10 bg-black/30 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-white/70">
      {mode}
    </span>
  );
}

/** Two-button OR / AND toggle — used by the Sub filter group so the player
 *  can switch between "any selected sub matches" and "all selected subs
 *  must be present". */
function ModeToggle({
  mode, onChange,
}: { mode: "or" | "and"; onChange: (m: "or" | "and") => void }) {
  return (
    <div className="inline-flex rounded border border-white/10 bg-black/30 p-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider">
      {(["or", "and"] as const).map((m) => {
        const active = mode === m;
        return (
          <button
            key={m}
            onClick={() => onChange(m)}
            className={cx(
              "rounded-sm px-1.5 py-0.5 transition-colors",
              active ? "bg-cyan-500/20 text-cyan-200" : "text-white/70 hover:text-white",
            )}
          >
            {m}
          </button>
        );
      })}
    </div>
  );
}

const BASE_ROLLS_OPS: [BaseRollsFilter["op"], string][] = [
  ["gte", "at least"], ["gt", "more than"], ["eq", "exactly"], ["lte", "at most"], ["lt", "less than"],
];
const SELECT_CLASS = "rounded-md border border-white/10 bg-black/30 px-1.5 py-0.5 text-[12px] text-white focus:border-cyan-400/40 focus:outline-none";

/** Operator selector then four X / 0–4 selectors (X = any) for the sorted
 *  base-stage pattern, read "<op> a / b / c / d", best line first, and the
 *  `not` box that inverts it. */
function BaseRollsInputs({
  value, onChange,
}: { value: BaseRollsFilter; onChange: (next: BaseRollsFilter) => void }) {
  const opLabel = BASE_ROLLS_OPS.find(([op]) => op === value.op)?.[1] ?? value.op;
  return (
    <div className="flex items-center gap-1.5 font-mono text-[12px] text-white">
      <select
        value={value.op}
        aria-label="Base rolls operator"
        title={`Every line of the piece, best first, must be ${opLabel} the chosen tier; X = any.`}
        onChange={(e) => onChange({ ...value, op: e.target.value as BaseRollsFilter["op"] })}
        className={SELECT_CLASS}
      >
        {BASE_ROLLS_OPS.map(([op, label]) => (
          <option key={op} value={op}>{label}</option>
        ))}
      </select>
      {value.lines.map((v, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <span className="text-white/40">/</span>}
          <select
            value={v === null ? "x" : String(v)}
            aria-label={`Line ${i + 1} base tier`}
            onChange={(e) => {
              const lines = [...value.lines] as BaseRollsFilter["lines"];
              lines[i] = e.target.value === "x" ? null : Number(e.target.value);
              onChange({ ...value, lines });
            }}
            className={SELECT_CLASS}
          >
            <option value="x">X</option>
            {[0, 1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </span>
      ))}
      <span className="ml-2 font-sans">
        <Checkbox label="not" checked={value.not} onChange={() => onChange({ ...value, not: !value.not })} />
      </span>
    </div>
  );
}

const LINE_KINDS: [ReactorLineKind, string][] = [["any", "Any lines"], ["element", "DMG+ / DMG- vs an element"], ["stat", "Other stats"]];

/** Reads as a sentence: "<lines> [no other line] <how many> <at rank>", then the stats set aside. */
function ReactorRanksInputs({ value, onChange }: { value: ReactorRanks; onChange: (next: ReactorRanks) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-white">
      <select value={value.kind} aria-label="Kind of lines" className={SELECT_CLASS}
        onChange={(e) => onChange({ ...value, kind: e.target.value as ReactorLineKind, only: e.target.value !== "any" && value.only })}>
        {LINE_KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
      {value.kind !== "any" && (
        <span title="Leaves out the Reactors that also have another kind of line.">
          <Checkbox label="no other line" checked={value.only} onChange={() => onChange({ ...value, only: !value.only })} />
        </span>
      )}
      <select value={value.which} aria-label="How many lines" className={SELECT_CLASS} onChange={(e) => onChange({ ...value, which: e.target.value as ReactorRanks["which"] })}>
        {REACTOR_RANKS_WHICH.map(([w, label]) => <option key={w} value={w}>{label}</option>)}
      </select>
      <select value={value.minRank} aria-label="Rank of the lines" className={SELECT_CLASS} onChange={(e) => onChange({ ...value, minRank: Number(e.target.value) })}>
        {CHAOS_MIN_RANKS.map(({ grade, label }) => <option key={grade} value={grade}>{grade === 0 ? "at any rank" : `at ${label}`}</option>)}
      </select>
      <div className="flex w-full flex-wrap items-center gap-1.5">
        <span className="text-white/70" title="A line of these stats is set aside, whatever its rank: it neither keeps a Reactor out nor counts as another line.">Useless at any rank:</span>
        {CHAOS_LINE_STATS.map((stat) => (
          <FPill
            key={stat}
            active={value.ignored.includes(stat)}
            title={chaosTokenTitle(stat)}
            onClick={() => onChange({ ...value, ignored: CHAOS_LINE_STATS.filter((s) => (s === stat) !== value.ignored.includes(s)) })}
          >
            {chaosTokenLabel(stat)}
          </FPill>
        ))}
      </div>
    </div>
  );
}

/** "Scrap 5★, Scrap 6★ and Scrap non-legendary" — what Gear › Scrap opens a category on by default. */
const builtinsLabel = (c: ScrapCategory) => BUILTINS_OF[c].map((b) => b.name).join(", ").replace(/, ([^,]*)$/, " and $1");

/** The Scrap default button for the selected filter set (`known`: a
 *  built-in or one of the user's; `scrapDefaults`: the ids Gear › Scrap opens
 *  `category` on): Use for Scrap adds the set as one more rule, Drop from Scrap removes
 *  a set already in the list. Disabled with nothing selected, and on a
 *  built-in when it stands alone (dropping it would put it back). */
export function scrapDefaultButton(selected: string, known: boolean, scrapDefaults: string[], category: ScrapCategory = "gear"): { label: string; disabled: boolean; title: string } {
  const where = category === "special" ? "Gear › Scrap, for Special Gear," : "Gear › Scrap";
  if (known && scrapDefaults.includes(selected)) {
    const alone = scrapDefaults.length === 1;
    if (alone && builtinScrapSet(selected)) return { label: "Drop from Scrap", disabled: true, title: `${where} opens on this filter set alone` };
    return {
      label: "Drop from Scrap",
      disabled: false,
      title: !alone ? `${where} stops opening on this filter set` : `${where} goes back to opening on ${builtinsLabel(category)}`,
    };
  }
  return { label: "Use for Scrap", disabled: !known, title: `${where} opens on this filter set too, as one more rule` };
}

const PRESET_BTN_CLASS = "rounded-md border border-white/10 bg-white/3 px-2 py-0.5 text-[11.5px] font-semibold text-white hover:bg-white/6 disabled:pointer-events-none disabled:opacity-40";

/** Presets row under the modal title: pick a preset ("—", the built-ins, then
 *  the user's), Load it into the draft (the user adjusts, then Apply), Save
 *  the draft under a name (inline field), Delete a user preset. Presets are
 *  read from storage each time the modal opens. On Gear › Scrap only
 *  (`scrapCategory`: the edited rule's), Use for Scrap adds the selected preset
 *  to the ones Scrap opens on and Drop from Scrap removes it (the draft doesn't
 *  move), in the list of the category the preset is about (`categoryOf`), the
 *  rule's when it fits both; the list marks each. A rule is offered its own
 *  category's built-ins only. */
function PresetsRow({
  draft, onLoad, scrapCategory,
}: { draft: FilterState; onLoad: (next: FilterState) => void; scrapCategory: ScrapCategory | null }) {
  const scrapMode = scrapCategory !== null;
  const [presets, setPresets] = useState<InventoryFilterPreset[]>(loadInventoryFilterPresets);
  const readDefaults = (): Record<ScrapCategory, string[]> => ({
    gear: scrapDefaultPresets("gear").map((p) => p.id),
    special: scrapDefaultPresets("special").map((p) => p.id),
  });
  const [scrapDefaults, setScrapDefaults] = useState(readDefaults);
  const [selected, setSelected] = useState("");
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const builtin = builtinScrapSet(selected);
  const userPreset = presets.find((p) => p.id === selected);
  const categoryFor = (p: InventoryFilterPreset | undefined): ScrapCategory =>
    (p ? categoryOf(p.filters) : null) ?? scrapCategory ?? "gear";
  const category = categoryFor(userPreset);
  const scrapBtn = scrapDefaultButton(selected, !!builtin || !!userPreset, scrapDefaults[category], category);
  // Deleting a preset drops it from both lists.
  const deleteNote = SCRAP_CATEGORIES.filter((c) => userPreset && scrapDefaults[c].includes(userPreset.id))
    .map((c) => `${scrapDefaultButton(selected, true, scrapDefaults[c], c).title}.`).join(" ");
  const validName = validPresetName(name);
  const overwrites = validName !== null && presets.some((p) => p.name === validName);
  // A preset carries no search: the one in the draft stays in place.
  const load = () => {
    if (builtin) onLoad({ ...builtin.filters(), query: draft.query });
    else if (userPreset) onLoad({ ...userPreset.filters, query: draft.query });
  };
  const save = () => {
    const saved = saveInventoryFilterPreset(name, draft);
    if (!saved) return;
    setPresets(loadInventoryFilterPresets());
    setSelected(saved.id);
    setNaming(false);
    setName("");
  };
  const remove = () => {
    if (!userPreset) return;
    deleteInventoryFilterPreset(userPreset.id);
    setPresets(loadInventoryFilterPresets());
    setScrapDefaults(readDefaults());
    setSelected("");
  };
  const toggleScrapDefault = () => {
    if (scrapDefaults[category].includes(selected)) removeScrapDefault(selected, category);
    else addScrapDefault(selected, category);
    setScrapDefaults(readDefaults());
  };
  const defaultMark = (id: string) => (scrapMode && SCRAP_CATEGORIES.some((c) => scrapDefaults[c].includes(id)) ? " (Scrap default)" : "");
  return (
    <div className="flex items-center gap-2 border-b border-white/8 px-4 py-2">
      <span className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-white/70">Filter sets</span>
      <select
        value={selected}
        aria-label="Filter set"
        title={builtin?.title}
        onChange={(e) => setSelected(e.target.value)}
        className={cx(SELECT_CLASS, "max-w-[14rem]")}
      >
        <option value="">—</option>
        {(scrapCategory ? BUILTINS_OF[scrapCategory] : SCRAP_CATEGORIES.flatMap((c) => BUILTINS_OF[c])).map((b) => (
          <option key={b.id} value={b.id} title={b.title}>{b.name + defaultMark(b.id)}</option>
        ))}
        {presets.map((p) => (
          <option key={p.id} value={p.id}>{p.name + defaultMark(p.id)}</option>
        ))}
      </select>
      <button onClick={load} disabled={!builtin && !userPreset} className={PRESET_BTN_CLASS}>Load</button>
      {scrapMode && (
        <button onClick={toggleScrapDefault} disabled={scrapBtn.disabled} title={scrapBtn.title} className={PRESET_BTN_CLASS}>
          {scrapBtn.label}
        </button>
      )}
      {naming ? (
        <span className="flex items-center gap-1.5">
          <input
            type="text"
            autoFocus
            value={name}
            maxLength={PRESET_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") save();
              // Escape leaves the name field, not the modal.
              if (e.key === "Escape") { e.stopPropagation(); setNaming(false); setName(""); }
            }}
            placeholder="Filter set name"
            aria-label="Filter set name"
            className="w-36 rounded-md border border-white/10 bg-black/30 px-1.5 py-0.5 text-[12px] text-white placeholder:text-white/55 focus:border-cyan-400/40 focus:outline-none"
          />
          <button
            onClick={save}
            disabled={!validName}
            title={overwrites ? "Overwrites the filter set of the same name." : undefined}
            className={PRESET_BTN_CLASS}
          >
            Save
          </button>
          <button onClick={() => { setNaming(false); setName(""); }} className={PRESET_BTN_CLASS}>Cancel</button>
        </span>
      ) : (
        <button onClick={() => setNaming(true)} className={PRESET_BTN_CLASS}>Save as…</button>
      )}
      <button
        onClick={remove}
        disabled={!userPreset}
        title={deleteNote || undefined}
        className="ml-auto rounded-md border border-rose-400/30 bg-rose-500/10 px-2 py-0.5 text-[11.5px] font-semibold text-rose-100 hover:bg-rose-500/20 disabled:pointer-events-none disabled:opacity-40"
      >
        Delete
      </button>
    </div>
  );
}

/** Top-right button that opens the game-style filter modal. Mirrors the
 *  in-game CM_Btn_Filter icon and surfaces a small badge with the active
 *  filter count so the player knows at a glance whether their view is
 *  narrowed. */
export function FilterButton({
  onClick, count,
}: { onClick: () => void; count: number }) {
  return (
    <button
      onClick={onClick}
      title="Filters"
      className="relative inline-flex h-9 items-center gap-1.5 rounded-md border border-white/8 bg-white/3 px-2.5 text-[12px] font-medium text-white transition-colors hover:bg-white/6"
    >
      <img src="/img/ui/inven/CM_Btn_Filter.webp" alt="" className="h-5 w-5" />
      Filter
      {count > 0 && (
        <span className="grid h-4 min-w-4 place-items-center rounded-full bg-cyan-500/30 px-1 font-mono text-[10px] font-bold text-cyan-100">
          {count}
        </span>
      )}
    </button>
  );
}

/** The module effects to list: those of `wanted` (the scope's and the
 *  selected ones), grouped by class in the game's class order, each with its
 *  pill text (`chaosEffectPillText` of its strongest row). Without the table
 *  an effect keeps its id, under "Other". */
export function chaosEffectGroups(
  wanted: ReadonlySet<string>,
  game: Pick<GameData, "chaosModuleOptions"> | null | undefined,
): Array<{ cls: string; effects: Array<{ effect: string; text: string; title: string }> }> {
  const best = new Map<string, { classLimit: string; desc: string | null; rank: number }>();
  for (const o of Object.values(game?.chaosModuleOptions ?? {})) {
    if (!wanted.has(o.effect)) continue;
    const rank = o.grade ?? o.level;
    const prev = best.get(o.effect);
    if (!prev || rank < prev.rank) best.set(o.effect, { classLimit: o.classLimit, desc: o.desc, rank });
  }
  const order = Object.keys(CHAOS_CLASS_LABEL);
  const groups = new Map<string, Array<{ effect: string; text: string; title: string }>>();
  for (const effect of [...wanted].sort()) {
    const b = best.get(effect);
    const cls = b ? (CHAOS_CLASS_LABEL[b.classLimit] ?? "Other") : "Other";
    const text = chaosEffectPillText(b?.desc, effect);
    const list = groups.get(cls) ?? [];
    list.push({ effect, text, title: text });
    groups.set(cls, list);
  }
  const rankOf = (cls: string) => {
    const i = order.findIndex((k) => CHAOS_CLASS_LABEL[k] === cls);
    return i < 0 ? order.length : i;
  };
  return [...groups.entries()].sort((a, b) => rankOf(a[0]) - rankOf(b[0])).map(([cls, effects]) => ({ cls, effects }));
}

/** The talisman effects by what they give ("Chain Point Generation", "Action
 *  Point Recovery"), each by its trigger; the game writes "A: b" or "A - b". */
export function talismanEffectGroups(effects: Iterable<string>): Array<{ gives: string; effects: Array<{ effect: string; text: string }> }> {
  const groups = new Map<string, Array<{ effect: string; text: string }>>();
  for (const effect of [...effects].sort()) {
    const m = /^(.+?)(?::| -)\s+(.+)$/.exec(effect);
    const list = groups.get(m?.[1] ?? "Other") ?? [];
    list.push({ effect, text: m?.[2] ?? effect });
    groups.set(m?.[1] ?? "Other", list);
  }
  return [...groups.entries()].map(([gives, list]) => ({ gives, effects: list }));
}

const TAB_LABEL: Record<InvTab, string> = { all: "All pieces", gear: "Gear", special: "Special Gear" };

/** Game-style filter modal — opens via the filter button, exposes the
 *  dimensions that speak of the slots shown (the draft's chips, else `tab`'s;
 *  `CRITERIA`), any other active one named on top with a click to remove it (Rarity, Stars, Quality, Reachable quality, Main, Sub, +15 passive, Base rolls, Set,
 *  Talisman effect, Chaos, Status, Singularity, Search) as multi-select pill groups. Draft state lives
 *  locally so Cancel discards uncommitted changes; Apply pushes the draft
 *  to the parent's FilterState and closes; Reset clears all dimensions
 *  but leaves the modal open so the player can rebuild from scratch. */
export function FilterModal({
  open, onClose, current, onApply, scrapMode = false, tab = "all",
  mainNames = new Map(), availableTalismans = new Set(), availableMains, availableSubs, availableArmorSets, availableClasses,
  availableStars, availableRarities, availableQualities, availableReachable, availablePassives = new Set(),
  availableChaosLines = new Set(), availableChaosEffects = new Set(), armorSetName, game = null,
}: {
  open: boolean;
  onClose: () => void;
  current: FilterState;
  onApply: (next: FilterState) => void;
  /** Opened from Gear › Scrap, `tab` being the edited rule's category: the
   *  presets row offers Use for Scrap. */
  scrapMode?: boolean;
  /** The sub-tab the modal opens over. */
  tab?: InvTab;
  /** Main stats of the scope, an EE main against an element also by its token
   *  (`dmgUp@CET_FIRE`), named in the game's words by `mainNames`. */
  availableMains: Set<string>;
  mainNames?: Map<string, string>;
  availableTalismans?: Set<string>;
  availableSubs: Set<string>;
  availableArmorSets: Map<string, string>;
  availableClasses: Set<string>;
  /** Chips for these dimensions stay rendered but go grayed-out + non-
   *  interactive when their value isn't present in the current scope —
   *  unless selected, then marked unavailable and still clickable. */
  availableStars: Set<number>;
  availableRarities: Set<DesignRarity>;
  availableQualities: Set<QualityTier>;
  availableReachable: Set<QualityTier>;
  /** +15 passive families carried in the current scope (none → no pill). */
  availablePassives?: Set<string>;
  /** Chaos reactor line tokens and module effects carried in the current
   *  scope (none, nothing selected → no Chaos section). */
  availableChaosLines?: Set<string>;
  availableChaosEffects?: Set<string>;
  /** Label of an armor set selected in the draft but absent from the view. */
  armorSetName: (id: string) => string;
  /** Colors of the +15 passive grade letters (`singularityOptions`); the
   *  module effects' text (`chaosModuleOptions`). */
  game?: Pick<GameData, "singularityOptions" | "chaosModuleOptions"> | null;
}) {
  const [draft, setDraft] = useState<FilterState>(current);
  // Re-seed draft from current when the modal opens — ensures Cancel + reopen
  // shows the persisted state, not a stale draft. At the opening only: an
  // import that prunes `current` meanwhile must not drop the choices in progress.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft(current);
  }
  // Close on Escape — matches the Esc behavior of the comboboxes (commit
  // a40932c). The modal already closes on backdrop click + the X button.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  const toggle = <T,>(s: Set<T>, v: T): Set<T> => {
    const n = new Set(s);
    if (n.has(v)) n.delete(v); else n.add(v);
    return n;
  };
  // What the window shows follows the slots: `shows` a section, `stray` the
  // active criteria left without one.
  const slots = scopeSlots(tab, draft.slots, scrapMode);
  const shows = (id: CriterionId) => criterionSpeaksOf(id, slots);
  const stray = strayCriteria(draft, slots);
  const rolled = slots.some((s) => TAB_SLOTS.gear.includes(s));
  const gemmed = slots.includes("talisman") || slots.includes("exclusive");
  // Beside Chaos pieces, the shared stat sections say whose they are.
  const ofGemmed = !rolled && gemmed && (slots.includes("reactor") || slots.includes("module")) ? (slots.includes("exclusive") ? " (Talisman / EE)" : " (Talisman)") : "";
  const scopeLabel = draft.slots.size > 0 ? SLOTS.filter((s) => draft.slots.has(s.id)).map((s) => s.short).join(", ") : TAB_LABEL[tab];
  // Class restriction and Set Effect are mutually exclusive — a class-locked
  // piece is a weapon / accessory (no armor set bonus), and an armor 4-pc
  // piece is generic (no class lock). Whichever side has an active chip
  // disables the other so the user can't build a selection that matches
  // zero items by construction.
  const classActive = shows("classes") && draft.classes.size > 0;
  const setsActive = shows("armorSets") && draft.armorSets.size > 0;
  // Selected values the view doesn't carry are listed after the available ones.
  const missingMains = missingFrom(draft.mains, availableMains);
  const missingSubs = missingFrom(draft.subs, availableSubs);
  const missingClasses = missingFrom(draft.classes, availableClasses);
  const missingSets = missingFrom(draft.armorSets, availableArmorSets);
  const missingPassives = missingFrom(draft.passives, availablePassives);
  const mainStats = GEAR_STATS.filter((s) => availableMains.has(s) || missingMains.has(s));
  // An EE main against one element: listed where no rolled slot crowds the row.
  const elementMains = [...new Set([...(rolled ? [] : availableMains), ...missingMains, ...draft.mains])].filter((s) => s.includes("@")).sort();
  const talismanGroups = talismanEffectGroups(new Set([...availableTalismans, ...draft.talismans]));
  const missingTalismans = missingFrom(draft.talismans, availableTalismans);
  const subStats = GEAR_STATS.filter((s) => availableSubs.has(s) || missingSubs.has(s));
  const classPills = [...availableClasses, ...missingClasses];
  const byLabel = (a: string, b: string) => passiveLabel(a).localeCompare(passiveLabel(b));
  const passivePills = [...[...availablePassives].sort(byLabel), ...[...missingPassives].sort(byLabel)];
  const setPills: [string, string][] = [...availableArmorSets.entries(), ...[...missingSets].map((id): [string, string] => [id, armorSetName(id)])];
  const missingChaosLines = missingFrom(draft.chaosLines, availableChaosLines);
  const missingChaosEffects = missingFrom(draft.chaosEffects, availableChaosEffects);
  const chaosLineSet = new Set([...availableChaosLines, ...missingChaosLines]);
  // The game's order first, then any other token (an ELEM line of unknown element).
  const chaosLinePills = [...CHAOS_LINE_TOKENS.filter((t) => chaosLineSet.has(t)), ...[...chaosLineSet].filter((t) => !CHAOS_LINE_TOKENS.includes(t)).sort()];
  const chaosEffectGroupsList = chaosEffectGroups(new Set([...availableChaosEffects, ...missingChaosEffects]), game);
  const showChaosLines = shows("chaosLines") && chaosLinePills.length > 0;
  const showChaosEffects = shows("chaosEffects") && chaosEffectGroupsList.length > 0;
  const showChaos = shows("chaosMinRank") && (showChaosLines || showChaosEffects || draft.betterOwned > 0 || chaosCriteriaActive(draft));
  if (!open) return null;
  return createPortal(
    <Modal label="Gear filters" onBackdrop={onClose} tint="bg-black/70 backdrop-blur-sm">
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-white/10 bg-bg-elev-2 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── header: title + status toggles + close ── */}
        {/* Singularity-only / Exclude-equipped / +0 / T0 / Not reforged live up here (not as a body
            section) because they're meta toggles that the player will flip
            independently of the per-dimension filters below — keeping them
            visible at all times means the status of the current view is
            always one glance away, no scrolling. */}
        <div className="flex items-center gap-4 border-b border-white/8 px-4 py-3">
          <div className="flex items-center gap-2">
            <img src="/img/ui/inven/CM_Btn_Filter.webp" alt="" className="h-5 w-5" />
            <span className="text-[13px] font-semibold text-white">Filters</span>
            <span className="max-w-40 truncate text-[11px] text-white/60" title={scopeLabel}>{scopeLabel}</span>
          </div>
          <div className="ml-8 grid flex-1 grid-cols-3 items-center gap-x-4">
            {shows("singularityOnly") && <Checkbox label="Singularity only" checked={draft.singularityOnly} tone="violet" onChange={() => setDraft({ ...draft, singularityOnly: !draft.singularityOnly })} />}
            <Checkbox label="Hide equipped" checked={!draft.showEquipped} onChange={() => setDraft({ ...draft, showEquipped: !draft.showEquipped })} />
            <Checkbox label="Hide locked" checked={draft.hideLocked} onChange={() => setDraft({ ...draft, hideLocked: !draft.hideLocked })} />
            <Checkbox label="Not in a preset" title="Hide the pieces held by an in-game preset or saved lineup, a local preset, a saved build, a team or the Worklist" checked={draft.notInPreset} onChange={() => setDraft({ ...draft, notInPreset: !draft.notInPreset })} />
            {shows("noGems") && <Checkbox label="No gems" checked={draft.noGems} onChange={() => setDraft({ ...draft, noGems: !draft.noGems })} />}
            {shows("enhanceZero") && <Checkbox label="+0 only" checked={draft.enhanceZero} onChange={() => setDraft({ ...draft, enhanceZero: !draft.enhanceZero })} />}
            {shows("breakthroughZero") && <Checkbox label="T0 only" checked={draft.breakthroughZero} onChange={() => setDraft({ ...draft, breakthroughZero: !draft.breakthroughZero })} />}
            {shows("notReforged") && <Checkbox label="Not reforged" checked={draft.notReforged} onChange={() => setDraft({ ...draft, notReforged: !draft.notReforged })} />}
          </div>
          <button
            onClick={onClose}
            className="grid h-7 w-7 place-items-center rounded-md text-white hover:bg-white/6"
            aria-label="Close"
          >
            <svg viewBox="0 0 14 14" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
              <path d="M3 3 L11 11 M11 3 L3 11" />
            </svg>
          </button>
        </div>

        {/* ── presets: load / save the draft under a name ── */}
        <PresetsRow draft={draft} onLoad={setDraft} scrapCategory={!scrapMode ? null : tab === "special" ? "special" : "gear"} />

        {/* ── body: scrollable sections ── */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {stray.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
              Active, but not for these slots:
              {stray.map((id) => (
                <FPill key={id} active color="#fbbf24" title="Remove this filter" onClick={() => setDraft(clearCriteria(draft, [id]))}>
                  {CRITERIA[id].label} ×
                </FPill>
              ))}
            </div>
          )}
          {/* Search — matches name / slot / rarity / main / sub labels (the
              same `hay` matchesFilters builds). Reintroduced here after the
              old top-bar field was dropped: `query` still lived in the state +
              codec + matchers, so without an input a stale persisted value
              filtered the grid with no way to clear it. */}
          {/* A Scrap rule's slots: the chips above the grid only filter the view. */}
          {scrapMode && (
            <ModalSection label="Slots of this rule" right={<ModeBadge mode="or" />}>
              <SlotBar tab={tab} scrap selected={draft.slots} onToggle={(s) => {
                const next = new Set(draft.slots);
                if (!next.delete(s)) next.add(s);
                setDraft({ ...draft, slots: next });
              }} />
            </ModalSection>
          )}
          <ModalSection label="Search">
            <div className="relative">
              <input
                type="text"
                autoFocus
                value={draft.query}
                onChange={(e) => setDraft({ ...draft, query: e.target.value })}
                placeholder="Name, slot, rarity, stat…"
                className="w-full rounded-md border border-white/10 bg-black/30 px-2.5 py-1.5 pr-7 text-[12px] text-white placeholder:text-white/55 focus:border-cyan-400/40 focus:outline-none"
              />
              {draft.query && (
                <button
                  type="button"
                  onClick={() => setDraft({ ...draft, query: "" })}
                  aria-label="Clear search"
                  className="absolute right-1.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded text-white/70 hover:bg-white/8 hover:text-white"
                >
                  <svg viewBox="0 0 14 14" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
                    <path d="M3 3 L11 11 M11 3 L3 11" />
                  </svg>
                </button>
              )}
            </div>
          </ModalSection>
          {/* Star Level + Grade share a row — both are short pill lists,
              stacking them wastes vertical space the heavier sections
              (stats / sets) below could use. */}
          <div className="flex gap-3 empty:hidden">
            {shows("stars") && <div className="flex-1">
              <ModalSection label="Star Level">
                <div className="flex flex-wrap gap-1.5">
                  <AllPill active={draft.stars.size === 0} onClick={() => setDraft({ ...draft, stars: new Set() })} />
                  {[6, 5, 4, 3, 2, 1].map((n) => {
                    const active = draft.stars.has(n);
                    const { className, title } = pillAvailability(availableStars.has(n), active);
                    return (
                      <FPill
                        key={n}
                        active={active}
                        color="#facc15"
                        className={cx("px-2", className)}
                        title={title}
                        onClick={() => setDraft({ ...draft, stars: toggle(draft.stars, n) })}
                      >
                        {n}★
                      </FPill>
                    );
                  })}
                </div>
              </ModalSection>
            </div>}
            {shows("rarities") && <div className="flex-1">
              <ModalSection label="Grade">
                <div className="flex flex-wrap gap-1.5">
                  <AllPill active={draft.rarities.size === 0} onClick={() => setDraft({ ...draft, rarities: new Set() })} />
                  {(Object.keys(RARITY) as DesignRarity[]).map((k) => {
                    const active = draft.rarities.has(k);
                    const { className, title } = pillAvailability(availableRarities.has(k), active);
                    return (
                      <FPill
                        key={k}
                        active={active}
                        color={RARITY[k].fg}
                        className={className}
                        title={title}
                        onClick={() => setDraft({ ...draft, rarities: toggle(draft.rarities, k) })}
                      >
                        {RARITY[k].label}
                      </FPill>
                    );
                  })}
                </div>
              </ModalSection>
            </div>}
          </div>

          {/* Class restriction + Quality share a row — both are short and
              the column layout reads cleaner stacked horizontally. When no
              piece in the scope is class-locked the class column drops out
              and Quality takes the full row. */}
          <div className="flex gap-3 empty:hidden">
            {shows("classes") && classPills.length > 0 && (
              <div
                className={cx("flex-1", setsActive && "pointer-events-none opacity-40")}
                title={setsActive ? "Disabled while Set Effect is active — armor 4-pc pieces aren't class-locked." : undefined}
              >
                <ModalSection label={slots.includes("weapon") || slots.includes("accessory") ? "Class restriction" : "Class (Module)"} right={<ModeBadge mode="or" />}>
                  <div className="flex flex-wrap gap-1.5">
                    <AllPill active={draft.classes.size === 0} onClick={() => setDraft({ ...draft, classes: new Set() })} />
                    {classPills.map((c) => (
                      <FPill
                        key={c}
                        active={draft.classes.has(c)}
                        className={cx(missingClasses.has(c) && UNAVAILABLE_CLASS)}
                        title={missingClasses.has(c) ? UNAVAILABLE_TITLE : undefined}
                        onClick={() => setDraft({ ...draft, classes: toggle(draft.classes, c) })}
                      >
                        <img src={`/img/ui/class/IG_Turn_Class_${c}.webp`} alt="" className="h-3.5 w-3.5" />
                        {c}
                      </FPill>
                    ))}
                  </div>
                </ModalSection>
              </div>
            )}
            {shows("quality") && <div className="flex-1">
              <ModalSection label="Quality">
                <div className="flex flex-wrap gap-1.5">
                  <AllPill active={draft.quality.size === 0} onClick={() => setDraft({ ...draft, quality: new Set() })} />
                  {QUALITY_TIERS.map((q) => {
                    const active = draft.quality.has(q);
                    const { className, title } = pillAvailability(availableQualities.has(q), active);
                    return (
                      <FPill
                        key={q}
                        active={active}
                        color={QUALITY_TONE[q].bar}
                        className={cx("px-2", className)}
                        title={title}
                        onClick={() => setDraft({ ...draft, quality: toggle(draft.quality, q) })}
                      >
                        {QUALITY_TONE[q].label}
                      </FPill>
                    );
                  })}
                </div>
              </ModalSection>
            </div>}
          </div>

          {shows("reachable") && <div title={QUALITY_REACHABLE_HELP}>
            <ModalSection label="Reachable quality">
              <div className="flex flex-wrap gap-1.5">
                <AllPill active={draft.reachable.size === 0} onClick={() => setDraft({ ...draft, reachable: new Set() })} />
                {QUALITY_TIERS.map((q) => {
                  const active = draft.reachable.has(q);
                  const { className, title } = pillAvailability(availableReachable.has(q), active);
                  return (
                    <FPill
                      key={q}
                      active={active}
                      color={QUALITY_TONE[q].bar}
                      className={cx("px-2", className)}
                      title={title}
                      onClick={() => setDraft({ ...draft, reachable: toggle(draft.reachable, q) })}
                    >
                      {QUALITY_TONE[q].label}
                    </FPill>
                  );
                })}
              </div>
            </ModalSection>
          </div>}

          {shows("talismans") && talismanGroups.length > 0 && (
            <ModalSection label="Talisman effect" right={<ModeBadge mode="or" />}>
              <div className="space-y-1">
                <AllPill active={draft.talismans.size === 0} onClick={() => setDraft({ ...draft, talismans: new Set() })} />
                {talismanGroups.map(({ gives, effects }) => (
                  <div key={gives} className="flex flex-wrap items-center gap-1.5">
                    <span className="w-36 shrink-0 text-[10.5px] text-white/70">{gives}</span>
                    {effects.map(({ effect, text }) => (
                      <FPill
                        key={effect}
                        active={draft.talismans.has(effect)}
                        className={cx(missingTalismans.has(effect) && UNAVAILABLE_CLASS)}
                        title={missingTalismans.has(effect) ? UNAVAILABLE_TITLE : effect}
                        onClick={() => setDraft({ ...draft, talismans: toggle(draft.talismans, effect) })}
                      >
                        {text}
                      </FPill>
                    ))}
                  </div>
                ))}
              </div>
            </ModalSection>
          )}

          {shows("mains") && (mainStats.length > 0 || elementMains.length > 0) && (
            <ModalSection label={`Primary Stat${ofGemmed}`} right={<ModeBadge mode="or" />}>
              <StatPillGrid
                stats={mainStats}
                selected={draft.mains}
                unavailable={missingMains}
                onToggle={(s) => setDraft({ ...draft, mains: toggle(draft.mains, s) })}
              />
              {elementMains.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  <span className="mr-1 text-[10.5px] text-white/70">EE, by element</span>
                  {elementMains.map((t) => (
                    <FPill
                      key={t}
                      active={draft.mains.has(t)}
                      className={cx(missingMains.has(t) && UNAVAILABLE_CLASS)}
                      title={missingMains.has(t) ? UNAVAILABLE_TITLE : chaosTokenTitle(t)}
                      onClick={() => setDraft({ ...draft, mains: toggle(draft.mains, t) })}
                    >
                      <StatIcon stat={splitChaosToken(t).stat} size={12} />
                      {mainNames.get(t) ?? chaosTokenLabel(t)}
                    </FPill>
                  ))}
                </div>
              )}
            </ModalSection>
          )}

          {shows("subs") && subStats.length > 0 && (
            <ModalSection
              label={rolled ? (gemmed ? "Secondary Stat / Gems" : "Secondary Stat") : `Gems${ofGemmed}`}
              right={<ModeToggle mode={draft.subMode} onChange={(m) => setDraft({ ...draft, subMode: m })} />}
            >
              <StatPillGrid
                stats={subStats}
                selected={draft.subs}
                unavailable={missingSubs}
                onToggle={(s) => setDraft({ ...draft, subs: toggle(draft.subs, s) })}
              />
            </ModalSection>
          )}

          {shows("passives") && passivePills.length > 0 && (
            <ModalSection
              label="+15 passive"
              right={
                <span className="flex items-center gap-1.5">
                  <ModeBadge mode="or" />
                  <GradePicker
                    label="Minimum passive grade"
                    value={draft.passiveMinGrade}
                    title={draft.passives.size === 0 ? "Pick a passive first." : `Grade ${draft.passiveMinGrade} or better; C = any grade.`}
                    disabled={draft.passives.size === 0}
                    onChange={(passiveMinGrade) => setDraft({ ...draft, passiveMinGrade })}
                    game={game}
                  />
                </span>
              }
            >
              <div className="flex flex-wrap gap-1.5">
                <AllPill active={draft.passives.size === 0} onClick={() => setDraft({ ...draft, passives: new Set() })} />
                {passivePills.map((family) => (
                  <FPill
                    key={family}
                    active={draft.passives.has(family)}
                    className={cx(missingPassives.has(family) && UNAVAILABLE_CLASS)}
                    title={missingPassives.has(family) ? UNAVAILABLE_TITLE : family}
                    onClick={() => setDraft({ ...draft, passives: toggle(draft.passives, family) })}
                  >
                    {passiveLabel(family)}
                  </FPill>
                ))}
              </div>
            </ModalSection>
          )}

          {shows("copiesKept") && (
            <ModalSection label="Extra copies">
              <label className="flex flex-wrap items-center gap-2 text-[12px] text-white">
                <select value={draft.copiesKept} aria-label="Extra copies" className={SELECT_CLASS} onChange={(e) => setDraft({ ...draft, copiesKept: Number(e.target.value) })}>
                  <option value={0}>All pieces</option>
                  {Array.from({ length: MAX_COPIES_KEPT }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>{`beyond ${n} ${n === 1 ? "copy" : "copies"}`}</option>
                  ))}
                </select>
                <span className="text-[10px] text-white/60">
                  Copies: {[
                    slots.includes("talisman") && "the same talisman with the same main stat",
                    slots.includes("module") && "the same Module effect for the same class, Legendary then best rank kept first",
                  ].filter(Boolean).join("; ")}. Equipped, locked, preset, enhanced or gemmed ones are kept first and never listed. Counted on your whole inventory.
                </span>
              </label>
            </ModalSection>
          )}

          {showChaos && (
            <ModalSection label={!slots.includes("module") ? "Chaos Reactor" : !slots.includes("reactor") ? "Chaos Module" : "Chaos (Reactor / Module)"}>
              <div className="space-y-2.5">
                {showChaosLines && (
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-white/60">Reactor lines</span>
                      <ModeToggle mode={draft.chaosLineMode} onChange={(m) => setDraft({ ...draft, chaosLineMode: m })} />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <AllPill active={draft.chaosLines.size === 0} onClick={() => setDraft({ ...draft, chaosLines: new Set() })} />
                      {chaosLinePills.map((t) => (
                        <FPill
                          key={t}
                          active={draft.chaosLines.has(t)}
                          className={cx(missingChaosLines.has(t) && UNAVAILABLE_CLASS)}
                          title={missingChaosLines.has(t) ? UNAVAILABLE_TITLE : chaosTokenTitle(t)}
                          onClick={() => setDraft({ ...draft, chaosLines: toggle(draft.chaosLines, t) })}
                        >
                          <StatIcon stat={splitChaosToken(t).stat} size={12} />
                          {chaosTokenLabel(t)}
                        </FPill>
                      ))}
                    </div>
                  </div>
                )}
                {shows("reactorRanks") && (
                  <div>
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-white/60">Reactor line ranks</div>
                    <ReactorRanksInputs value={draft.reactorRanks} onChange={(reactorRanks) => setDraft({ ...draft, reactorRanks })} />
                  </div>
                )}
                {shows("betterOwned") && (
                  <div>
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-white/60">Outclassed Reactors</div>
                    <label className="flex flex-wrap items-center gap-2 text-[12px] text-white">
                      <select value={draft.betterOwned} aria-label="Outclassed Reactors" className={SELECT_CLASS} onChange={(e) => setDraft({ ...draft, betterOwned: Number(e.target.value) })}>
                        <option value={0}>All Reactors</option>
                        {Array.from({ length: MAX_BETTER_REACTORS }, (_, i) => i + 1).map((n) => (
                          <option key={n} value={n}>{`with ${n} as good or better`}</option>
                        ))}
                      </select>
                      <span className="text-[10px] text-white/60">
                        As good or better: every line has its match, same stat or element, at the same rank or better. Counted on your whole inventory{scrapMode ? ", without the Reactors another rule offers" : ""}.
                      </span>
                    </label>
                  </div>
                )}
                {showChaosEffects && (
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-white/60">Module effect</span>
                      <ModeBadge mode="or" />
                    </div>
                    <div className="space-y-1">
                      <AllPill active={draft.chaosEffects.size === 0} onClick={() => setDraft({ ...draft, chaosEffects: new Set() })} />
                      {chaosEffectGroupsList.map(({ cls, effects }) => (
                        <div key={cls} className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex w-16 shrink-0 items-center gap-1 text-[10.5px] text-white/70">
                            {cls !== "Other" && <img src={`/img/ui/class/IG_Turn_Class_${cls}.webp`} alt="" className="h-3.5 w-3.5" />}
                            {cls}
                          </span>
                          {effects.map(({ effect, text, title }) => (
                            <FPill
                              key={effect}
                              active={draft.chaosEffects.has(effect)}
                              className={cx("text-left", missingChaosEffects.has(effect) && UNAVAILABLE_CLASS)}
                              title={missingChaosEffects.has(effect) ? UNAVAILABLE_TITLE : title}
                              onClick={() => setDraft({ ...draft, chaosEffects: toggle(draft.chaosEffects, effect) })}
                            >
                              {text}
                            </FPill>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-white/60">Minimum rank</div>
                  <div className="flex flex-wrap gap-1.5">
                    {CHAOS_MIN_RANKS.map(({ grade, label, rank }) => (
                      grade === 0 ? (
                        <AllPill key={grade} active={draft.chaosMinRank === 0} onClick={() => setDraft({ ...draft, chaosMinRank: 0 })} />
                      ) : (
                        <FPill
                          key={grade}
                          active={draft.chaosMinRank === grade}
                          color={rank?.color}
                          className="px-2 font-bold"
                          title={`A reactor line or a module effect at rank ${rank?.letter ?? label} or better`}
                          onClick={() => setDraft({ ...draft, chaosMinRank: draft.chaosMinRank === grade ? 0 : grade })}
                        >
                          {label}
                        </FPill>
                      )
                    ))}
                  </div>
                </div>
                <div className="text-[10px] text-white/60">
                  Leaves out the other pieces, unless a filter of theirs is on too. Lines pick Reactors, effects pick Modules; the rank applies to the lines or effect picked (any of them when none is). The game's ranks run SSS, SS, S, AAA, AA, A, B, C, D, E.
                </div>
              </div>
            </ModalSection>
          )}

          {shows("baseRolls") && <ModalSection label="Base rolls">
            <BaseRollsInputs value={draft.baseRolls} onChange={(baseRolls) => setDraft({ ...draft, baseRolls })} />
            <div className="mt-1.5 text-[10px] text-white/60">
              Initial tiers of the sub-stats, best line first, before reforge and enhancement. Every line must match; X = any. Not inverts the pattern. Special Gear never passes.
            </div>
          </ModalSection>}

          {shows("armorSets") && setPills.length > 0 && (
            <div
              className={cx(classActive && "pointer-events-none opacity-40")}
              title={classActive ? "Disabled while Class restriction is active — class-locked pieces don't carry an armor 4-pc set." : undefined}
            >
              <ModalSection label="Set Effect" right={<ModeBadge mode="or" />}>
                <div className="flex flex-wrap gap-1.5">
                  <AllPill active={draft.armorSets.size === 0} onClick={() => setDraft({ ...draft, armorSets: new Set() })} />
                  {setPills.map(([id, name]) => (
                    <FPill
                      key={id}
                      active={draft.armorSets.has(id)}
                      className={cx(missingSets.has(id) && UNAVAILABLE_CLASS)}
                      title={missingSets.has(id) ? UNAVAILABLE_TITLE : undefined}
                      onClick={() => setDraft({ ...draft, armorSets: toggle(draft.armorSets, id) })}
                    >
                      {name}
                    </FPill>
                  ))}
                </div>
              </ModalSection>
            </div>
          )}

        </div>

        {/* ── footer: reset / cancel / apply ── */}
        <div className="flex items-center justify-between border-t border-white/8 px-4 py-3">
          <button
            onClick={() => setDraft(emptyFilters())}
            className="rounded-md border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-[12px] font-semibold text-rose-100 hover:bg-rose-500/25"
          >
            Clear Filter
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="rounded-md border border-white/10 bg-white/3 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-white/6"
            >
              Cancel
            </button>
            <button
              onClick={() => { onApply(draft); onClose(); }}
              className="rounded-md border border-cyan-400/40 bg-cyan-500/20 px-4 py-1.5 text-[12px] font-semibold text-cyan-100 shadow-[0_0_18px_-6px_rgba(34,211,238,0.6)] hover:bg-cyan-500/30"
            >
              Apply
            </button>
          </div>
        </div>
      </div>
    </Modal>,
    document.body,
  );
}

/** Section frame used inside the FilterModal — label + optional right slot
 *  (for the per-section mode badge / toggle) above the controls. */
function ModalSection({ label, children, right }: { label: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="rounded-md border border-white/7 bg-black/20 px-3 py-2.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-white/70">{label}</span>
        {right}
      </div>
      {children}
    </div>
  );
}

/** "All" reset pill — appears at the head of each section and clears that
 *  section's selection in one click. Active when no chip is selected. */
function AllPill({ active, onClick }: { active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={cx(
        "inline-flex h-6 items-center rounded-md border px-2 text-[10.5px] font-semibold uppercase tracking-wider transition-colors",
        active
          ? "border-cyan-400/60 bg-cyan-500/15 text-cyan-100"
          : "border-white/10 bg-black/30 text-white hover:bg-white/5",
      )}
    >
      All
    </button>
  );
}
