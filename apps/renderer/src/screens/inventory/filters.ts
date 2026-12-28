/**
 * Inventory filter + tab state — the filter shape, its session codec, the
 * sub-tab slot groups and the matching predicates.
 */
import { jsonWithSets } from "../../hooks/usePersistedState.js";
import { STAT, type DesignRarity, type SlotId } from "../../design/tokens.js";
import type { UiMainStat, UiPiece } from "../../design/adapter.js";
import { qualityTierFromScore, type QualityTier } from "../../lib/quality.js";
import { baseStage } from "../../lib/solver/reroll.js";
import { gradeAtLeast, isSingularityGrade, passiveOfUiPiece, type SingularityGrade } from "../../lib/singularityPassives.js";
import { MAX_BETTER_REACTORS } from "../../lib/inventory/betterReactors.js";
import { MAX_COPIES_KEPT } from "../../lib/inventory/copies.js";
import { NO_REACTOR_RANKS, chaosCriteriaActive, isChaosMinRank, matchesChaos, reactorRanksActive, readReactorRanks, type ReactorRanks } from "../../lib/chaos/chaosFilter.js";

// Gear-rollable stat keys — everything in `STAT` minus the three set-only
// stats (lifesteal / counter / enterAp) which never appear as a piece's
// main or sub, and the combat-only EE main `avoid` (never a main filter nor
// a sub sort). Used to populate the Main / Sub filter pill lists and the
// "sort by sub" dropdown.
export const GEAR_STATS: string[] = Object.keys(STAT).filter(
  (k) => k !== "lifesteal" && k !== "counter" && k !== "enterAp" && k !== "avoid",
);

// ── filter state ────────────────────────────────────────────────────────
export interface FilterState {
  slots: Set<SlotId>;
  rarities: Set<DesignRarity>;
  stars: Set<number>;
  quality: Set<QualityTier>;
  /** Reachable quality tiers — OR semantics on `reachableTier` (the tier with
   *  the Transistone potential, the current one without). */
  reachable: Set<QualityTier>;
  /** Selected main-stat keys — OR semantics (a piece passes if any of its
   *  mains is in the set). Mains only ever have AND-impossible single-stat
   *  semantics for gear (helmet has 1 main); talismans/EE expose multiple
   *  mains but those still read better as OR (player asks "which pieces
   *  give me HP% OR ATK%"). `dmgUp@CET_FIRE` = an EE main against that element
   *  only (`mainTokenOf`); `dmgUp` alone takes them all. */
  mains: Set<string>;
  /** Selected sub-stat keys (a Talisman's or EE's gems) + the operator that joins them. OR matches if
   *  ANY listed sub is on the piece; AND requires ALL listed subs. */
  subs: Set<string>;
  subMode: "or" | "and";
  /** Selected armor 4-pc set IDs — OR semantics. Only matches armor pieces
   *  that belong to one of the listed sets. */
  armorSets: Set<string>;
  /** Talisman effects (`talismanEffectOf`) — OR semantics. */
  talismans: Set<string>;
  /** Class-restricted pieces only — pills hold display class names
   *  ("Striker", "Mage", "Ranger", "Defender", "Healer"). OR semantics.
   *  Pieces without a classLimit (the vast majority of generic gear) fail
   *  this filter the moment any chip is active. */
  classes: Set<string>;
  /** Equipped-piece visibility. `true` (default) shows them; `false` hides
   *  them — exposed in the modal as a "Hide equipped" checkbox
   *  (inverted polarity to match the in-game wording). */
  showEquipped: boolean;
  /** "Hide locked" — any piece can be locked. */
  hideLocked: boolean;
  /** "Not in a preset" — nothing keeps the piece (`UiPiece.uses`); one whose
   *  uses are unknown never passes. */
  notInPreset: boolean;
  /** "Never use only" — the pieces marked "Never use" (`UiPiece.neverUse`). */
  neverUse: boolean;
  /** "+0 only" — enhance level 0. */
  enhanceZero: boolean;
  /** "T0 only" — no breakthrough (`bt === 0`). */
  breakthroughZero: boolean;
  /** "Not reforged" — no reforge proc spent (`reforge.n === 0`). */
  notReforged: boolean;
  /** "No gems" — a Talisman / EE with nothing in its gem slots. */
  noGems: boolean;
  /** Base rolls pattern — the base stages of the piece's sub lines sorted
   *  best first, padded with 0 to 4 lines, compared line by line to `lines`
   *  with `op`: every line must satisfy `stage <op> value`, a `null` line
   *  (X) is free, `not` inverts the result. Four `null` lines = inactive.
   *  Special Gear (no rolled subs) fails an active pattern, inverted or not. */
  baseRolls: BaseRollsFilter;
  /** +15 passive families (the Singularity option's name) — OR semantics: a
   *  piece passes when it carries one of them at `passiveMinGrade` or better.
   *  A piece below +15 has no passive and fails an active set. */
  passives: Set<string>;
  /** Minimum grade of the +15 passive section — "C" = any; inert while
   *  `passives` is empty. */
  passiveMinGrade: SingularityGrade;
  /** Chaos section (`lib/chaos/chaosFilter.ts`): reactor line tokens
   *  (`atkPct`, `dmgUp@CET_FIRE`), joined by `chaosLineMode`; module effects
   *  (`UO_MODULE_*`, OR); the minimum rank (`OptionGrade` at most, 0 = any).
   *  Any of them active leaves out the other pieces, unless a criterion of
   *  theirs is active too (`matchesFilters`). */
  chaosLines: Set<string>;
  chaosLineMode: "or" | "and";
  chaosEffects: Set<string>;
  chaosMinRank: number;
  /** The kind and ranks a reactor's lines must hold together. */
  reactorRanks: ReactorRanks;
  /** The talismans and modules beyond the first N copies (`lib/inventory/copies.ts`); 0 = off. */
  copiesKept: number;
  /** The Reactors with at least N owned ones as good or better (`lib/inventory/betterReactors.ts`); 0 = off. */
  betterOwned: number;
  singularityOnly: boolean;
  query: string;
}

