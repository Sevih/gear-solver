/**
 * When the Presets tab shows a preset's number. It is the game's fixed one: it
 * stays when the player moves the preset, so beside a name it reads as a wrong
 * place. Shown for a preset without a name, and for those that share one, which
 * nothing else tells apart. Elsewhere it stays in the hover text and for screen
 * readers.
 *
 * Pure.
 */
import type { PresetRef } from "./presetRows.js";

/** The ids (`presetId`) of `presets` whose number shows. */
export function numberedPresets(presets: ReadonlyArray<Pick<PresetRef, "id" | "name">>): ReadonlySet<number> {
  const key = (name: string) => name.trim().toLowerCase();
  const seen = new Map<string, number>();
  for (const p of presets) seen.set(key(p.name), (seen.get(key(p.name)) ?? 0) + 1);
  return new Set(presets.filter((p) => !key(p.name) || seen.get(key(p.name))! > 1).map((p) => p.id));
}

/** « Tank », « #3 Tank » when its number shows, « #3 » without a name. */
export const presetRefLabel = (p: PresetRef, numbered: ReadonlySet<number>): string =>
  (numbered.has(p.id) ? `#${p.num} ${p.name}` : p.name).trim();
