/**
 * Game-data change detection — compares the derived data's `version.json`
 * `hash` to the one seen last (`gs.data.hash`, localStorage) and, when the data
 * moved (a game patch synced in), prunes the stored filters of the references
 * the new data no longer knows: armor set ids in `setPlans` / `excludedSets`
 * and weapon / accessory / talisman effect keys (`EquipmentDef.setId`), plus
 * any main stat key outside the engine's vocabulary. A dead required set,
 * effect or main would otherwise turn a preset into a silent "no builds".
 *
 * Nothing the user made is ever deleted: presets and per-hero filters keep
 * every other field, saved builds are left alone (their piece uids come from
 * the inventory, not from the data).
 */
import type { GameData, StatType } from "@gear-solver/core";
import type { SolverFilters } from "../solver/builderFilters.js";
import { FILTER_PRESETS_KEY, loadFilterPresets, persistFilterPresets, type FilterPresetsMap } from "./filterPresets.js";
import { HERO_FILTERS_KEY, loadHeroFilters, persistHeroFilters, type HeroFiltersMap } from "./heroFilters.js";
import { loadPresetFilters, persistPresetFilters, PRESET_FILTERS_KEY } from "./presetFilters.js";
import { loadTeams, persistTeams, TEAMS_KEY } from "./teams.js";
import type { Team } from "../teams/teams.js";
import { PRUNED_KEYS } from "./keys.js";

export const DATA_HASH_KEY = "gs.data.hash";

/** The ids a stored filter may reference, as the loaded data knows them. */
export interface KnownRefs {
  /** Armor 4-piece set ids (`game.sets` keys). */
  sets: ReadonlySet<string>;
  /** Unique-option effect keys of weapons / accessories / talismans. */
  effects: ReadonlySet<string>;
}

export function knownRefs(game: GameData): KnownRefs {
  const effects = new Set<string>();
  for (const def of Object.values(game.equipment)) if (def.setId) effects.add(def.setId);
  return { sets: new Set(Object.keys(game.sets)), effects };
}

/** Every engine stat key (`StatType`), compile-checked exhaustive: the only
 *  keys a main stat can carry. A main pick or exclusion on any other key
 *  (renamed, or a hand-edited backup) matches no piece — as an acceptable it
 *  would empty the slot's pool. */
const MAIN_STAT_KEYS: Record<StatType, true> = {
  atk: true, atkPct: true, hp: true, hpPct: true, def: true, defPct: true,
  critRate: true, critDmg: true, spd: true, eff: true, effRes: true,
  dmgUp: true, dmgReduce: true, pen: true, critDmgReduce: true,
  hitAp: true, killAp: true, lifesteal: true, counter: true, enterAp: true, avoid: true,
};

/** `filters` without the set ids and effect keys `known` lacks, nor the main
 *  stat keys the engine doesn't know. Returns the same object when nothing is
 *  dead. A plan emptied by the prune is dropped (an empty plan would match
 *  everything); the editor keeps at least one. */
export function pruneFilters(filters: SolverFilters, known: KnownRefs): SolverFilters {
  let changed = false;
  const setPlans = filters.setPlans.flatMap((plan) => {
    const kept = plan.filter((c) => known.sets.has(c.setId));
    if (kept.length === plan.length) return [plan];
    changed = true;
    return kept.length > 0 ? [kept] : [];
  });
  const excludedSets = filters.excludedSets.filter((id) => known.sets.has(id));
  if (excludedSets.length !== filters.excludedSets.length) changed = true;
  const pruneEffects = <V>(picks: Record<string, V>): Record<string, V> => {
    const entries = Object.entries(picks ?? {});
    const kept = entries.filter(([k]) => known.effects.has(k));
    if (kept.length === entries.length) return picks;
    changed = true;
    return Object.fromEntries(kept);
  };
  const weaponEffectPicks = pruneEffects(filters.weaponEffectPicks);
  const accessoryEffectPicks = pruneEffects(filters.accessoryEffectPicks);
  const talismanEffectPicks = pruneEffects(filters.talismanEffectPicks);
  const pruneMains = (bySlot: Record<string, Record<string, boolean>> | undefined): Record<string, Record<string, boolean>> => {
    const out: Record<string, Record<string, boolean>> = {};
    let dead = false;
    for (const [slot, stats] of Object.entries(bySlot ?? {})) {
      const entries = Object.entries(stats);
      const kept = entries.filter(([k]) => Object.hasOwn(MAIN_STAT_KEYS, k));
      if (kept.length !== entries.length) dead = true;
      out[slot] = kept.length === entries.length ? stats : Object.fromEntries(kept);
    }
    if (!dead) return bySlot ?? {};
    changed = true;
    return out;
  };
  const mainPicks = pruneMains(filters.mainPicks);
  const mainExcludes = pruneMains(filters.mainExcludes);
  if (!changed) return filters;
  return {
    ...filters,
    setPlans: setPlans.length > 0 ? setPlans : [[]],
    excludedSets,
    weaponEffectPicks,
    accessoryEffectPicks,
    talismanEffectPicks,
    mainPicks,
    mainExcludes,
  };
}