export type BaseRollsOp = "gte" | "gt" | "eq" | "lte" | "lt";
/** A base tier 0..4, or `null` = X (any). */
export type BaseRollsLine = number | null;
export interface BaseRollsFilter {
  op: BaseRollsOp;
  lines: [BaseRollsLine, BaseRollsLine, BaseRollsLine, BaseRollsLine];
  /** Inverts the pattern: the piece passes when it does NOT match it. */
  not: boolean;
}

export function emptyFilters(): FilterState {
  return {
    slots: new Set(),
    rarities: new Set(),
    stars: new Set(),
    quality: new Set(),
    reachable: new Set(),
    mains: new Set(),
    subs: new Set(),
    subMode: "or",
    armorSets: new Set(),
    talismans: new Set(),
    classes: new Set(),
    showEquipped: true,
    hideLocked: false,
    notInPreset: false,
    neverUse: false,
    enhanceZero: false,
    breakthroughZero: false,
    notReforged: false,
    noGems: false,
    baseRolls: { op: "gte", lines: [null, null, null, null], not: false },
    passives: new Set(),
    passiveMinGrade: "C",
    chaosLines: new Set(),
    chaosLineMode: "or",
    chaosEffects: new Set(),
    chaosMinRank: 0,
    reactorRanks: { ...NO_REACTOR_RANKS },
    copiesKept: 0,
    betterOwned: 0,
    singularityOnly: false,
    query: "",
  };
}

