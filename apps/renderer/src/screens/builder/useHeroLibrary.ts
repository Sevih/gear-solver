/**
 * The Optimizer's library: the saved builds and the filter sets, per hero, kept
 * in localStorage and read again when an import or a data patch rewrote them
 * (`useStored`). A build is saved with the filters that produced it, under the
 * same name: it only means something beside them. The filters can also be saved
 * alone.
 */
import { addFilterPreset, loadFilterPresets, persistFilterPresets, removeFilterPreset, type FilterPreset, type FilterPresetsMap } from "../../lib/storage/filterPresets.js";
import { addSavedBuild, loadSavedBuilds, persistSavedBuilds, removeSavedBuild, type SavedBuild, type SavedBuildsMap } from "../../lib/storage/savedBuilds.js";
import { onDataPruned } from "../../lib/storage/dataHash.js";
import type { SolverFilters } from "../../lib/solver/builderFilters.js";
import { useStored } from "../../hooks/useStored.js";

/** A filter set to keep: `excludedHeroes` in a fresh Set; the rest can be
 *  shared, the reducer never mutates in place. */
function filterSetOf(name: string, heroUid: string, filters: SolverFilters, createdAt: number): FilterPreset {
  return { id: crypto.randomUUID(), name, heroUid, filters: { ...filters, excludedHeroes: new Set(filters.excludedHeroes) }, createdAt };
}

export function useHeroLibrary(heroUid: string | null) {
  const [savedBuildsMap, setSavedBuildsMap] = useStored<SavedBuildsMap>(loadSavedBuilds, persistSavedBuilds);
  const [filterPresetsMap, setFilterPresetsMap] = useStored<FilterPresetsMap>(loadFilterPresets, persistFilterPresets, onDataPruned);
  return {
    /** Every hero's builds — a hero's starting filters read them. */
    savedBuildsMap,
    savedBuilds: heroUid ? savedBuildsMap[heroUid] ?? [] : [],
    filterPresets: heroUid ? filterPresetsMap[heroUid] ?? [] : [],
    saveBuild: (build: Omit<SavedBuild, "id" | "createdAt">, filters: SolverFilters) => {
      const createdAt = Date.now();
      setSavedBuildsMap((m) => addSavedBuild(m, { ...build, id: crypto.randomUUID(), createdAt }));
      setFilterPresetsMap((m) => addFilterPreset(m, filterSetOf(build.name, build.heroUid, filters, createdAt)));
    },
    /** The filters alone, no build needed. */
    saveFilters: (name: string, filters: SolverFilters) => {
      if (heroUid) setFilterPresetsMap((m) => addFilterPreset(m, filterSetOf(name, heroUid, filters, Date.now())));
    },
    removeBuild: (id: string) => { if (heroUid) setSavedBuildsMap((m) => removeSavedBuild(m, heroUid, id)); },
    removeFilterPreset: (id: string) => { if (heroUid) setFilterPresetsMap((m) => removeFilterPreset(m, heroUid, id)); },
  };
}
