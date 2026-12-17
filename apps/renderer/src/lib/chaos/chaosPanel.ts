/**
 * Chaos panel rows (mock-up validated by sevih, 16/12 14:03): the reactor
 * lines and the module effects as two ordered lists. Pure.
 *
 * Each list: what is wanted and available first, in the order of preference
 * (dragged), then the rest available in the game's order, then, greyed, what
 * no available piece carries. "Available" is what the solve may take
 * (`availableChaos`), not all that is owned (sevih, 17/12). A row shows the
 * best rank available (the letter the game gives the line or effect).
 * Something wanted but not available (a reco's pick, another class's module
 * effect) stays at the end in amber so it can be unticked.
 */
import type { GameData, GearPiece } from "@gear-solver/core";
import { STAT } from "../../design/tokens.js";
import { CHAOS_CLASS_LABEL, chaosRank, type ChaosRank } from "./chaosView.js";
import {
  ELEM_SUFFIX, REACTOR_TOKENS, moduleEffectsOfClass, tokenOfLine, type ChaosPrefs,
} from "./chaosPrefs.js";

/** `atkPct` → "ATK%", `dmgUp@elem` → "DMG+ vs element". */
export function reactorTokenLabel(token: string): string {
  const elem = token.endsWith(ELEM_SUFFIX);
  const stat = elem ? token.slice(0, -ELEM_SUFFIX.length) : token;
  const label = STAT[stat]?.label ?? stat;
  return elem ? `${label} vs element` : label;
}

/** Best `OptionGrade` (1 = SSS) among some Chaos pieces, per reactor line token
 *  and per module effect; null when one carries it but the grade isn't known. */
export interface ChaosRanks {
  reactor: ReadonlyMap<string, number | null>;
  module: ReadonlyMap<string, number | null>;
}

function keepBest(map: Map<string, number | null>, key: string, grade: number | undefined): void {
  const cur = map.get(key);
  if (grade == null) { if (!map.has(key)) map.set(key, null); return; }
  if (cur == null || grade < cur) map.set(key, grade);
}

export function chaosBestRanks(gear: readonly GearPiece[] | undefined): ChaosRanks {
  const reactor = new Map<string, number | null>();
  const module = new Map<string, number | null>();
  for (const g of gear ?? []) {
    if (g.slot === "chaosReactor") for (const m of g.main) keepBest(reactor, tokenOfLine(m), m.chaosGrade);
    else if (g.slot === "chaosModule" && g.chaosEffect) keepBest(module, g.chaosEffect.effect, g.chaosEffect.grade);
  }
  return { reactor, module };
}

export interface ChaosRow {
  key: string;
  /** Plain for a reactor line, the game's rich text for a module effect. */
  text: string;
  /** The class it belongs to, when the list mixes classes (no hero). */
  note: string | null;
  wanted: boolean;
  /** Its place among the wanted ones available (1 = best; rows tied in a reco's
   *  tier share it), null otherwise — the place the solve weighs it by. */
  pos: number | null;
  available: boolean;
  /** Best rank available, null when not available or unknown. */
  rank: ChaosRank | null;
  /** Some piece owned carries it, available or not. */
  owned: boolean;
  /** Best rank owned, when better than `rank`; null otherwise. */
  ownedRank: ChaosRank | null;
  /** Wanted but not available, or another class's: amber, can be unticked. */
  orphan: boolean;
}

