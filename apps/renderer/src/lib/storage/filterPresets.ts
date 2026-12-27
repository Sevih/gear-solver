/**
 * Filter presets persistence — per-hero snapshots of the BuilderScreen's
 * `SolverFilters` reducer state, so the user can re-apply a previously
 * tuned setup (e.g. "CHC ≥ 90, Sharp 4pc, Top 20%") without re-clicking
 * every chip.
 *
 * Sets need conversion before/after JSON. `excludedHeroes` is the only
 * non-JSON-safe field; we round-trip via array.
 */
import { withBuffsRead } from "../solver/givenBuffs.js";
import { sanitizeTarget } from "../solver/target.js";
import { sanitizeChaosPrefs } from "../chaos/chaosPrefs.js";
import { emptyPassivePicks, type PassivePick, type PassivePicks, type SolverFilters } from "../solver/builderFilters.js";
import type { ReforgeMode } from "../solver/engine.js";
import { legacyReforgeMode } from "../solver/reforge.js";
import { setPicksToPlans } from "../solver/setPlans.js";
import { isSingularityGrade, PASSIVE_GROUPS } from "../singularityPassives.js";
import { renameLegacyStatKeys } from "../statRegistry.js";

export interface FilterPreset {
  id: string;
  name: string;
  heroUid: string;
  filters: SolverFilters;
  createdAt: number;
}

export const FILTER_PRESETS_KEY = "gs.solver.filterPresets";
const KEY = FILTER_PRESETS_KEY;

export type FilterPresetsMap = Record<string, FilterPreset[]>;

/** On-disk shape — `Set` fields are flattened to arrays. */
interface SerializedFilters extends Omit<SolverFilters, "excludedHeroes"> {
  excludedHeroes: string[];
}
interface SerializedPreset extends Omit<FilterPreset, "filters"> {
  filters: SerializedFilters;
}

function toSerialized(p: FilterPreset): SerializedPreset {
  return { ...p, filters: { ...p.filters, excludedHeroes: [...p.filters.excludedHeroes] } };
}

