/**
 * Per-hero filter memory — the BuilderScreen's `SolverFilters` of each hero,
 * written at every change of the open hero's filters and restored when the
 * Builder opens that hero again, so "what did I set for this hero again?"
 * survives a hero switch AND a relaunch.
 *
 * Distinct from `filterPresets.ts`: those are NAMED, manual bookmarks; this is
 * the implicit last-used set per hero, in localStorage. App owns the map (state
 * + persistence) and hands it to the Builder, which writes it, and to the
 * Presets tab, which reads the hero's priority from it (`heroPriority/
 * weights.ts`). A preset and a team member keep their own (`presetFilters.ts`,
 * `teams.ts`). Only `excludedHeroes` (a Set) needs JSON conversion; everything
 * else in `SolverFilters` is already JSON-safe. A map left in sessionStorage by
 * an older version is ignored, not migrated.
 */
import { withBuffsRead } from "../solver/givenBuffs.js";
import { emptyPassivePicks, type SolverFilters } from "../solver/builderFilters.js";

export const HERO_FILTERS_KEY = "gs.solver.heroFilters";

export type HeroFiltersMap = Record<string, SolverFilters>;

/** `SolverFilters` as stored: the `excludedHeroes` Set as a list (also the
 *  shape of a team member's filters, `teams.ts`). */
export type SerializedFilters = Omit<SolverFilters, "excludedHeroes"> & { excludedHeroes: string[] };

export function serializeFilters(f: SolverFilters): SerializedFilters {
  return { ...f, excludedHeroes: [...f.excludedHeroes] };
}

export function deserializeFilters(s: SerializedFilters): SolverFilters {
  return withBuffsRead({ ...s, excludedHeroes: new Set(Array.isArray(s.excludedHeroes) ? s.excludedHeroes : []) });
}

export const loadHeroFilters = (): HeroFiltersMap => loadFiltersMap(HERO_FILTERS_KEY);
export const persistHeroFilters = (map: HeroFiltersMap): void => persistFiltersMap(HERO_FILTERS_KEY, map);

/** A map of filters stored under `key` (per hero here, per preset in
 *  `presetFilters.ts`); unreadable → empty. */
export function loadFiltersMap(key: string): HeroFiltersMap {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: HeroFiltersMap = {};
    for (const [uid, f] of Object.entries(parsed as Record<string, SerializedFilters>)) {
      if (f && typeof f === "object") out[uid] = deserializeFilters(f);
    }
    return out;
  } catch {
    return {};
  }
}

export function persistFiltersMap(key: string, map: HeroFiltersMap): void {
  try {
    const out: Record<string, SerializedFilters> = {};
    for (const [uid, f] of Object.entries(map)) out[uid] = serializeFilters(f);
    localStorage.setItem(key, JSON.stringify(out));
  } catch {
    // Quota / locked-down context — skip; the next change retries.
  }
}

/** Defensive clone (top-level + the `excludedHeroes` Set) so a stored snapshot
 *  can't be mutated by a later reducer update, and a restore can't alias the
 *  map's Set into the live reducer state. `mainExcludes` and `passivePicks`
 *  came later — a snapshot stored without them gets none. */
export function cloneFilters(f: SolverFilters): SolverFilters {
  return { ...f, excludedHeroes: new Set(f.excludedHeroes), mainExcludes: f.mainExcludes ?? {}, passivePicks: f.passivePicks ?? emptyPassivePicks() };
}

/** Starting filters for a hero the Builder opens: their remembered set, else
 *  `defaults` with `fallbackPriority` (the hero's `priorityOf` — the priority
 *  of their latest saved build, if any) instead of the empty one, so the
 *  Builder scores a hero first opened as the Presets tab does. */
export function filtersForHero(
  map: HeroFiltersMap,
  uid: string | null,
  defaults: SolverFilters,
  fallbackPriority?: Record<string, number> | null,
): SolverFilters {
  const saved = uid ? map[uid] : undefined;
  if (saved) return cloneFilters(saved);
  return fallbackPriority ? { ...cloneFilters(defaults), priority: { ...fallbackPriority } } : defaults;
}

/** The map with `uid`'s entry set to (a clone of) the live filters — the
 *  Builder's write at each change of the open hero's filters. */
export function withHeroFilters(map: HeroFiltersMap, uid: string, live: SolverFilters): HeroFiltersMap {
  return { ...map, [uid]: cloneFilters(live) };
}