// Persistence codec for the inventory filter shape — wraps the Set<>-typed
// fields so they survive a JSON round-trip via sessionStorage
// (`useSessionState`). The deserializer overlays stored values on top of
// `emptyFilters()` so older sessions missing newer non-Set fields (e.g.
// `subMode`) get the current defaults instead of undefined.
const _setCodec = jsonWithSets<FilterState>(["slots", "rarities", "stars", "quality", "reachable", "mains", "subs", "armorSets", "talismans", "classes", "passives", "chaosLines", "chaosEffects"]);
export const FILTER_CODEC = {
  serialize: _setCodec.serialize,
  deserialize: (raw: string): FilterState => {
    const parsed = _setCodec.deserialize!(raw) as Partial<FilterState>;
    // Drop undefined entries so spread doesn't reintroduce them and unset
    // the default for fields the storage simply didn't have at the time.
    const clean = Object.fromEntries(
      Object.entries(parsed).filter(([, v]) => v !== undefined),
    ) as Partial<FilterState>;
    const out = { ...emptyFilters(), ...clean };
    out.baseRolls = readBaseRolls(clean.baseRolls);
    // A missing or unknown grade reads C (any grade).
    out.passiveMinGrade = isSingularityGrade(clean.passiveMinGrade) ? clean.passiveMinGrade : "C";
    out.chaosLineMode = clean.chaosLineMode === "and" ? "and" : "or";
    out.chaosMinRank = isChaosMinRank(clean.chaosMinRank) ? clean.chaosMinRank : 0;
    out.reactorRanks = readReactorRanks(clean.reactorRanks);
    const count = (v: unknown, max: number) => (typeof v === "number" && Number.isInteger(v) && v > 0 && v <= max ? v : 0);
    out.copiesKept = count(out.copiesKept, MAX_COPIES_KEPT);
    out.betterOwned = count(out.betterOwned, MAX_BETTER_REACTORS);
    return out;
  },
};

/** The stored Base rolls filter, current shape or G62's `{ min, mode }`
 *  (`atLeast` → `gte`, `below` → `lt`, a 0 minimum → X). A missing `not`
 *  reads false. Anything else reads the inactive default. */
function readBaseRolls(raw: unknown): BaseRollsFilter {
  const fallback = emptyFilters().baseRolls;
  if (!raw || typeof raw !== "object") return fallback;
  const r = raw as { op?: unknown; lines?: unknown; not?: unknown; min?: unknown; mode?: unknown };
  const ops: BaseRollsOp[] = ["gte", "gt", "eq", "lte", "lt"];
  const tier = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 4;
  if (typeof r.op === "string" && ops.includes(r.op as BaseRollsOp) && Array.isArray(r.lines) && r.lines.length === 4) {
    return {
      op: r.op as BaseRollsOp,
      lines: r.lines.map((v) => (tier(v) ? v : null)) as BaseRollsFilter["lines"],
      not: r.not === true,
    };
  }
  if ((r.mode === "atLeast" || r.mode === "below") && Array.isArray(r.min) && r.min.length === 4) {
    return {
      op: r.mode === "atLeast" ? "gte" : "lt",
      lines: r.min.map((v) => (tier(v) && v > 0 ? v : null)) as BaseRollsFilter["lines"],
      not: false,
    };
  }
  return fallback;
}
export const FILTERS_STORAGE_KEY = "gs.inv.filters.v3";

// ── tab state ──────────────────────────────────────────────────────────
// Three coarse buckets surfaced as sub-tabs above the grid. "Gear" covers
// the rolled-substat slots (the gear-solver's bread and butter); "Special
// Gear" isolates the slots without rolled subs, as the game does: talisman +
// EE (gems) and the Chaos reactor + module (their lines and prisms) — no
// Quality score. "All" stays as a no-filter escape hatch.
export type InvTab = "all" | "gear" | "special";
export const TAB_SLOTS: Record<InvTab, SlotId[]> = {
  all:     ["weapon", "accessory", "helmet", "armor", "gloves", "boots", "exclusive", "talisman", "reactor", "module"],
  gear:    ["weapon", "accessory", "helmet", "armor", "gloves", "boots"],
  special: ["exclusive", "talisman", "reactor", "module"],
};
export function matchesTab(p: UiPiece, tab: InvTab): boolean {
  if (tab === "all") return true;
  if (!p.slot) return false;
  return TAB_SLOTS[tab].includes(p.slot);
}

// ── criteria and the slots they speak of ─────────────────────────────────
/** An EE conditional main as a `mains` value: `dmgUp@CET_FIRE`; null on any
 *  other main. */
