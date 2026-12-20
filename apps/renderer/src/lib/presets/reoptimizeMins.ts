/**
 * The minimums of « Re-optimize presets » (sevih, 20/12):
 * - one the preset's outfit doesn't reach today goes down to what it has
 *   (`lowerMins`), else the search refuses outfits better than the preset;
 * - when nothing better comes out within them, the best outfit without them is
 *   shown with what it gives up (`withoutMins`, `missedMins`), never
 *   recommended.
 * Maximums stay. The CHC ≥ 100 % kept by the pass (`chcFloorFilters`) is a
 * rule of its own, put back on top.
 */
import type { MinMax, SolverFilters } from "../solver/builderFilters.js";
import type { PresetEval } from "./evaluate.js";

/** A minimum of the filters: a stat's or a rating's. */
export interface MinOf {
  kind: "stat" | "rating";
  key: string;
}
/** A minimum brought down to what the preset has today. */
export interface LoweredMin extends MinOf { from: number; to: number }
/** A minimum the outfit shown doesn't reach. */
export interface MissedMin extends MinOf { min: number; value: number }

/** What the outfit has of `m`; null when the sheet doesn't say (UPG counts
 *  changes, not an outfit's value). */
function valueOf(e: PresetEval, m: MinOf): number | null {
  const v = m.kind === "stat" ? (e.finalStats as unknown as Record<string, number>)[m.key]
    : m.key === "cp" ? e.cp
    : m.key === "score" ? e.score
    : (e.ratings as unknown as Record<string, number>)[m.key];
  return v ?? null;
}

const bandsOf = (f: SolverFilters, kind: MinOf["kind"]): Record<string, MinMax> => (kind === "stat" ? f.statFilters : f.ratingFilters);

function minsOf(f: SolverFilters): Array<MinOf & { min: number }> {
  return (["stat", "rating"] as const).flatMap((kind) =>
    Object.entries(bandsOf(f, kind)).flatMap(([key, b]) => (b?.min != null ? [{ kind, key, min: b.min }] : [])));
}

/** `f` with each listed minimum at its new value (null = removed). */
function withMins(f: SolverFilters, mins: ReadonlyArray<MinOf & { to: number | null }>): SolverFilters {
  const out = { ...f, statFilters: { ...f.statFilters }, ratingFilters: { ...f.ratingFilters } };
  for (const m of mins) {
    const bands = bandsOf(out, m.kind);
    const { min: _min, ...rest } = bands[m.key] ?? {};
    bands[m.key] = m.to == null ? rest : { ...rest, min: m.to };
  }
  return out;
}

/** The filters with every minimum the outfit `today` is under brought down to
 *  its value, and which ones. */
export function lowerMins(filters: SolverFilters, today: PresetEval | null): { filters: SolverFilters; lowered: LoweredMin[] } {
  const lowered = !today ? [] : minsOf(filters).flatMap(({ min, ...m }): LoweredMin[] => {
    const v = valueOf(today, m);
    // Rounded down, so the outfit itself passes.
    return v != null && v < min ? [{ ...m, from: min, to: Math.abs(v) >= 100 ? Math.floor(v) : Math.floor(v * 10) / 10 }] : [];
  });
  return { filters: lowered.length > 0 ? withMins(filters, lowered) : filters, lowered };
}

/** The filters without their minimums; null when they have none. */
export function withoutMins(filters: SolverFilters): SolverFilters | null {
  const mins = minsOf(filters);
  return mins.length > 0 ? withMins(filters, mins.map((m) => ({ ...m, to: null }))) : null;
}

/** The minimums of `filters` the outfit `e` doesn't reach. */
export function missedMins(filters: SolverFilters, e: PresetEval | null): MissedMin[] {
  if (!e) return [];
  return minsOf(filters).flatMap((m): MissedMin[] => {
    const value = valueOf(e, m);
    return value != null && value < m.min - 1e-6 ? [{ ...m, value }] : [];
  });
}
