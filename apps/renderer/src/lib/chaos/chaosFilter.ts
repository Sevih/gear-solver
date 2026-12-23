/**
 * The Chaos section of the Inventory filters (client 1.4.23), after the
 * game's own Chaos filter (`SYS_FILTER_CHAOS_*`: class, effect rank, damage
 * against / taken from an element): the reactor's lines, the module's effect,
 * a minimum rank. Pure: `toUiPiece` builds a piece's `UiChaos`,
 * `matchesFilters` reads it through `matchesChaos`.
 */
import type { GearPiece, RolledStat } from "@gear-solver/core";
import { STAT } from "../../design/tokens.js";
import { chaosRank, type ChaosRank } from "./chaosView.js";

/** A Chaos piece as the filter reads it. */
export interface UiChaos {
  kind: "reactor" | "module";
  /** Reactor only: its lines, each with its rank (`OptionGrade`) when known. */
  lines: Array<{ token: string; grade?: number }>;
  /** Module only: its Unique Effect (`UO_MODULE_*`), null when unread. */
  effect: string | null;
  effectGrade?: number;
}

/** The element of an ELEM line, in the order the game lists them. */
export const CHAOS_ELEMENTS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "CET_FIRE", label: "Fire" },
  { id: "CET_WATER", label: "Water" },
  { id: "CET_EARTH", label: "Earth" },
  { id: "CET_LIGHT", label: "Light" },
  { id: "CET_DARK", label: "Dark" },
];

/** The stat lines a reactor rolls (`ItemOptionTemplet` groups 32000 / 32100). */
export const CHAOS_LINE_STATS: readonly string[] = [
  "atkPct", "defPct", "hpPct", "critDmg", "dmgUp", "dmgReduce", "critDmgReduce", "eff", "effRes",
];
/** The stats of an ELEM line: damage against, damage taken from an element. */
export const CHAOS_ELEM_STATS: readonly string[] = ["dmgUp", "dmgReduce"];

/** `atkPct`; an ELEM line `dmgUp@CET_FIRE` (`dmgUp@elem` when the element is
 *  unknown — a table synced before it was carried). */
export function chaosLineToken(m: RolledStat): string {
  if (m.targetElement) return `${m.stat}@${m.targetElement}`;
  return m.fromBuff && m.combatOnly ? `${m.stat}@elem` : m.stat;
}

/** Every token the section lists: the stat lines, then the ELEM lines. */
export const CHAOS_LINE_TOKENS: readonly string[] = [
  ...CHAOS_LINE_STATS,
  ...CHAOS_ELEM_STATS.flatMap((s) => CHAOS_ELEMENTS.map((e) => `${s}@${e.id}`)),
];

/** `{ stat, element }` of a token (element null on a stat line). */
export function splitChaosToken(token: string): { stat: string; element: string | null } {
  const at = token.indexOf("@");
  return at < 0 ? { stat: token, element: null } : { stat: token.slice(0, at), element: token.slice(at + 1) };
}

/** `ATK%`, `DMG+ vs Fire`, `DMG- vs Dark`. */
export function chaosTokenLabel(token: string): string {
  const { stat, element } = splitChaosToken(token);
  const label = STAT[stat]?.label ?? stat;
  if (element === null) return label;
  const el = CHAOS_ELEMENTS.find((e) => e.id === element)?.label ?? "element";
  return `${label} vs ${el}`;
}

/** `Crit DMG`, `DMG Increase against Fire`, `DMG Reduction against Dark`. */
export function chaosTokenTitle(token: string): string {
  const { stat, element } = splitChaosToken(token);
  const label = STAT[stat]?.longLabel ?? stat;
  if (element === null) return label;
  const el = CHAOS_ELEMENTS.find((e) => e.id === element)?.label ?? "an element";
  return `${label} against ${el} targets`;
}

/** Minimum rank choices, as the game's filter offers them: `OptionGrade` at
 *  most (0 = any rank). */