function fromSerialized(s: SerializedPreset): FilterPreset {
  const f = s.filters;
  const ex = Array.isArray(f.excludedHeroes) ? f.excludedHeroes : [];
  // Backward-compat: presets saved before the SetPlan migration carry the old
  // `setPicks` map and no `setPlans`/`excludedSets`. Translate them through the
  // same expander the live UI used, so an old preset keeps its set constraints.
  let setPlans = Array.isArray(f.setPlans) && f.setPlans.length > 0 ? f.setPlans : null;
  let excludedSets = Array.isArray(f.excludedSets) ? f.excludedSets : null;
  if (setPlans == null || excludedSets == null) {
    const legacy = (f as { setPicks?: Parameters<typeof setPicksToPlans>[0] }).setPicks;
    const migrated = legacy ? setPicksToPlans(legacy) : { setPlans: [], excludedSets: [] };
    setPlans ??= migrated.setPlans.length > 0 ? migrated.setPlans : [[]];
    excludedSets ??= migrated.excludedSets;
  }
  // Effect picks switched from icon-keyed to setId-keyed (numeric UniqueOptionID).
  // A legacy preset's icon keys ("TI_Icon_…") would now match no piece and turn
  // a "required" effect filter into an empty pool (silent "no builds"). Drop any
  // non-numeric (legacy) effect key rather than break the solve.
  const sanitizeEffects = (m: Record<string, unknown> | undefined): Record<string, "required" | "excluded"> => {
    const out: Record<string, "required" | "excluded"> = {};
    for (const [k, v] of Object.entries(m ?? {})) {
      if (/^\d+$/.test(k) && (v === "required" || v === "excluded")) out[k] = v;
    }
    return out;
  };
  // Talisman picks came later (setId-keyed from the start, and a 6★ talisman's
  // setId is a list like "3029, 3129"), with the reco's `preferred` state. A
  // preset saved before the field has none → {}.
  const sanitizeTalismanEffects = (m: Record<string, unknown> | undefined): Record<string, "required" | "excluded" | "preferred"> => {
    const out: Record<string, "required" | "excluded" | "preferred"> = {};
    for (const [k, v] of Object.entries(m ?? {})) {
      if (/^\d+(, \d+)*$/.test(k) && (v === "required" || v === "excluded" || v === "preferred")) out[k] = v;
    }
    return out;
  };
  // +15 passive picks came later — absent → none. Per group, a family keeps a
  // known state; an unknown grade reads C (any grade).
  const sanitizePassives = (m: unknown): PassivePicks => {
    const out = emptyPassivePicks();
    if (!m || typeof m !== "object") return out;
    for (const group of PASSIVE_GROUPS) {
      const picks = (m as Record<string, unknown>)[group];
      if (!picks || typeof picks !== "object") continue;
      for (const [family, v] of Object.entries(picks)) {
        const pick = v as Partial<PassivePick> | null;
        if (!family || (pick?.state !== "required" && pick?.state !== "excluded")) continue;
        out[group][family] = { state: pick.state, minGrade: isSingularityGrade(pick.minGrade) ? pick.minGrade : "C" };
      }
    }
    return out;
  };
  return {
    ...s,
    filters: withBuffsRead({
      ...f,
      excludedHeroes: new Set(ex),
      setPlans,
      excludedSets,
      // Stat-key unification: presets saved with the old user keys (crc/chd/res/
      // dmgRed/critDmgRed) on `priority`/`statFilters` are rewritten to the
      // canonical engine keys, else they'd silently no-op against FinalStats.
      priority: renameLegacyStatKeys(f.priority),
      statFilters: renameLegacyStatKeys(f.statFilters),
      weaponEffectPicks: sanitizeEffects(f.weaponEffectPicks),
      accessoryEffectPicks: sanitizeEffects(f.accessoryEffectPicks),
      talismanEffectPicks: sanitizeTalismanEffects(f.talismanEffectPicks),
      passivePicks: sanitizePassives(f.passivePicks),
      // Field added after some presets were saved — default to no quality gate.
      minQuality: f.minQuality ?? null,
      // Chaos picks (client 1.4.23) came later — unknown tokens dropped.
      chaos: sanitizeChaosPrefs((f as { chaos?: unknown }).chaos),
      // The target came later; null = none, said by the user.
      target: f.target === null ? null : sanitizeTarget(f.target),
      // Main exclusions came later — a preset saved before has none.
      mainExcludes: f.mainExcludes ?? {},
      // `topPct` (budget prune) was added later — absent → the UI default.
      topPct: f.topPct ?? 60,
      // `allowBrokenSets` was added later — a legacy preset's options lack it.
      // Default to true (legacy behavior) so the toggle/badge render correctly.
      // `equippedScope` replaced the `includeEquippedOnOthers` boolean — migrate
      // an old preset (true/absent → "all", false → "none").
      options: {
        ...f.options,
        allowBrokenSets: f.options?.allowBrokenSets ?? true,
        // `rerollPotential` (Transistone) came later — absent → off.
        rerollPotential: f.options?.rerollPotential ?? false,
        equippedScope: f.options?.equippedScope
          ?? ((f.options as { includeEquippedOnOthers?: boolean })?.includeEquippedOnOthers === false ? "none" : "all"),
        // `reforgeMode` replaced the `useReforged` boolean (`legacyReforgeMode`).
        // Left undefined, the Builder's gear band indexes REFORGE_PLANS[undefined].
        reforgeMode: legacyReforgeMode((f.options ?? {}) as { reforgeMode?: ReforgeMode; useReforged?: boolean }),
      },
    }),
  };
}

/** Whether `loadFilterPresets` would load this stored entry — `applyBackup`
 *  merges and counts only those. */
export function isReadableFilterPreset(entry: unknown): boolean {
  try {
    fromSerialized(entry as SerializedPreset);
    return true;
  } catch {
    return false;
  }
}

export function loadFilterPresets(): FilterPresetsMap {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: FilterPresetsMap = {};
    for (const [uid, list] of Object.entries(parsed as Record<string, SerializedPreset[]>)) {
      // One unreadable entry (a hand-edited backup merged by `applyBackup`) is
      // skipped: throwing here would load no preset at all, and the next save
      // would persist that empty map over the good ones.
      if (Array.isArray(list)) out[uid] = list.flatMap((s) => {
        try { return [fromSerialized(s)]; } catch { return []; }
      });
    }
    return out;
  } catch {
    return {};
  }
}

export function persistFilterPresets(map: FilterPresetsMap): void {
  try {
    const serialized: Record<string, SerializedPreset[]> = {};
    for (const [uid, list] of Object.entries(map)) {
      serialized[uid] = list.map(toSerialized);
    }
    localStorage.setItem(KEY, JSON.stringify(serialized));
  } catch {
    // Quota — silently skip. Next save retries.
  }
}

export function addFilterPreset(map: FilterPresetsMap, entry: FilterPreset): FilterPresetsMap {
  const next: FilterPresetsMap = { ...map };
  const list = next[entry.heroUid] ?? [];
  next[entry.heroUid] = [entry, ...list];
  return next;
}

export function removeFilterPreset(map: FilterPresetsMap, heroUid: string, id: string): FilterPresetsMap {
  const list = map[heroUid];
  if (!list) return map;
  const filtered = list.filter((p) => p.id !== id);
  const next: FilterPresetsMap = { ...map };
  if (filtered.length === 0) delete next[heroUid];
  else next[heroUid] = filtered;
  return next;
}