export function mainTokenOf(m: UiMainStat): string | null {
  return m.element ? `${m.stat}@${m.element}` : null;
}

/** A Talisman's effect, as its card names it ("Chain Point Generation:
 *  Critical Hit"); its own name when the tables carry none. Null elsewhere. */
export function talismanEffectOf(p: UiPiece): string | null {
  return p.slot === "talisman" ? p.multiTierPassive?.name?.trim() || p.name : null;
}

const ARMOR: SlotId[] = ["helmet", "armor", "gloves", "boots"];
const ROLLED = TAB_SLOTS.gear;
const GEMMED: SlotId[] = ["exclusive", "talisman"];
const CHAOS: SlotId[] = ["reactor", "module"];

interface Criterion {
  label: string;
  /** The slots whose pieces have it; the others never tell it apart (an EE is
   *  always 6★) or don't have it at all. */
  slots: readonly SlotId[];
  active: (f: FilterState) => boolean;
  /** The fields it holds, at rest. */
  off: () => Partial<FilterState>;
}

/** The criteria that don't speak of every slot. The rest (slots, Hide
 *  equipped, Hide locked, Not in a preset, Never use, search) goes with any piece. */
export const CRITERIA = {
  singularityOnly: { label: "Singularity only", slots: ROLLED, active: (f) => f.singularityOnly, off: () => ({ singularityOnly: false }) },
  enhanceZero: { label: "+0 only", slots: [...ROLLED, ...GEMMED], active: (f) => f.enhanceZero, off: () => ({ enhanceZero: false }) },
  breakthroughZero: { label: "T0 only", slots: ROLLED, active: (f) => f.breakthroughZero, off: () => ({ breakthroughZero: false }) },
  notReforged: { label: "Not reforged", slots: ROLLED, active: (f) => f.notReforged, off: () => ({ notReforged: false }) },
  noGems: { label: "No gems", slots: GEMMED, active: (f) => f.noGems, off: () => ({ noGems: false }) },
  stars: { label: "Star Level", slots: [...ROLLED, "talisman"], active: (f) => f.stars.size > 0, off: () => ({ stars: new Set() }) },
  rarities: { label: "Grade", slots: [...ROLLED, ...CHAOS], active: (f) => f.rarities.size > 0, off: () => ({ rarities: new Set() }) },
  classes: { label: "Class restriction", slots: ["weapon", "accessory", "module"], active: (f) => f.classes.size > 0, off: () => ({ classes: new Set() }) },
  quality: { label: "Quality", slots: ROLLED, active: (f) => f.quality.size > 0, off: () => ({ quality: new Set() }) },
  reachable: { label: "Reachable quality", slots: ROLLED, active: (f) => f.reachable.size > 0, off: () => ({ reachable: new Set() }) },
  mains: { label: "Primary Stat", slots: [...ROLLED, ...GEMMED], active: (f) => f.mains.size > 0, off: () => ({ mains: new Set() }) },
  subs: { label: "Secondary Stat", slots: [...ROLLED, ...GEMMED], active: (f) => f.subs.size > 0, off: () => ({ subs: new Set() }) },
  talismans: { label: "Talisman effect", slots: ["talisman"], active: (f) => f.talismans.size > 0, off: () => ({ talismans: new Set() }) },
  passives: { label: "+15 passive", slots: ROLLED, active: (f) => f.passives.size > 0, off: () => ({ passives: new Set(), passiveMinGrade: "C" }) },
  chaosLines: { label: "Reactor lines", slots: ["reactor"], active: (f) => f.chaosLines.size > 0, off: () => ({ chaosLines: new Set() }) },
  reactorRanks: { label: "Line ranks", slots: ["reactor"], active: (f) => reactorRanksActive(f.reactorRanks), off: () => ({ reactorRanks: { ...NO_REACTOR_RANKS } }) },
  betterOwned: { label: "Outclassed", slots: ["reactor"], active: (f) => f.betterOwned > 0, off: () => ({ betterOwned: 0 }) },
  copiesKept: { label: "Extra copies", slots: ["talisman", "module"], active: (f) => f.copiesKept > 0, off: () => ({ copiesKept: 0 }) },
  chaosEffects: { label: "Module effect", slots: ["module"], active: (f) => f.chaosEffects.size > 0, off: () => ({ chaosEffects: new Set() }) },
  chaosMinRank: { label: "Minimum rank", slots: CHAOS, active: (f) => f.chaosMinRank > 0, off: () => ({ chaosMinRank: 0 }) },
  baseRolls: { label: "Base rolls", slots: ROLLED, active: (f) => baseRollsActive(f.baseRolls), off: () => ({ baseRolls: emptyFilters().baseRolls }) },
  armorSets: { label: "Set Effect", slots: ARMOR, active: (f) => f.armorSets.size > 0, off: () => ({ armorSets: new Set() }) },
} satisfies Record<string, Criterion>;
export type CriterionId = keyof typeof CRITERIA;
const CRITERION_IDS = Object.keys(CRITERIA) as CriterionId[];