export const CHAOS_MIN_RANKS: ReadonlyArray<{ grade: number; label: string; rank: ChaosRank | null }> = [
  { grade: 0, label: "All", rank: null },
  { grade: 6, label: "A+", rank: chaosRank(6) },
  { grade: 3, label: "S+", rank: chaosRank(3) },
  { grade: 1, label: "SSS", rank: chaosRank(1) },
];

export function isChaosMinRank(v: unknown): v is number {
  return typeof v === "number" && CHAOS_MIN_RANKS.some((r) => r.grade === v);
}

/** The filter's view of a Chaos piece; null for any other piece. */
export function uiChaosOf(g: GearPiece): UiChaos | null {
  if (g.slot === "chaosReactor") {
    return {
      kind: "reactor",
      lines: g.main.map((m) => ({ token: chaosLineToken(m), ...(m.chaosGrade !== undefined ? { grade: m.chaosGrade } : {}) })),
      effect: null,
    };
  }
  if (g.slot === "chaosModule") {
    const e = g.chaosEffect;
    return { kind: "module", lines: [], effect: e?.effect ?? null, ...(e?.grade !== undefined ? { effectGrade: e.grade } : {}) };
  }
  return null;
}

/** The ranks a reactor's lines must hold: of its lines of `kind` ("element" =
 *  DMG+ / DMG- against an element, "stat" = the rest), how many are at `minRank`
 *  (`OptionGrade` at most, 0 = any) or better: all, at least one, not all, or
 *  none. `only`: no line of another kind. The lines of an `ignored` stat are
 *  set aside first, whatever their rank. */
export interface ReactorRanks {
  kind: ReactorLineKind;
  only: boolean;
  which: "all" | "one" | "notAll" | "none";
  minRank: number;
  /** Of `CHAOS_LINE_STATS`. */
  ignored: readonly string[];
}
export const REACTOR_RANKS_WHICH: ReadonlyArray<[ReactorRanks["which"], string]> = [
  ["all", "all"], ["one", "at least one"], ["notAll", "not all"], ["none", "none"],
];
export type ReactorLineKind = "any" | "element" | "stat";
export const NO_REACTOR_RANKS: ReactorRanks = { kind: "any", only: false, which: "all", minRank: 0, ignored: [] };

export function reactorRanksActive(r: ReactorRanks | undefined): r is ReactorRanks {
  return !!r && (r.minRank > 0 || r.kind !== "any");
}

/** The stored value, each unreadable part at rest. */
export function readReactorRanks(raw: unknown): ReactorRanks {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof ReactorRanks, unknown>>;
  return {
    kind: r.kind === "element" || r.kind === "stat" ? r.kind : "any",
    only: r.only === true,
    which: REACTOR_RANKS_WHICH.find(([w]) => w === r.which)?.[0] ?? "all",
    minRank: isChaosMinRank(r.minRank) ? r.minRank : 0,
    ignored: Array.isArray(r.ignored) ? CHAOS_LINE_STATS.filter((s) => (r.ignored as unknown[]).includes(s)) : [],
  };
}

/** False too without a line of the kind (unless every line is ignored: "none" and
 *  "all" then hold of a Reactor with nothing else), or when a rank to compare is unknown
 *  ("none" included: a Scrap rule must not offer a piece it can't read). */
function matchesReactorRanks(all: UiChaos["lines"], r: ReactorRanks): boolean {
  if (r.minRank > 0 && all.some((l) => l.grade === undefined)) return false;
  const lines = all.filter((l) => !r.ignored.includes(l.token));
  if (lines.length === 0) return all.length > 0 && (r.only || r.kind === "any") && (r.which === "all" || r.which === "none");
  const ofKind = r.kind === "any" ? lines : lines.filter((l) => l.token.includes("@") === (r.kind === "element"));
  if (ofKind.length === 0 || (r.only && ofKind.length < lines.length)) return false;
  if (r.minRank === 0) return true;
  const at = ofKind.filter((l) => rankOk(l.grade, r.minRank)).length;
  switch (r.which) {
    case "all": return at === ofKind.length;
    case "one": return at > 0;
    case "notAll": return at < ofKind.length;
    case "none": return at === 0;
  }
}

