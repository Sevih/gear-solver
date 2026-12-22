/**
 * What identifies an in-game preset: its number AND its type. The game keeps
 * one list per `PRESET_TYPE` (0 regular, 1 Master League) and matches a preset
 * on both, so a regular preset 3 and a Master League preset 3 can coexist.
 *
 * The id is a number, equal to `num` for a regular or a local preset: every
 * `gs.presets.*` entry stored before keeps its key. Everything that ranks,
 * keys or looks up a preset uses it (`presetNum` fields carry it); what the
 * player reads goes through `presetIdNum`.
 */
import type { Preset } from "@gear-solver/core";

const TYPE_STEP = 1_000_000;

export function presetId(preset: Pick<Preset, "num" | "presetType">): number {
  return preset.num + (preset.presetType || 0) * TYPE_STEP;
}

/** The number the game shows for a preset id. */
export function presetIdNum(id: number): number {
  return id >= TYPE_STEP ? id % TYPE_STEP : id;
}

/** A `gs.presets.*` table written when the key was the number alone, with the
 *  entry of each typed preset moved under its id. A number a regular preset
 *  also carries stays the regular one's. Same object when nothing moves. */
export function withTypedPresetKeys<T>(map: Record<string, T>, presets: readonly Preset[]): Record<string, T> {
  let out = map;
  for (const [from, to] of typedMoves(presets)) {
    if (!(from in out) || to in out) continue;
    const { [from]: value, ...rest } = out;
    out = { ...rest, [to]: value as T };
  }
  return out;
}

/** The same for the list of the presets already offered a rank. */
export function withTypedPresetSeen(seen: ReadonlySet<string>, presets: readonly Preset[]): Set<string> {
  const move = new Map(typedMoves(presets));
  return new Set([...seen].map((k) => move.get(k) ?? k));
}

function typedMoves(presets: readonly Preset[]): [string, string][] {
  const regular = new Set(presets.filter((p) => !p.presetType).map((p) => p.num));
  return presets.filter((p) => p.presetType && !regular.has(p.num)).map((p) => [String(p.num), String(presetId(p))]);
}