function rowsOf(
  offered: ReadonlyArray<{ key: string; text: string; note: string | null }>,
  /** What is wanted, best first; keys in one tier tie (a reco's tiers). */
  tiers: readonly (readonly string[])[],
  available: ReadonlyMap<string, number | null>,
  owned: ReadonlyMap<string, number | null>,
  extraText: (key: string) => string,
): ChaosRow[] {
  const offeredKeys = new Set(offered.map((o) => o.key));
  const isAvailable = (k: string) => offeredKeys.has(k) && available.has(k);
  const wanted = [...new Set(tiers.flat())];
  // The places as the solve counts them (R-149): over the lines available only,
  // one number per tier.
  const place = new Map<string, number>();
  tiers.map((t) => t.filter(isAvailable)).filter((t) => t.length > 0)
    .forEach((t, i) => { for (const k of t) if (!place.has(k)) place.set(k, i + 1); });
  const byKey = new Map(offered.map((o) => [o.key, o]));
  const row = (key: string): ChaosRow => {
    const o = byKey.get(key);
    const on = wanted.includes(key);
    const has = isAvailable(key);
    const grade = has ? available.get(key) ?? undefined : undefined;
    const bestOwned = offeredKeys.has(key) ? owned.get(key) ?? undefined : undefined;
    return {
      key, text: o?.text ?? extraText(key), note: o ? o.note : "not this hero's class",
      wanted: on, pos: place.get(key) ?? null, available: has, rank: has ? chaosRank(grade) : null,
      owned: offeredKeys.has(key) && owned.has(key), ownedRank: bestOwned != null && (grade == null || bestOwned < grade) ? chaosRank(bestOwned) : null, orphan: on && !has,
    };
  };
  const first = wanted.filter((k) => place.has(k));
  const rest = offered.map((o) => o.key).filter((k) => isAvailable(k) && !wanted.includes(k));
  const notAvailable = offered.map((o) => o.key).filter((k) => !isAvailable(k));
  const extra = wanted.filter((k) => !offeredKeys.has(k));
  return [...first, ...rest, ...notAvailable, ...extra].map(row);
}

/** The two lists for `heroClass` (`CCT_*`; null = every class's module effects).
 *  `available`: the ranks of what the solve may take; `owned`: of everything. */
export function chaosPanelRows(
  game: Pick<GameData, "chaosModuleOptions"> | null | undefined,
  heroClass: string | null,
  prefs: ChaosPrefs | undefined,
  available: ChaosRanks,
  owned: ChaosRanks = available,
): { lines: ChaosRow[]; modules: ChaosRow[] } {
  const lines = rowsOf(
    REACTOR_TOKENS.map((t) => ({ key: t, text: reactorTokenLabel(t), note: null })),
    prefs?.reactor ?? [], available.reactor, owned.reactor, reactorTokenLabel,
  );
  const all = moduleEffectsOfClass(game, null);
  const modules = rowsOf(
    moduleEffectsOfClass(game, heroClass).map((o) => ({
      key: o.effect, text: o.desc ?? o.effect, note: heroClass ? null : (CHAOS_CLASS_LABEL[o.classLimit] ?? o.classLimit),
    })),
    (prefs?.module ?? []).map((e) => [e]), available.module, owned.module,
    (effect) => all.find((o) => o.effect === effect)?.desc ?? effect,
  );
  return { lines, modules };
}

/** Whether a drop of `key` on `target` lands below it (a wanted row moved
 *  down) rather than in its place — where the drop marker goes. */
export function dropsBelow(rows: readonly ChaosRow[], key: string, target: string): boolean {
  const ranked = rows.filter((r) => r.pos != null).map((r) => r.key);
  const from = ranked.indexOf(key);
  return from >= 0 && from < ranked.indexOf(target);
}

/** The wanted order after `key` is dropped on the row `target` (a wanted,
 *  available row): taken there — ticked if it wasn't; below it when it comes
 *  from above (`dropsBelow`). The wanted rows not available keep their place
 *  after. Null when `target` isn't a place to drop on. */
export function orderAfterDrop(rows: readonly ChaosRow[], key: string, target: string): string[] | null {
  const dragged = rows.find((r) => r.key === key);
  const at = rows.find((r) => r.key === target);
  if (!dragged || !at || key === target || !dragged.available || at.pos == null) return null;
  const below = dropsBelow(rows, key, target);
  const ranked = rows.filter((r) => r.pos != null).map((r) => r.key).filter((k) => k !== key);
  ranked.splice(ranked.indexOf(target) + (below ? 1 : 0), 0, key);
  return [...ranked, ...rows.filter((r) => r.wanted && r.pos == null).map((r) => r.key)];
}

/** The wanted order after the wanted row `key` moves one place up (-1) or
 *  down (+1) — the keyboard's drag. Null when it can't. */
export function orderAfterStep(rows: readonly ChaosRow[], key: string, by: -1 | 1): string[] | null {
  const ranked = rows.filter((r) => r.pos != null).map((r) => r.key);
  const i = ranked.indexOf(key);
  const j = i + by;
  if (i < 0 || j < 0 || j >= ranked.length) return null;
  [ranked[i], ranked[j]] = [ranked[j]!, ranked[i]!];
  return [...ranked, ...rows.filter((r) => r.wanted && r.pos == null).map((r) => r.key)];
}
