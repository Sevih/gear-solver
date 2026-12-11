/**
 * Chaos reactor / module preferences (client 1.4.23): what a reco's `Reactor`
 * and `Module` ask for, in the solver filters' vocabulary. Pure.
 *
 * Reactor: line tiers, best first (`[["atkPct","critDmg"],["dmgUp@elem"]]`);
 * a token is the engine stat key of the line, `@elem` for the line against a
 * target element (dmgUp / dmgReduce only). Module: the effects (UO_MODULE_*),
 * an ordered OR-list; the module that carries one is the hero's class's.
 */
import type { GameData, GearPiece } from "@gear-solver/core";

export interface ChaosPrefs {
  reactor: string[][];
  module: string[];
}

/** The stats a reactor line can carry (the reco's `RecoReactorLine.stat`). */
export const REACTOR_LINE_STATS: readonly string[] = [
  "atkPct", "defPct", "hpPct", "dmgUp", "dmgReduce", "critDmg", "critDmgReduce", "eff", "effRes",
];
/** The stats an ELEM line can carry. */
export const REACTOR_ELEM_STATS: readonly string[] = ["dmgUp", "dmgReduce"];

export const ELEM_SUFFIX = "@elem";

export function reactorToken(stat: string, element: boolean): string {
  return element ? `${stat}${ELEM_SUFFIX}` : stat;
}

/** A known token (a line stat, `@elem` on dmgUp / dmgReduce only). */
export function isReactorToken(token: string): boolean {
  if (token.endsWith(ELEM_SUFFIX)) return REACTOR_ELEM_STATS.includes(token.slice(0, -ELEM_SUFFIX.length));
  return REACTOR_LINE_STATS.includes(token);
}

/** The token of one reactor line (an ELEM line is a combat-only buff line). */
export function tokenOfLine(m: GearPiece["main"][number]): string {
  return reactorToken(m.stat, !!(m.fromBuff && m.combatOnly));
}

/** No preference at all (no reco, or a reco without Reactor / Module). */
export function isEmptyChaosPrefs(p: ChaosPrefs | undefined): boolean {
  return !p || (p.reactor.every((t) => t.length === 0) && p.module.length === 0);
}

/** A saved value back to a ChaosPrefs (filter presets, sessions): unknown
 *  tokens dropped, empty tiers dropped; undefined when nothing is left. */
export function sanitizeChaosPrefs(v: unknown): ChaosPrefs | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as { reactor?: unknown; module?: unknown };
  const reactor = Array.isArray(o.reactor)
    ? o.reactor
      .map((t) => (Array.isArray(t) ? t.filter((x): x is string => typeof x === "string" && isReactorToken(x)) : []))
      .filter((t) => t.length > 0)
    : [];
  const module = Array.isArray(o.module) ? o.module.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
  const out = { reactor, module };
  return isEmptyChaosPrefs(out) ? undefined : out;
}

/** The module effects of the loaded game data; undefined without the table
 *  (the reco's UO_MODULE_* are then kept as they come). */
export function knownModuleEffects(game: Pick<GameData, "chaosModuleOptions"> | null | undefined): ReadonlySet<string> | undefined {
  const table = game?.chaosModuleOptions;
  if (!table) return undefined;
  return new Set(Object.values(table).map((o) => o.effect));
}
