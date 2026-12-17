/**
 * Optimizer filters and priority kept per in-game preset — what the user set
 * after "Optimize preset →", for that preset and its reference hero. Apart
 * from the hero's own set (`heroFilters.ts`, the Optimizer opened on the hero)
 * and from a team member's (`teams.ts`): tuning a hero in one place never
 * changes the other two, nor another preset of the same hero.
 *
 * An entry is written at the first change or solve made on the preset, so one
 * merely opened keeps following its outfit and the reco. Reopening the preset
 * brings the entry back as it is, and "Re-optimize presets" solves with it.
 *
 * localStorage, owned by App; same stored shape as `heroFilters.ts`.
 */
import type { Preset } from "@gear-solver/core";
import { loadFiltersMap, persistFiltersMap, type HeroFiltersMap } from "./heroFilters.js";

export const PRESET_FILTERS_KEY = "gs.solver.presetFilters";

/** `presetFiltersKey` → its filters. */
export type PresetFiltersMap = HeroFiltersMap;

/** The entry of a preset for `heroUid`: another reference hero starts anew and
 *  the first one finds theirs back. A typed preset (Master League) can carry
 *  a regular one's number: its type is part of its key. */
export function presetFiltersKey(preset: Pick<Preset, "num" | "presetType">, heroUid: string): string {
  return `${preset.presetType ? `${preset.presetType}/` : ""}${preset.num}:${heroUid}`;
}

export const loadPresetFilters = (): PresetFiltersMap => loadFiltersMap(PRESET_FILTERS_KEY);
export const persistPresetFilters = (map: PresetFiltersMap): void => persistFiltersMap(PRESET_FILTERS_KEY, map);
