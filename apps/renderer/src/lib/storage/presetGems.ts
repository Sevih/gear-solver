/**
 * The gems chosen for each in-game preset (sevih, 29/12): the game keeps none
 * in a preset, so the app does. One entry per preset and reference hero (their
 * EE is theirs), under the key of its kept filters (`presetFiltersKey`), written
 * when a « Re-optimize presets » outfit is applied — its gems alone included.
 *
 * Each slot remembers the piece its gems were chosen for: a preset saved since
 * with another Talisman, or a hero with another EE, reads its sockets again.
 *
 * localStorage, owned by App.
 */
import type { GearPiece, Preset } from "@gear-solver/core";
import { presetFiltersKey } from "./presetFilters.js";
import { saveLocal } from "./saveLocal.js";

export const PRESET_GEMS_KEY = "gs.presets.gems";

/** Gems per socket (OptionIDs, 0 = the one sitting there stays) of the piece `uid`. */
export interface PieceGems {
  uid: string;
  gems: number[];
}

export interface PresetGems {
  talisman?: PieceGems;
  ee?: PieceGems;
  /** The associated heroes' EE, by hero uid (sevih, 30/12). One no longer
   *  associated is ignored, not dropped. */
  associated?: Record<string, PieceGems>;
}

/** `presetFiltersKey` → its gems. */
export type PresetGemsMap = Record<string, PresetGems>;

function pieceGemsOf(v: unknown): PieceGems | null {
  const o = v as Partial<PieceGems> | null | undefined;
  return o && typeof o.uid === "string" && Array.isArray(o.gems) && o.gems.every((id) => Number.isInteger(id)) ? { uid: o.uid, gems: [...o.gems] } : null;
}

/** An entry read back, without what can't be; null when nothing can. */
function readEntry(v: unknown): PresetGems | null {
  if (!v || typeof v !== "object") return null;
  const talisman = pieceGemsOf((v as PresetGems).talisman);
  const ee = pieceGemsOf((v as PresetGems).ee);
  const heroes = (v as PresetGems).associated;
  const associated = heroes && typeof heroes === "object" && !Array.isArray(heroes)
    ? Object.fromEntries(Object.entries(heroes).flatMap(([uid, g]) => { const p = pieceGemsOf(g); return p ? [[uid, p] as const] : []; })) : {};
  const some = Object.keys(associated).length > 0;
  return talisman || ee || some ? { ...(talisman ? { talisman } : {}), ...(ee ? { ee } : {}), ...(some ? { associated } : {}) } : null;
}

/** Whether `loadPresetGems` would keep this stored entry (backup import). */
export const isReadablePresetGems = (v: unknown): boolean => readEntry(v) != null;

export function loadPresetGems(): PresetGemsMap {
  try {
    const parsed = JSON.parse(localStorage.getItem(PRESET_GEMS_KEY) ?? "{}") as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(Object.entries(parsed).flatMap(([key, v]) => { const e = readEntry(v); return e ? [[key, e]] : []; }));
  } catch {
    return {};
  }
}

export const persistPresetGems = (map: PresetGemsMap): void => { saveLocal(PRESET_GEMS_KEY, JSON.stringify(map)); };

/** The map with the entry `key` set; null forgets it. */
export function withPresetGems(map: PresetGemsMap, key: string, gems: PresetGems | null): PresetGemsMap {
  const { [key]: _old, ...rest } = map;
  return gems ? { ...rest, [key]: gems } : rest;
}

/** The map once an outfit is applied for `preset` on `heroUid`: the preset's
 *  former gems go, whichever hero they were kept for (they were chosen for
 *  another outfit), and `gems`, if it sets some, take their place. */
export function withAppliedGems(map: PresetGemsMap, preset: Pick<Preset, "num" | "presetType">, heroUid: string, gems: PresetGems | null): PresetGemsMap {
  const own = presetFiltersKey(preset, "");
  const rest = Object.fromEntries(Object.entries(map).filter(([key]) => !key.startsWith(own)));
  return gems ? { ...rest, [presetFiltersKey(preset, heroUid)]: gems } : rest;
}

/** The map once only the associated heroes' gems of `preset` are applied: what
 *  is kept on its reference hero `heroUid` stays as stored. */
export function withAssociatedGems(map: PresetGemsMap, preset: Pick<Preset, "num" | "presetType">, heroUid: string, associated: Record<string, PieceGems>): PresetGemsMap {
  const key = presetFiltersKey(preset, heroUid);
  return { ...map, [key]: { ...map[key], associated } };
}

/** The gems kept for `preset` on `heroUid`, for the slots whose piece is still
 *  among `pieces` (the preset's, and the hero's EE); null when none is. */
export function presetGemsFor(
  map: PresetGemsMap | undefined, preset: Pick<Preset, "num" | "presetType">, heroUid: string, pieces: ReadonlyArray<Pick<GearPiece, "uid" | "gemSlots"> | null>,
): { talisman?: number[]; ee?: number[] } | null {
  const entry = map?.[presetFiltersKey(preset, heroUid)];
  const on = (g: PieceGems | undefined) => {
    const piece = g && pieces.find((p) => p?.uid === g.uid);
    return piece ? g.gems.map((id, i) => id || (piece.gemSlots?.[i] ?? 0)) : undefined;
  };
  const talisman = on(entry?.talisman);
  const ee = on(entry?.ee);
  return talisman || ee ? { ...(talisman ? { talisman } : {}), ...(ee ? { ee } : {}) } : null;
}

/** The gems kept for `preset` on the EE of an associated hero, under the entry
 *  of its reference hero; null when it has none, or wears another EE since. */
export function associatedGemsFor(
  map: PresetGemsMap | undefined, preset: Pick<Preset, "num" | "presetType">, referenceUid: string, heroUid: string, ee: Pick<GearPiece, "uid" | "gemSlots"> | null,
): number[] | null {
  const kept = map?.[presetFiltersKey(preset, referenceUid)]?.associated?.[heroUid];
  return kept && ee?.uid === kept.uid ? kept.gems.map((id, i) => id || (ee.gemSlots?.[i] ?? 0)) : null;
}