/** `only element lines, none A+, besides CDMG RED% RES`. */
export function reactorRanksLabel(r: ReactorRanks): string {
  const lines = `${r.only && r.kind !== "any" ? "only " : ""}${r.kind === "any" ? "" : `${r.kind} `}lines`;
  const besides = r.ignored.length > 0 ? `, besides ${r.ignored.map(chaosTokenLabel).join(" ")}` : "";
  if (r.minRank === 0) return lines + besides;
  return `${lines}, ${REACTOR_RANKS_WHICH.find(([w]) => w === r.which)![1]} ${CHAOS_MIN_RANKS.find((m) => m.grade === r.minRank)?.label ?? r.minRank}${besides}`;
}

export interface ChaosCriteria {
  chaosLines: ReadonlySet<string>;
  chaosLineMode: "or" | "and";
  chaosEffects: ReadonlySet<string>;
  /** `OptionGrade` at most, 0 = any. */
  chaosMinRank: number;
  /** Reactors only. */
  reactorRanks?: ReactorRanks;
}

export function chaosCriteriaActive(f: ChaosCriteria): boolean {
  return reactorRanksActive(f.reactorRanks) || f.chaosLines.size > 0 || f.chaosEffects.size > 0 || f.chaosMinRank > 0;
}

/** At `min` or better (`OptionGrade` ≤ min); an unknown rank never passes an
 *  active minimum. */
function rankOk(grade: number | undefined, min: number): boolean {
  return min === 0 || (grade !== undefined && grade <= min);
}

/** Whether a piece passes the Chaos section (true when it is inactive).
 *  Active, it keeps Chaos pieces only:
 *  - a reactor when lines are picked and it carries one of them (or all, in
 *    "and" mode), each counted line at the minimum rank; with no line picked,
 *    when no effect is picked either and one of its lines is at the rank;
 *  - a module when effects are picked and it carries one of them at the
 *    rank; with no effect picked, when no line is picked either and its
 *    effect is at the rank.
 *  `reactorRanks` picks reactors as the lines do, and adds to them. */
export function matchesChaos(chaos: UiChaos | null, f: ChaosCriteria): boolean {
  if (!chaosCriteriaActive(f)) return true;
  if (!chaos) return false;
  const min = f.chaosMinRank;
  const byRanks = reactorRanksActive(f.reactorRanks);
  if (chaos.kind === "reactor") {
    if (reactorRanksActive(f.reactorRanks) && !matchesReactorRanks(chaos.lines, f.reactorRanks)) return false;
    if (f.chaosLines.size === 0) {
      return (byRanks || f.chaosEffects.size === 0) && chaos.lines.some((l) => rankOk(l.grade, min));
    }
    const at = (t: string) => chaos.lines.some((l) => l.token === t && rankOk(l.grade, min));
    return f.chaosLineMode === "and" ? [...f.chaosLines].every(at) : [...f.chaosLines].some(at);
  }
  if (f.chaosEffects.size === 0) {
    return f.chaosLines.size === 0 && !byRanks && rankOk(chaos.effectGrade, min);
  }
  return chaos.effect !== null && f.chaosEffects.has(chaos.effect) && rankOk(chaos.effectGrade, min);
}

/** A module effect's text for its pill: the game's words with each value
 *  turned into X (the value depends on the rank), tags dropped. */
export function chaosEffectPillText(desc: string | null | undefined, effect: string): string {
  if (!desc) return effect;
  return desc
    .replace(/<color=[^>]*>([^<]*)<\/color>/gi, (_, v: string) => v.replace(/\d+(?:\.\d+)?/g, "X"))
    .replace(/<[^>]+>/g, "")
    .replace(/\.$/, "")
    .trim();
}
