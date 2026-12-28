/**
 * Gear › Scrap's filter rules: two lists of `FilterState`s, Gear's and Special
 * Gear's, each judging its own pieces only. A piece is shown when it passes at
 * least one rule of its list (OR between rules, AND inside a rule as on
 * Pieces). What is shown may be sold: an empty list, or a rule with nothing
 * picked, shows no piece, never all of them. The lists live in the session keys
 * `gs.gear.scrap.filters` and `.specialFilters` through `rulesCodec`; every
 * update returns a new array so React sees the change.
 */
import type { UiPiece } from "../../design/adapter.js";
import { RARITY, SLOT_BY, type DesignRarity } from "../../design/tokens.js";
import { QUALITY_LABEL, QUALITY_TIERS } from "../quality.js";
import { FILTER_CODEC, TAB_SLOTS, activeFilterCount, matchesFilters, matchesTab, type BaseRollsOp, type FilterState, type InvTab, type ScrapCategory } from "../../screens/inventory/filters.js";
import { scrapDefaultPresets } from "../storage/inventoryFilterPresets.js";
import { withBetterReactors } from "./betterReactors.js";
import { passiveLabel } from "../singularityPassives.js";
import { CHAOS_MIN_RANKS, chaosTokenLabel, reactorRanksActive, reactorRanksLabel } from "../chaos/chaosFilter.js";

export type ScrapRules = FilterState[];

/** Nothing picked yet: neither a slot nor a criterion. */
export function isBlankRule(f: FilterState): boolean {
  return f.slots.size === 0 && activeFilterCount(f) === 0;
}

export function matchesAnyRule(p: UiPiece, rules: readonly FilterState[]): boolean {
  return rules.some((f) => !isBlankRule(f) && matchesFilters(p, f));
}

/** Whether one of `category`'s `rules` offers `p`: a rule judges its own
 *  category only, and an EE is never offered. */
export function offeredBy(p: UiPiece, category: ScrapCategory, rules: readonly FilterState[]): boolean {
  return p.slot !== "exclusive" && matchesTab(p, category) && matchesAnyRule(p, rules);
}

/** Whether Gear › Scrap offers `p`. */
export function matchesScrap(p: UiPiece, rules: Record<ScrapCategory, readonly FilterState[]>): boolean {
  return offeredBy(p, "gear", rules.gear) || offeredBy(p, "special", rules.special);
}

/** What Gear › Scrap offers on `tab`, whatever its slot buttons hide. */
export function offeredOn(pieces: readonly UiPiece[], tab: InvTab, rules: Record<ScrapCategory, readonly FilterState[]>): UiPiece[] {
  return pieces.filter((p) => matchesTab(p, tab) && matchesScrap(p, rules));
}

/** `ui` with, on each Reactor, how many of those Scrap leaves alone are as good
 *  or better: one another rule already offers doesn't count, so selling all of
 *  what the rules offer still leaves that many. */
export function withBetterKept(ui: UiPiece[], special: readonly FilterState[]): UiPiece[] {
  const rules = special.filter((f) => f.betterOwned === 0);
  const limits = [...new Set(special.map((f) => f.betterOwned))].filter((n) => n > 0).sort((a, b) => a - b);
  let out = withBetterReactors(ui, (p) => !offeredBy(p, "special", rules));
  // A rule asking for more better ones doesn't count those a rule asking for
  // fewer offers either: each keeps its own number.
  for (let i = 1; i < limits.length; i++) {
    rules.push(...special.filter((f) => f.betterOwned === limits[i - 1]));
    const offered = new Map(out.flatMap((p) => (offeredBy(p, "special", rules) ? [[p.id, p] as const] : [])));
    out = withBetterReactors(out, (p) => !offered.has(p.id)).map((p) => offered.get(p.id) ?? p);
  }
  return out;
}

/** The rules Gear › Scrap opens a category on: one per Scrap default filter set. */
export function defaultRules(category: ScrapCategory): ScrapRules {
  return scrapDefaultPresets(category).map((p) => p.filters);
}

/** Session codec of a category's list: a JSON array of `FILTER_CODEC` objects,
 *  an empty one kept empty. Reads an array, or a single object (the one-filter
 *  format, one rule); an unreadable value, or an array holding no object, reads
 *  the default rules. */
export const rulesCodec = (category: ScrapCategory) => ({
  serialize: (rules: ScrapRules): string => `[${rules.map((f) => FILTER_CODEC.serialize!(f)).join(",")}]`,
  deserialize: (raw: string): ScrapRules => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return defaultRules(category);
    }
    if (Array.isArray(parsed) && parsed.length === 0) return [];
    const isObject = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
    const entries = Array.isArray(parsed) ? parsed.filter(isObject) : isObject(parsed) ? [parsed] : [];
    if (entries.length === 0) return defaultRules(category);
    return entries.map((e) => FILTER_CODEC.deserialize(JSON.stringify(e)));
  },
});

const OP_SYMBOL: Record<BaseRollsOp, string> = { gte: "≥", gt: ">", eq: "=", lte: "≤", lt: "<" };

function statsLabel(stats: Set<string>, noun: string): string {
  if (stats.size === 1) {
    const [k] = stats;
    return chaosTokenLabel(k!);
  }
  return `${stats.size} ${noun}`;
}

