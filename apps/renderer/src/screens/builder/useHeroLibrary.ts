/**
 * The Optimizer's library: the saved builds and the filter sets, per hero, kept
 * in localStorage and read again when an import or a data patch rewrote them
 * (`useStored`). A build is saved with the filters that produced it, under the
 * same name: it only means something beside them.
 */
import { addFilterPreset, loadFilterPresets, persistFilterPresets, removeFilterPreset, type FilterPreset, type FilterPresetsMap } from "../../lib/storage/filterPresets.js";
import { addSavedBuild, loadSavedBuilds, persistSavedBuilds, removeSavedBuild, type SavedBuild, type SavedBuildsMap } from "../../lib/storage/savedBuilds.js";
import { onDataPruned } from "../../lib/storage/dataHash.js";
import type { SolverFilters } from "../../lib/solver/builderFilters.js";
import { useStored } from "../../hooks/useStored.js";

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
      // `excludedHeroes` in a fresh Set; the rest can be shared, the reducer
      // never mutates in place.
      const preset: FilterPreset = {
        id: crypto.randomUUID(), name: build.name, heroUid: build.heroUid,
        filters: { ...filters, excludedHeroes: new Set(filters.excludedHeroes) }, createdAt,
      };
      setFilterPresetsMap((m) => addFilterPreset(m, preset));
    },
    removeBuild: (id: string) => { if (heroUid) setSavedBuildsMap((m) => removeSavedBuild(m, heroUid, id)); },
    removeFilterPreset: (id: string) => { if (heroUid) setFilterPresetsMap((m) => removeFilterPreset(m, heroUid, id)); },
  };
}