/** The slots a tab shows; on Gear › Scrap never the EE, which nobody scraps. */
export function tabSlots(tab: InvTab, scrap = false): SlotId[] {
  return scrap ? TAB_SLOTS[tab].filter((s) => s !== "exclusive") : TAB_SLOTS[tab];
}

/** The slots a view shows: the chips ticked, else the tab's. */
export function scopeSlots(tab: InvTab, slots: ReadonlySet<SlotId>, scrap = false): SlotId[] {
  return slots.size > 0 ? [...slots] : tabSlots(tab, scrap);
}

/** Whether a piece of one of `slots` can be told apart by the criterion. */
export function criterionSpeaksOf(id: CriterionId, slots: readonly SlotId[]): boolean {
  return (CRITERIA[id].slots as readonly SlotId[]).some((s) => slots.includes(s));
}

/** The active criteria that speak of none of `slots`: the modal shows no
 *  section for them, so the view names them. */
export function strayCriteria(f: FilterState, slots: readonly SlotId[]): CriterionId[] {
  return CRITERION_IDS.filter((id) => CRITERIA[id].active(f) && !criterionSpeaksOf(id, slots));
}

/** `f` without `ids` (the same object when there is none). */
export function clearCriteria(f: FilterState, ids: readonly CriterionId[]): FilterState {
  return ids.length === 0 ? f : Object.assign({ ...f }, ...ids.map((id) => CRITERIA[id].off())) as FilterState;
}

/** Gear › Scrap's two lists of rules, by the tab whose pieces they judge. */
export type ScrapCategory = Exclude<InvTab, "all">;
export const SCRAP_CATEGORIES: readonly ScrapCategory[] = ["gear", "special"];

/** The category `f` can only be about, by its slots and criteria; null when it
 *  fits both (Hide equipped…) or neither. */
export function categoryOf(f: FilterState): ScrapCategory | null {
  const fits = SCRAP_CATEGORIES.filter((c) => {
    const slots = tabSlots(c, true).filter((s) => f.slots.size === 0 || f.slots.has(s));
    return slots.length > 0 && strayCriteria(f, slots).length === 0;
  });
  return fits.length === 1 ? fits[0]! : null;
}

/** The criteria a Chaos piece never has: with one active, it needs a Chaos
 *  criterion of its own to stay (`matchesFilters`). */
const EQUIPMENT_ONLY: readonly CriterionId[] = [
  "singularityOnly", "enhanceZero", "breakthroughZero", "notReforged", "noGems", "stars", "quality", "reachable", "mains", "subs", "talismans", "passives", "baseRolls", "armorSets",
];

/** Base stages of the piece's sub lines, best first, padded with 0 to 4
 *  lines — before reforge (`baseStage`, the Transistone's notion) and
 *  enhancement. Talisman / EE carry gems, no rolled subs: 0/0/0/0. */
export function baseRollPattern(p: UiPiece): number[] {
  const stages = p.subs.map((s) => baseStage({ ticks: s.lv, reforgeTicks: s.reforges })).sort((a, b) => b - a).slice(0, 4);
  while (stages.length < 4) stages.push(0);
  return stages;
}