/** Prune every preset's filters; the same map back when nothing is dead. */
export function prunePresets(map: FilterPresetsMap, known: KnownRefs): FilterPresetsMap {
  let changed = false;
  const out: FilterPresetsMap = {};
  for (const [uid, list] of Object.entries(map)) {
    out[uid] = list.map((p) => {
      const filters = pruneFilters(p.filters, known);
      if (filters === p.filters) return p;
      changed = true;
      return { ...p, filters };
    });
  }
  return changed ? out : map;
}

/** Prune every remembered filter set, per hero or per preset; the same map back when nothing is dead. */
export function pruneHeroFilters(map: HeroFiltersMap, known: KnownRefs): HeroFiltersMap {
  let changed = false;
  const out: HeroFiltersMap = {};
  for (const [uid, f] of Object.entries(map)) {
    out[uid] = pruneFilters(f, known);
    if (out[uid] !== f) changed = true;
  }
  return changed ? out : map;
}

/** Prune the filters of every team member; the same list back when nothing is dead. */
export function pruneTeams(teams: Team[], known: KnownRefs): Team[] {
  let changed = false;
  const out = teams.map((t) => {
    const members = t.members.map((m) => {
      const filters = pruneFilters(m.filters, known);
      return filters === m.filters ? m : { ...m, filters };
    });
    if (members.every((m, i) => m === t.members[i])) return t;
    changed = true;
    return { ...t, members };
  });
  return changed ? out : teams;
}

/** How each key the registry marks `prune: true` (`keys.ts`) is pruned: load,
 *  prune, write back only when something was dead. `test/keys.test.ts` checks
 *  that every pruned key has one. */
export const PRUNERS: Readonly<Record<string, (known: KnownRefs) => void>> = {
  [FILTER_PRESETS_KEY]: (known) => {
    const presets = loadFilterPresets();
    const pruned = prunePresets(presets, known);
    if (pruned !== presets) persistFilterPresets(pruned);
  },
  [HERO_FILTERS_KEY]: (known) => {
    const heroFilters = loadHeroFilters();
    const pruned = pruneHeroFilters(heroFilters, known);
    if (pruned !== heroFilters) persistHeroFilters(pruned);
  },
  [PRESET_FILTERS_KEY]: (known) => {
    const presetFilters = loadPresetFilters();
    const pruned = pruneHeroFilters(presetFilters, known);
    if (pruned !== presetFilters) persistPresetFilters(pruned);
  },
  [TEAMS_KEY]: (known) => {
    const teams = loadTeams();
    const pruned = pruneTeams(teams, known);
    if (pruned !== teams) persistTeams(pruned);
  },
};

export type DataHashOutcome = "first" | "same" | "pruned" | "skipped";

/** Screens that hold the filters in memory (the Builder stays mounted, hidden,
 *  with its presets, per-hero map and live filters) and re-persist them on
 *  their next edit or hero switch. They must reload after a prune, or that next
 *  write puts the dead references back. */
const pruneListeners = new Set<(known: KnownRefs) => void>();

/** Run `listener` after each prune has written localStorage / sessionStorage.
 *  Returns the unsubscribe function (a ready-made `useEffect` cleanup). */
export function onDataPruned(listener: (known: KnownRefs) => void): () => void {
  pruneListeners.add(listener);
  return () => { pruneListeners.delete(listener); };
}

/** What the loaded data knows, for the imports made since. */
let lastKnown: KnownRefs | null = null;

/** Prune what an import just wrote: its filters may come from a PC with other
 *  data. Nothing before the data is loaded: the next patch prunes them. */
export function pruneImported(): void {
  if (lastKnown) for (const key of PRUNED_KEYS) PRUNERS[key]?.(lastKnown);
}

/**
 * Startup / post-sync hook: first sight of a hash stores it, the same hash does
 * nothing, a new hash prunes the keys the registry marks `prune: true` (the
 * stored presets and per-hero filters), then stores it. "skipped" = storage
 * unreadable, or data that knows no set or no effect (a broken load must not
 * prune everything) — the hash is not stored, so the next good load retries.
 */
export function reconcileDataHash(hash: string, game: GameData): DataHashOutcome {
  let stored: string | null;
  try {
    stored = localStorage.getItem(DATA_HASH_KEY);
  } catch {
    return "skipped";
  }
  if (stored === hash && lastKnown) return "same";
  const refs = knownRefs(game);
  const readable = refs.sets.size > 0 && refs.effects.size > 0;
  if (readable) lastKnown = refs;
  if (stored === hash) return "same";
  let outcome: DataHashOutcome = "first";
  let known: KnownRefs | null = null;
  if (stored != null) {
    if (!readable) return "skipped";
    known = refs;
    for (const key of PRUNED_KEYS) PRUNERS[key]?.(known);
    outcome = "pruned";
  }
  try {
    localStorage.setItem(DATA_HASH_KEY, hash);
  } catch {
    // Quota / locked-down context — the next load compares again.
  }
  if (known) for (const listener of pruneListeners) listener(known);
  return outcome;
}