/** Short, stable label of a rule for its chip: only what is active, in a
 *  fixed order, joined by ` · ` (Special Gear slots picked are named, Gear's
 *  left out: its Filter window shows them).
 *  Nothing active → `Any piece` of the slots picked, `New rule` without one. */
export function ruleLabel(f: FilterState): string {
  const parts: string[] = [];
  const special = TAB_SLOTS.special.filter((s) => f.slots.has(s));
  if (special.length > 0) parts.push(special.map((s) => SLOT_BY[s]!.label).join(" "));
  if (f.stars.size > 0) parts.push([...f.stars].sort((a, b) => a - b).map((n) => `${n}★`).join(" "));
  if (f.rarities.size > 0) {
    parts.push((Object.keys(RARITY) as DesignRarity[]).filter((r) => f.rarities.has(r)).map((r) => RARITY[r].label).join(" "));
  }
  if (f.quality.size > 0) parts.push(`Q: ${QUALITY_TIERS.filter((t) => f.quality.has(t)).map((t) => QUALITY_LABEL[t]).join(" ")}`);
  if (f.reachable.size > 0) parts.push(`Reachable: ${QUALITY_TIERS.filter((t) => f.reachable.has(t)).map((t) => QUALITY_LABEL[t]).join(" ")}`);
  if (f.mains.size > 0) parts.push(statsLabel(f.mains, "mains"));
  if (f.subs.size > 0) parts.push(statsLabel(f.subs, "subs"));
  if (f.armorSets.size > 0) parts.push(`${f.armorSets.size} ${f.armorSets.size === 1 ? "set" : "sets"}`);
  if (f.talismans.size > 0) parts.push(f.talismans.size === 1 ? [...f.talismans][0]! : `${f.talismans.size} talisman effects`);
  if (f.classes.size > 0) parts.push([...f.classes].sort().join(" "));
  const b = f.baseRolls;
  if (b.lines.some((v) => v !== null)) {
    parts.push(`${b.not ? "not " : ""}${OP_SYMBOL[b.op]} ${b.lines.map((v) => (v === null ? "X" : String(v))).join("/")}`);
  }
  if (f.passives.size > 0) {
    // The families' short labels, then the minimum grade once (C = any, left out).
    const labels = [...f.passives].map(passiveLabel).sort().join(" / ");
    parts.push(f.passiveMinGrade !== "C" ? `${labels} ≥ ${f.passiveMinGrade}` : labels);
  }
  if (f.chaosLines.size > 0) {
    parts.push(f.chaosLines.size === 1
      ? chaosTokenLabel([...f.chaosLines][0]!)
      : `${f.chaosLines.size} lines (${f.chaosLineMode === "and" ? "all" : "any"})`);
  }
  if (reactorRanksActive(f.reactorRanks)) parts.push(reactorRanksLabel(f.reactorRanks));
  if (f.betterOwned > 0) parts.push(`${f.betterOwned} as good or better`);
  if (f.copiesKept > 0) parts.push(`copies beyond ${f.copiesKept}`);
  if (f.chaosEffects.size > 0) parts.push(`${f.chaosEffects.size} ${f.chaosEffects.size === 1 ? "module effect" : "module effects"}`);
  if (f.chaosMinRank > 0) parts.push(`rank ${CHAOS_MIN_RANKS.find((r) => r.grade === f.chaosMinRank)?.label ?? f.chaosMinRank}`);
  // The three together, as in every built-in rule, in one word.
  if (!f.showEquipped && f.hideLocked && f.notInPreset) parts.push("not in use");
  else {
    if (!f.showEquipped) parts.push("unequipped");
    if (f.hideLocked) parts.push("unlocked");
    if (f.notInPreset) parts.push("not in a preset");
  }
  if (f.neverUse) parts.push("never use");
  if (f.enhanceZero) parts.push("+0");
  if (f.breakthroughZero) parts.push("T0");
  if (f.notReforged) parts.push("not reforged");
  if (f.noGems) parts.push("no gems");
  if (f.singularityOnly) parts.push("singularity");
  const q = f.query.trim();
  if (q) parts.push(`"${q}"`);
  return parts.length > 0 ? parts.join(" · ") : f.slots.size > 0 ? "Any piece" : "New rule";
}

/** Rule `i` replaced by `f` (the same array when `i` is out of range). */
export function setRule(rules: ScrapRules, i: number, f: FilterState): ScrapRules {
  if (i < 0 || i >= rules.length) return rules;
  return rules.map((r, j) => (j === i ? f : r));
}

export function addRule(rules: ScrapRules, f: FilterState): ScrapRules {
  return [...rules, f];
}

/** Rule `i` removed. */
export function removeRule(rules: ScrapRules, i: number): ScrapRules {
  if (i < 0 || i >= rules.length) return rules;
  return rules.filter((_, j) => j !== i);
}

/** The active rule's index, held within the list (0 for anything unreadable). */
export function clampRuleIndex(i: unknown, length: number): number {
  const n = typeof i === "number" && Number.isInteger(i) ? i : 0;
  return Math.min(Math.max(n, 0), Math.max(length - 1, 0));
}