/** The tier the piece would reach if its best line went up to stage 4 (3 when
 *  it already has a stage-4 line) with a Transistone (`QualityScore.reachable`) — its current tier when it has no
 *  such potential, null when it has no quality score (Talisman / EE, un-rolled). */
export function reachableTier(p: UiPiece): QualityTier | null {
  const q = p.quality;
  return q ? qualityTierFromScore(q.reachable ?? q.current, q.max) : null;
}

/** No rolled sub line to compare — the same test that makes the Quality
 *  score null (`qualityScore`): a Talisman / EE slot, or no subs at all. */
function hasNoRolledSubs(p: UiPiece): boolean {
  return p.slot === "talisman" || p.slot === "exclusive" || p.subs.length === 0;
}

function baseRollsActive(b: BaseRollsFilter): boolean {
  return b.lines.some((v) => v !== null);
}

function compareStage(op: BaseRollsOp, stage: number, v: number): boolean {
  switch (op) {
    case "gte": return stage >= v;
    case "gt":  return stage > v;
    case "eq":  return stage === v;
    case "lte": return stage <= v;
    case "lt":  return stage < v;
  }
}

/** Whether a piece passes every active criterion. Chaos pieces (Reactor,
 *  Module) and the others share no main, sub, star…: each of the two is judged
 *  on its own criteria, and left out while only the other's are active. So
 *  "main ATK%" plus "line ATK%" keeps the talismans and the reactors with it. */
export function matchesFilters(p: UiPiece, f: FilterState): boolean {
  if (f.slots.size > 0 && (!p.slot || !f.slots.has(p.slot))) return false;
  if (f.rarities.size > 0 && !f.rarities.has(p.rarity)) return false;
  // Equipped pieces hidden when the player ticked "Hide equipped"
  // in the modal — useful when looking for swappable inventory.
  if (!f.showEquipped && p.status === "equipped") return false;
  if (f.hideLocked && p.locked) return false;
  if (f.notInPreset && p.uses?.length !== 0) return false;
  if (f.neverUse && !p.neverUse) return false;
  if (f.copiesKept > 0 && !(p.copy !== undefined && p.copy > f.copiesKept)) return false;
  if (f.betterOwned > 0 && !(p.better !== undefined && p.better >= f.betterOwned)) return false;
  // Trim before testing so a whitespace-only query is a no-op here too —
  // otherwise it filters the grid while `activeFilterCount` (which trims)
  // shows no active filter, an invisible mismatch.
  const q = f.query.trim().toLowerCase();
  if (q && !p.searchText.includes(q)) return false;
  // Strict semantic: the piece must be EXCLUSIVE to one of the selected
  // classes. Unrestricted gear (classLimit === null) fails — keeps the filter
  // focused on "show me my class-locked pieces". A Reactor has no class: it
  // stays when picked by its lines.
  const byLines = p.chaos?.kind === "reactor" && (f.chaosLines.size > 0 || reactorRanksActive(f.reactorRanks) || f.betterOwned > 0);
  if (f.classes.size > 0 && !byLines && (!p.classLimit || !f.classes.has(p.classLimit))) return false;
  const chaosActive = chaosCriteriaActive(f);
  const equipmentActive = EQUIPMENT_ONLY.some((id) => CRITERIA[id].active(f));
  if (p.chaos) return chaosActive ? matchesChaos(p.chaos, f) : !equipmentActive;
  if (chaosActive && !equipmentActive) return false;
  return matchesEquipment(p, f);
}

/** The criteria of a piece other than Chaos. */
function matchesEquipment(p: UiPiece, f: FilterState): boolean {
  if (f.singularityOnly && !p.singularity) return false;
  if (f.stars.size > 0 && !f.stars.has(p.stars)) return false;
  if (f.quality.size > 0) {
    // Talisman / EE return null (no rolled subs to score) — they're
    // excluded the moment a quality chip is active, since "Excellent" is
    // meaningless for gem-bearing slots.
    if (!p.quality || !f.quality.has(p.quality.tier)) return false;
  }
  if (f.reachable.size > 0) {
    // Same exclusion as Quality: no score, no reachable tier.
    const t = reachableTier(p);
    if (!t || !f.reachable.has(t)) return false;
  }
  if (f.mains.size > 0) {
    // OR semantics — a piece passes if ANY of its main-stat keys is in the
    // selection. Pieces with no mains (shouldn't happen for armor/weapon
    // but defensively) never match.
    const picked = (m: UiMainStat) => {
      const token = mainTokenOf(m);
      return f.mains.has(m.stat) || (token !== null && f.mains.has(token));
    };
    if (!p.main.some(picked)) return false;
  }
  if (f.subs.size > 0) {
    const pieceSubs = new Set(p.subs.map((s) => s.stat));
    if (f.subMode === "and") {
      // AND — every selected sub must appear on the piece.
      for (const s of f.subs) if (!pieceSubs.has(s)) return false;
    } else {
      // OR — at least one selected sub must appear.
      let any = false;
      for (const s of f.subs) if (pieceSubs.has(s)) { any = true; break; }
      if (!any) return false;
    }
  }
  if (f.armorSets.size > 0) {
    // Weapon / accessory / talisman / EE all return false here — armor sets
    // only apply to the four armor slots that carry an `armorSetId`.
    if (!p.armorSetId || !f.armorSets.has(p.armorSetId)) return false;
  }
  if (f.talismans.size > 0) {
    const effect = talismanEffectOf(p);
    if (effect === null || !f.talismans.has(effect)) return false;
  }
  if (f.enhanceZero && p.enhance !== 0) return false;
  if (f.breakthroughZero && p.bt !== 0) return false;
  if (f.notReforged && p.reforge.n !== 0) return false;
  if (f.noGems && (!p.gemSlots || p.gemSlots.some((s) => s.gem) || p.subs.length > 0)) return false;
  if (baseRollsActive(f.baseRolls)) {
    // Gem-bearing pieces have no pattern to read (0/0/0/0 would pass a
    // "less than") — they fail before the inversion, like Quality.
    if (hasNoRolledSubs(p)) return false;
    const stages = baseRollPattern(p);
    const { op, lines, not } = f.baseRolls;
    const match = lines.every((v, i) => v === null || compareStage(op, stages[i] ?? 0, v));
    if (match === not) return false;
  }
  if (f.passives.size > 0) {
    const passive = passiveOfUiPiece(p);
    if (!passive || !f.passives.has(passive.family)) return false;
    if (!passive.grade || !gradeAtLeast(passive.grade, f.passiveMinGrade)) return false;
  }
  return true;
}

/** How many filter dimensions are currently non-default — surfaced as a
 *  badge on the collapsed strip so the user knows whether collapsing hid
 *  anything load-bearing. Slots are NOT counted here: they live in their
 *  own always-visible SlotBar above the grid, so collapsing the filter
 *  panel never hides them. */
export function activeFilterCount(f: FilterState): number {
  let n = 0;
  if (f.rarities.size > 0) n++;
  if (f.stars.size > 0) n++;
  if (f.quality.size > 0) n++;
  if (f.reachable.size > 0) n++;
  if (f.mains.size > 0) n++;
  if (f.subs.size > 0) n++;
  if (f.armorSets.size > 0) n++;
  if (f.talismans.size > 0) n++;
  if (f.classes.size > 0) n++;
  if (!f.showEquipped) n++;
  if (f.hideLocked) n++;
  if (f.notInPreset) n++;
  if (f.neverUse) n++;
  if (f.enhanceZero) n++;
  if (f.breakthroughZero) n++;
  if (f.notReforged) n++;
  if (f.noGems) n++;
  if (baseRollsActive(f.baseRolls)) n++;
  if (f.passives.size > 0) n++;
  if (chaosCriteriaActive(f)) n++;
  if (f.singularityOnly) n++;
  if (f.query.trim() !== "") n++;
  return n;
}
